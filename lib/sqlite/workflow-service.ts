import type { PermissionRegistry } from "@handijitcom/access";
import { DataError, uniqueKey } from "@handijitcom/data";
import type { FieldIssue, JsonValue, Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  analyzeWorkflow,
  availableTransitions,
  blockersOf,
  defaultStage,
  extendWorkflow,
  findStage,
  isJsonObject,
  mapExternalCode,
  stageBlockersOf,
  stagesIn,
  transitionsFrom,
  WORKFLOW_MANAGE_PERMISSION,
  withWorkflowTexts,
  WORKFLOW_REFUSAL_CODES,
  WorkflowError,
  workflowPermissionKeys,
} from "@handijitcom/workflow";
import type {
  Blocker,
  CompileOptions,
  EvaluationPorts,
  ExternalMapping,
  ExternalResult,
  GuardEvaluator,
  JsonObject,
  PermissionCheck,
  RequirementCheck,
  StageSetRecord,
  StatusMapRecord,
  SubjectAdapter,
  SubjectRef,
  SubjectStatus,
  TransitionAction,
  TransitionFacts,
  TransitionKind,
  TransitionRecord,
  TransitionResult,
  Workflow,
  WorkflowEngine,
  WorkflowRefusal,
  WorkflowExtension,
  WorkflowStageSet,
  WorkflowSubject,
  WorkflowTextOverrides,
  WorkflowTransition,
} from "@handijitcom/workflow";

import { createActing } from "./acting";
import type { InputReader } from "./inputs";
import { isRecord, readInput, subjectRefOf } from "./inputs";
import {
  toStage,
  toStatusMap,
  toStoredExtension,
  toTransitionRecord,
} from "./records";
import { createSql } from "./sql";
import { WORKFLOW_TABLES } from "./tables";

/** What the host's `onTransition` hook is told, inside the same transaction. */
type TransitionEvent = {
  record: TransitionRecord;
  /** The subject as it was read before the step. */
  subject: WorkflowSubject;
};

/** Options of `createWorkflowService`. */
type WorkflowServiceOptions = {
  /**
   * The flows, each compiled with its code layers (`compileWorkflow(definition, [sector])`).
   * The user's layer, stage sets and status maps come from the file.
   */
  workflows: readonly Workflow[];
  /** The owner packages' faces, by record type; every flow's record type needs one. */
  subjects: Readonly<Record<string, SubjectAdapter>>;
  /** The host's permission check (`@handijitcom/access`). */
  permissions: PermissionCheck;
  /**
   * The program's `@handijitcom/access` registry, merged from its packages' (`WORKFLOW_PERMISSIONS`
   * and the owners'): every permission a flow names, and the manage permission, must be
   * declared there, so the role editor can grant it.
   */
  permissionRegistry: PermissionRegistry;
  /** The host's expression evaluator (`@handijitcom/formula`); needed for any guard. */
  guards?: GuardEvaluator;
  /** The host's requirement checks by key. */
  requirements?: Readonly<Record<string, RequirementCheck>>;
  /** The host's actions by key, run after a transition in the same transaction. */
  actions?: Readonly<Record<string, TransitionAction>>;
  /** Called after every step in the same transaction (the engine's event hook); a throw undoes it. */
  onTransition?: (event: TransitionEvent) => void;
  /** The permission that edits the user's layer, stage sets and status maps; default `workflow.manage`. */
  managePermission?: string;
  /** The program's words over `WORKFLOW_TEXTS`. */
  texts?: WorkflowTextOverrides;
};

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const NOTE_MAX = 300;
const CODE_MAX = 64;
/** The fields of a user's layer: stage sets and status maps are records of their own. */
const USER_EXTENSION_KEYS = [
  "states",
  "transitions",
  "stateChanges",
  "transitionChanges",
  "fields",
];

/** The last ledger row of every subject of a flow: where the ledger says each one is now. */
const CURRENT_SQL = `
SELECT to_state, to_stage, stage_set FROM (
  SELECT workflow_key, to_state, to_stage, stage_set,
    ROW_NUMBER() OVER (
      PARTITION BY subject_type, subject_id ORDER BY seq DESC, created_at DESC, id DESC
    ) AS place
  FROM workflow_transition
) WHERE place = 1 AND workflow_key = ?`;

type CurrentRow = {
  to_state: string;
  to_stage: string | null;
  stage_set: string | null;
};

/** A step about to be written: what the ledger row says. */
type Step = {
  kind: TransitionKind;
  transition: WorkflowTransition | null;
  fromState: string | null;
  toState: string;
  toStage: string | null;
  actorId: string | null;
  source: string;
  externalCode: string | null;
  reason: string;
  occurredAt: string | null;
  details: JsonObject;
};

/** What a step carries besides the move itself. */
type StepExtra = Pick<
  Step,
  "reason" | "source" | "externalCode" | "occurredAt" | "details"
>;

/** A subject read through its adapter, with its flow and stage set. */
type Loaded = {
  ref: SubjectRef;
  adapter: SubjectAdapter;
  subject: WorkflowSubject;
  workflow: Workflow;
  stageSet: WorkflowStageSet | null;
};

const ownKey = <T>(
  record: Readonly<Record<string, T>>,
  key: string
): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

const USER_STEP: Omit<StepExtra, "reason"> = {
  source: "user",
  externalCode: null,
  occurredAt: null,
  details: {},
};

/**
 * The flow service over the host's `@handijitcom/data` context (`createDataContext` in the data
 * process), after `migrateDataTables` and `migrateWorkflowSchema` ran. Every step reads the
 * subject through its owner's adapter, checks the transition (permissions, required fields,
 * requirements, guards, reason), adds a ledger row through data's record store (journaled),
 * asks the owner to write the new state under its optimistic lock, then runs the actions and
 * the host's hook: all in one synchronous transaction, nested in the caller's when one is open,
 * so a throw anywhere undoes all of it. The code's flows are checked once, here: a missing
 * adapter, port, requirement or action, an adapter without a flow, a guard the evaluator's
 * `check` refuses and a permission the registry does not declare are each a `TypeError`.
 */
const createWorkflowService = (
  data: DataContext,
  options: WorkflowServiceOptions
): WorkflowEngine => {
  const {
    workflows,
    subjects,
    permissions,
    permissionRegistry,
    guards,
    requirements = {},
    actions = {},
    onTransition,
    managePermission = WORKFLOW_MANAGE_PERMISSION,
  } = options;
  if (
    typeof permissionRegistry !== "object" ||
    permissionRegistry === null ||
    typeof permissionRegistry.has !== "function"
  )
    throw new TypeError(
      "workflow: permissionRegistry is the program's @handijitcom/access registry (mergePermissions)"
    );
  if (!permissionRegistry.has(managePermission))
    throw new TypeError(
      `workflow: the manage permission "${managePermission}" is not declared in the permission registry (merge WORKFLOW_PERMISSIONS)`
    );
  const texts = withWorkflowTexts(options.texts);
  const acting = createActing(data);
  const sql = createSql(data.db);
  const ledger = createStore(acting.context, WORKFLOW_TABLES.transition);
  const extensions = createStore(acting.context, WORKFLOW_TABLES.extension);
  const stageSets = createStore(acting.context, WORKFLOW_TABLES.stageSet);
  const stages = createStore(acting.context, WORKFLOW_TABLES.stage);
  const statusMaps = createStore(acting.context, WORKFLOW_TABLES.statusMap);

  const checkPorts = (workflow: Workflow): void => {
    for (const permission of workflowPermissionKeys(workflow))
      if (!permissionRegistry.has(permission))
        throw new TypeError(
          `workflow: "${workflow.key}" names the permission "${permission}", which the permission registry does not declare`
        );
    for (const transition of workflow.transitions) {
      const where = `"${workflow.key}.${transition.key}"`;
      if (transition.guards.length > 0 && guards === undefined)
        throw new TypeError(
          `workflow: ${where} has a guard, so the service needs a guard evaluator`
        );
      for (const guard of transition.guards) {
        const problems =
          guards?.check?.(guard.expression, {
            subjectType: workflow.subjectType,
            workflow: workflow.key,
            fields: Object.keys(workflow.fields),
          }) ?? [];
        if (problems.length > 0)
          throw new TypeError(
            `workflow: the guard "${guard.expression}" of ${where} is refused: ${problems.join(" ")}`
          );
      }
      for (const requirement of transition.requires)
        if (ownKey(requirements, requirement.key) === undefined)
          throw new TypeError(
            `workflow: no requirement check is registered for "${requirement.key}" (${where})`
          );
      for (const action of transition.actions)
        if (ownKey(actions, action.key) === undefined)
          throw new TypeError(
            `workflow: no action is registered for "${action.key}" (${where})`
          );
    }
  };

  // The code's flows, checked once: the keys and adapters first, then the ports.
  const base = new Map<string, Workflow>();
  const byType = new Map<string, Workflow[]>();
  for (const workflow of workflows) {
    if (base.has(workflow.key))
      throw new TypeError(
        `workflow: the flow "${workflow.key}" is given twice`
      );
    if (ownKey(subjects, workflow.subjectType) === undefined)
      throw new TypeError(
        `workflow: no subject adapter for "${workflow.subjectType}", the record type of "${workflow.key}"`
      );
    base.set(workflow.key, workflow);
    byType.set(workflow.subjectType, [
      ...(byType.get(workflow.subjectType) ?? []),
      workflow,
    ]);
  }
  for (const type of Object.keys(subjects))
    if (!byType.has(type))
      throw new TypeError(
        `workflow: the subject adapter for "${type}" has no flow; give its flow or leave the adapter out`
      );
  for (const workflow of workflows) checkPorts(workflow);

  const userOptions: CompileOptions = {
    texts,
    guards: guards ?? null,
    requirements: Object.keys(requirements),
    actions: Object.keys(actions),
    permissions: permissionRegistry.keys,
  };
  const ports: EvaluationPorts = {
    ...(guards === undefined ? {} : { guards }),
    permissions,
    requirements,
    texts,
  };

  const refuse = (
    reason: WorkflowRefusal,
    details: Readonly<Record<string, JsonValue>> = {},
    fields?: readonly FieldIssue[]
  ): never => {
    throw new WorkflowError(
      texts.errors[reason],
      WORKFLOW_REFUSAL_CODES[reason],
      {
        details: { reason, ...details },
        ...(fields === undefined ? {} : { fields }),
      }
    );
  };
  /** A step the blockers stop: `BLOCKED`, with every blocker and the empty fields. */
  const blocked = (blockers: readonly Blocker[]): never => {
    throw new WorkflowError(
      blockers.length === 1
        ? (blockers[0] as Blocker).message
        : texts.errors.blockedMany(blockers.length),
      "BLOCKED",
      {
        details: {
          reason: "blocked",
          blockers: blockers.map((blocker) => ({ ...blocker })),
        },
        fields: blockers.flatMap((blocker) =>
          blocker.kind === "field"
            ? [{ field: blocker.field, message: blocker.message }]
            : []
        ),
      }
    );
  };
  /** A user layer's problems, by its own paths. */
  const invalid = (fields: readonly FieldIssue[]): never =>
    refuse("invalidDefinition", {}, fields);
  /** The optimistic lock a save names, or data's `VERSION_CONFLICT` when it names none. */
  const lockOf = (given: number | undefined, current: number): number => {
    if (given !== undefined) return given;
    throw new DataError(data.texts.versionConflict, "VERSION_CONFLICT", {
      details: { currentVersion: current },
    });
  };

  /** The acting user, or `FORBIDDEN` for a call that came without one. */
  const actorOf = (actorId: unknown): string =>
    typeof actorId === "string" && actorId.trim() !== ""
      ? actorId
      : refuse("forbidden");
  const requireManage = (actorId: unknown): string => {
    const actor = actorOf(actorId);
    return permissions.has(actor, managePermission)
      ? actor
      : refuse("forbidden");
  };

  // --- The effective flow: the code's layers and the user's ---------------------------

  const cache = new Map<string, { stamp: string; workflow: Workflow }>();
  const extensionRow = (key: string): Row | undefined =>
    extensions.list({ where: "workflow_key = ?", params: [key] })[0];

  /** A flow of the code, or `NOT_FOUND`. */
  const baseOf = (key: string): Workflow =>
    base.get(key) ?? refuse("notFound", { workflow: key });

  /** The flow with the user's layer over the code's; cached by the layer's version. */
  const effective = (key: string): Workflow => {
    const workflow = baseOf(key);
    const row = extensionRow(key);
    if (row === undefined) return workflow;
    const stamp = `${row.id as string}:${String(row.version)}`;
    const hit = cache.get(key);
    if (hit?.stamp === stamp) return hit.workflow;
    const extended = extendWorkflow(
      workflow,
      toStoredExtension(row).extension,
      userOptions
    );
    cache.set(key, { stamp, workflow: extended });
    return extended;
  };

  /** A user's stage set row as a compiled set: stages by their state's place, then their own. */
  const userSet = (workflow: Workflow, row: Row): WorkflowStageSet => {
    const place = new Map(workflow.states.map((s, index) => [s.key, index]));
    // A stage whose state left the flow sorts last; the in-use checks keep a subject out of it.
    const rank = (state: string): number =>
      place.get(state) ?? Number.MAX_SAFE_INTEGER;
    const own = stages
      .list({
        where: "stage_set_id = ?",
        params: [row.id as string],
        orderBy: "sort_order, created_at, id",
      })
      .map(toStage);
    return {
      key: row.code as string,
      label: row.label as string,
      source: "user",
      stages: own
        .map((stage, index) => ({ stage, index }))
        .sort(
          (a, b) =>
            rank(a.stage.state) - rank(b.stage.state) || a.index - b.index
        )
        .map(({ stage }) => stage),
    };
  };

  const userSetRows = (workflowKey: string): Row[] =>
    stageSets.list({
      where: "workflow_key = ?",
      params: [workflowKey],
      orderBy: "code, id",
    });

  /** Every stage set of a flow: the code's, then the user's. */
  const allSets = (workflow: Workflow): WorkflowStageSet[] => [
    ...workflow.stageSets,
    ...userSetRows(workflow.key).map((row) => userSet(workflow, row)),
  ];

  /** The stage set a subject follows: the code's by key, else the user's; null without one. */
  const stageSetOf = (
    workflow: Workflow,
    key: string | null | undefined
  ): WorkflowStageSet | null => {
    if (key === null || key === undefined) return null;
    return (
      allSets(workflow).find((set) => set.key === key) ??
      refuse("unknownStageSet", { stageSet: key })
    );
  };

  const stageSetRecord = (workflow: Workflow, row: Row): StageSetRecord => {
    const set = userSet(workflow, row);
    return {
      id: row.id as string,
      version: row.version as number,
      workflow: workflow.key,
      key: set.key,
      label: set.label,
      stages: set.stages,
      source: "user",
      readOnly: false,
    };
  };

  // --- Subjects ---------------------------------------------------------------------

  /** The subject, its flow and its stage set. */
  const load = (ref: SubjectRef): Loaded => {
    const adapter =
      ownKey(subjects, ref.subjectType) ??
      refuse("notFound", { subjectType: ref.subjectType });
    const subject = adapter.read(ref.subjectId) ?? refuse("notFound");
    // Every adapter has a flow: the service refused one without when it was made.
    const candidates = byType.get(ref.subjectType) as Workflow[];
    const named = subject.workflow ?? null;
    let chosen: Workflow;
    if (named !== null)
      chosen =
        candidates.find((each) => each.key === named) ??
        refuse("notFound", { workflow: named });
    else if (candidates.length === 1) chosen = candidates[0] as Workflow;
    else
      throw new TypeError(
        `workflow: "${ref.subjectType}" has ${String(candidates.length)} flows, so its adapter must name each subject's workflow`
      );
    const workflow = effective(chosen.key);
    return {
      ref,
      adapter,
      subject,
      workflow,
      stageSet: stageSetOf(workflow, subject.stageSet),
    };
  };

  /** The subject's current state, known to its flow. */
  const stateOf = (loaded: Loaded): string => {
    const { state } = loaded.subject;
    if (state === null) return refuse("notStarted");
    return loaded.workflow.states.some((each) => each.key === state)
      ? state
      : refuse("unknownState", { state });
  };

  const factsOf = (
    loaded: Loaded,
    state: string,
    actorId: string | null
  ): TransitionFacts => ({
    state,
    stage: loaded.subject.stage ?? null,
    values: loaded.subject.values,
    actorId,
    subjectType: loaded.ref.subjectType,
    subjectId: loaded.ref.subjectId,
  });

  const checkVersion = (
    subject: WorkflowSubject,
    version: number | undefined
  ): void => {
    if (version !== undefined && version !== subject.version)
      throw new DataError(data.texts.versionConflict, "VERSION_CONFLICT", {
        details: { currentVersion: subject.version },
      });
  };

  /** The stage to enter `state` with: the one asked for (checked), else the state's first. */
  const stageFor = (
    loaded: Loaded,
    state: string,
    asked: string | null | undefined
  ): string | null => {
    if (asked === undefined || asked === null)
      return defaultStage(loaded.stageSet, state);
    const stage =
      loaded.stageSet === null ? null : findStage(loaded.stageSet, asked);
    return stage?.state === state
      ? asked
      : refuse("unknownStage", { stage: asked });
  };

  // --- Writing a step ---------------------------------------------------------------

  /** Adds the ledger row, has the owner write, runs the actions and the hook. */
  const write = (loaded: Loaded, step: Step): TransitionResult => {
    const { subject, adapter, workflow } = loaded;
    const last = sql.get<{ seq: number | null }>(
      "SELECT max(seq) AS seq FROM workflow_transition WHERE subject_type = ? AND subject_id = ?",
      loaded.ref.subjectType,
      loaded.ref.subjectId
    );
    const row = ledger.insert(
      {
        workflow_key: workflow.key,
        subject_type: loaded.ref.subjectType,
        subject_id: loaded.ref.subjectId,
        seq: (last?.seq ?? 0) + 1,
        kind: step.kind,
        transition_key: step.transition?.key ?? null,
        from_state: step.fromState,
        to_state: step.toState,
        from_stage: step.kind === "start" ? null : (subject.stage ?? null),
        to_stage: step.toStage,
        stage_set: loaded.stageSet?.key ?? null,
        actor_user_id: step.actorId,
        source: step.source,
        external_code: step.externalCode,
        reason: step.reason,
        occurred_at: step.occurredAt ?? data.now(),
        details: step.details,
      },
      { reason: step.reason === "" ? null : step.reason }
    );
    const record = toTransitionRecord(row);
    let version = subject.version;
    if (
      subject.state !== step.toState ||
      (subject.stage ?? null) !== step.toStage
    ) {
      adapter.write({
        id: subject.id,
        version: subject.version,
        state: step.toState,
        stage: step.toStage,
        record,
      });
      // The owner's write is checked: a state left unwritten, or written without a new
      // version, would part the record from its ledger and defeat the optimistic lock.
      const after = adapter.read(subject.id);
      if (
        after?.state !== step.toState ||
        (after.stage ?? null) !== step.toStage ||
        !(after.version > subject.version)
      )
        throw new TypeError(
          `workflow: the "${loaded.ref.subjectType}" adapter did not write the state "${step.toState}" with a new version`
        );
      version = after.version;
    }
    for (const action of step.transition?.actions ?? [])
      (actions[action.key] as TransitionAction)({
        params: action.params,
        record,
        subject,
      });
    onTransition?.({ record, subject });
    return { record, state: step.toState, stage: step.toStage, version };
  };

  /** Checks a transition for the actor and writes it, or throws why it cannot be taken. */
  const take = (
    loaded: Loaded,
    transition: WorkflowTransition,
    actorId: string | null,
    stage: string | null | undefined,
    extra: StepExtra
  ): TransitionResult => {
    const state = stateOf(loaded);
    if (!transition.from.includes(state))
      refuse("notFromState", { state, transition: transition.key });
    const blockers = blockersOf(
      loaded.workflow,
      transition,
      factsOf(loaded, state, actorId),
      ports
    );
    if (blockers.length > 0) blocked(blockers);
    if (transition.reason === "required" && extra.reason === "")
      refuse("reasonRequired", {}, [
        { field: "reason", message: texts.errors.reasonRequired },
      ]);
    return write(loaded, {
      ...extra,
      kind: "transition",
      transition,
      fromState: state,
      toState: transition.to,
      toStage: stageFor(loaded, transition.to, stage),
      actorId,
    });
  };

  /** A stage move inside the subject's state; a user needs the state's stage permissions. */
  const moveInside = (
    loaded: Loaded,
    stage: string,
    actorId: string | null,
    extra: StepExtra
  ): TransitionResult => {
    const state = stateOf(loaded);
    if ((loaded.subject.stage ?? null) === stage) refuse("sameStage");
    const blockers = stageBlockersOf(
      loaded.workflow,
      factsOf(loaded, state, actorId),
      ports
    );
    if (blockers.length > 0) blocked(blockers);
    return write(loaded, {
      ...extra,
      kind: "stage",
      transition: null,
      fromState: state,
      toState: state,
      toStage: stage,
      actorId,
    });
  };

  /** The transitions from the subject's state into `state` (and named `via`, when given). */
  const leadingTo = (
    loaded: Loaded,
    from: string,
    state: string,
    via?: string | null
  ): readonly WorkflowTransition[] => {
    const leading = transitionsFrom(loaded.workflow, from).filter(
      (each) =>
        each.to === state &&
        (via === undefined || via === null || each.key === via)
    );
    return leading.length === 0 ? refuse("noTransition", { state }) : leading;
  };

  const detailsOf = (reader: InputReader): JsonObject => {
    const value = reader.input.details;
    if (value === undefined) return {};
    if (isJsonObject(value)) return value;
    reader.issue("details", texts.issues.json);
    return {};
  };

  /** A code of an external source, trimmed, 1 to 64 characters. */
  const codeOf = (reader: InputReader): string => {
    const raw = reader.input.code;
    const code = reader.text("code", CODE_MAX);
    if (
      raw === undefined ||
      raw === null ||
      (typeof raw === "string" && raw.trim() === "")
    )
      reader.issue("code", texts.issues.externalCode);
    return code;
  };

  // --- In-use checks ----------------------------------------------------------------

  const currentRows = (workflowKey: string): CurrentRow[] =>
    sql.all<CurrentRow>(CURRENT_SQL, workflowKey);

  /** Refuses removing states that subjects, the user's stages or status maps still use. */
  const checkStatesFree = (
    workflow: Workflow,
    removed: readonly string[]
  ): void => {
    if (removed.length === 0) return;
    const gone = new Set(removed);
    const used = new Set<string>();
    for (const row of currentRows(workflow.key))
      if (gone.has(row.to_state)) used.add(row.to_state);
    for (const row of userSetRows(workflow.key))
      for (const stage of userSet(workflow, row).stages)
        if (gone.has(stage.state)) used.add(stage.state);
    for (const row of statusMaps.list({
      where: "workflow_key = ?",
      params: [workflow.key],
    }))
      if (gone.has(row.state as string)) used.add(row.state as string);
    if (used.size > 0) refuse("stateInUse", { states: [...used].sort() });
  };

  /**
   * Refuses a change to a user's stage set (`next`; null: its removal) that would strand what
   * uses it: a subject in a stage that goes away or moves to another state, a subject in a state
   * that is not final following a set that is renamed or removed, a status map whose stage no
   * set of the flow would have any more.
   */
  const checkSetFree = (
    workflow: Workflow,
    existing: Row,
    next: {
      key: string;
      stages: readonly { key: string; state: string }[];
    } | null
  ): void => {
    const oldCode = existing.code as string;
    const finals = new Set(
      workflow.states.filter((state) => state.final).map((state) => state.key)
    );
    const has = (
      set: { stages: readonly { key: string; state: string }[] },
      state: string,
      stage: string
    ): boolean =>
      set.stages.some((each) => each.key === stage && each.state === state);
    const used = new Set<string>();
    let stranded = 0;
    for (const row of currentRows(workflow.key)) {
      if (row.stage_set !== oldCode) continue;
      const lost =
        next === null || next.key !== oldCode
          ? !finals.has(row.to_state)
          : row.to_stage !== null && !has(next, row.to_state, row.to_stage);
      if (!lost) continue;
      stranded += 1;
      if (row.to_stage !== null) used.add(row.to_stage);
    }
    const others = [
      ...workflow.stageSets,
      ...userSetRows(workflow.key)
        .filter((row) => row.id !== existing.id)
        .map((row) => userSet(workflow, row)),
      ...(next === null ? [] : [next]),
    ];
    for (const map of statusMaps.list({
      where: "workflow_key = ? AND stage IS NOT NULL",
      params: [workflow.key],
    })) {
      const state = map.state as string;
      const stage = map.stage as string;
      if (others.some((set) => has(set, state, stage))) continue;
      stranded += 1;
      used.add(stage);
    }
    if (stranded > 0)
      refuse("stageInUse", {
        stageSet: oldCode,
        stages: [...used].sort(),
        count: stranded,
      });
  };

  /** Runs a check that compiles a layer, its problems' paths with `prefix` cut off. */
  const relative = (prefix: RegExp, work: () => unknown): void => {
    try {
      work();
    } catch (error) {
      // A layer's check throws nothing but its problems (`INVALID`, `invalidDefinition`).
      invalid(
        (error as WorkflowError).fields.map(({ field, message }) => ({
          field: field.replace(prefix, ""),
          message,
        }))
      );
    }
  };

  /** Where the user's map, then the flow's layers, send an external code. */
  const lookupExternal = (
    workflow: Workflow,
    source: string,
    code: string
  ): ExternalMapping | null => {
    const row = statusMaps.list({
      where: "workflow_key = ? AND source = ? AND external_key = ?",
      params: [workflow.key, source, uniqueKey(code)],
    })[0];
    if (row !== undefined)
      return {
        state: row.state as string,
        stage: (row.stage as string | null) ?? null,
        origin: "user",
      };
    const target = mapExternalCode(workflow, source, code);
    return target === null ? null : { ...target, origin: "default" };
  };

  // --- The service ------------------------------------------------------------------

  return {
    listWorkflows: (actorId) => {
      actorOf(actorId);
      return [...base.values()].map((workflow) => ({
        key: workflow.key,
        label: workflow.label,
        subjectType: workflow.subjectType,
        extended: extensionRow(workflow.key) !== undefined,
      }));
    },

    getWorkflow: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      reader.done();
      const workflow = effective(key);
      return { ...workflow, stageSets: allSets(workflow) };
    },

    analyze: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      reader.done();
      return analyzeWorkflow(effective(key));
    },

    status: (actorId, input) => {
      const actor = actorOf(actorId);
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      reader.done();
      const loaded = load(ref);
      const state = stateOf(loaded);
      const facts = factsOf(loaded, state, actor);
      const { stageSet, workflow } = loaded;
      const stage =
        facts.stage === null || stageSet === null
          ? null
          : findStage(stageSet, facts.stage);
      const status: SubjectStatus = {
        workflow: workflow.key,
        state,
        stateLabel: (
          workflow.states.find((each) => each.key === state) as {
            label: string;
          }
        ).label,
        stage: facts.stage,
        stageLabel: stage?.label ?? null,
        stageSet: stageSet?.key ?? null,
        version: loaded.subject.version,
        transitions: availableTransitions(workflow, facts, ports),
        stages: stageSet === null ? [] : stagesIn(stageSet, state),
        stageBlockers: stageBlockersOf(workflow, facts, ports),
      };
      return status;
    },

    history: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      reader.done();
      return ledger
        .list({
          where: "subject_type = ? AND subject_id = ?",
          params: [ref.subjectType, ref.subjectId],
          orderBy: "seq, created_at, id",
        })
        .map(toTransitionRecord);
    },

    listTransitions: (actorId, input = {}) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const where: string[] = [];
      const params: string[] = [];
      const add = (clause: string, value: string): void => {
        where.push(clause);
        params.push(value);
      };
      const given = (field: string): boolean =>
        reader.input[field] !== undefined;
      if (given("workflow"))
        add("workflow_key = ?", reader.workflow("workflow"));
      if (given("subjectType"))
        add("subject_type = ?", reader.dotted("subjectType"));
      if (given("state")) add("to_state = ?", reader.key("state"));
      if (given("actorId"))
        add("actor_user_id = ?", reader.text("actorId", 128));
      const from = reader.instant("from");
      if (from !== undefined) add("created_at >= ?", from);
      const to = reader.instant("to");
      if (to !== undefined) add("created_at < ?", to);
      const { limit, offset } = reader.input;
      reader.done();
      const clause = where.length === 0 ? "1 = 1" : where.join(" AND ");
      return {
        items: ledger
          .list({
            where: clause,
            params,
            orderBy: "created_at DESC, id DESC",
            limit:
              typeof limit === "number" &&
              Number.isSafeInteger(limit) &&
              limit > 0
                ? Math.min(limit, MAX_LIMIT)
                : DEFAULT_LIMIT,
            offset:
              typeof offset === "number" &&
              Number.isSafeInteger(offset) &&
              offset > 0
                ? offset
                : 0,
          })
          .map(toTransitionRecord),
        total: ledger.count({ where: clause, params }),
      };
    },

    getExtension: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      reader.done();
      baseOf(key);
      const row = extensionRow(key);
      return row === undefined ? null : toStoredExtension(row);
    },

    listStageSets: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      reader.done();
      const workflow = effective(key);
      return [
        ...workflow.stageSets.map((set): StageSetRecord => ({
          id: null,
          version: null,
          workflow: key,
          key: set.key,
          label: set.label,
          stages: set.stages,
          source: set.source,
          readOnly: true,
        })),
        ...userSetRows(key).map((row) => stageSetRecord(workflow, row)),
      ];
    },

    listStatusMaps: (actorId, input = {}) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const where: string[] = [];
      const params: string[] = [];
      if (reader.input.workflow !== undefined) {
        where.push("workflow_key = ?");
        params.push(reader.workflow("workflow"));
      }
      if (reader.input.source !== undefined) {
        where.push("source = ?");
        params.push(reader.source("source"));
      }
      reader.done();
      return statusMaps
        .list({
          where: where.length === 0 ? "1 = 1" : where.join(" AND "),
          params,
          orderBy: "workflow_key, source, external_key, id",
        })
        .map(toStatusMap);
    },

    mapExternal: (actorId, input) => {
      actorOf(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      const source = reader.source("source");
      const code = codeOf(reader);
      reader.done();
      return lookupExternal(effective(key), source, code);
    },

    transition: (actorId, input) => {
      const actor = actorOf(actorId);
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      const key = reader.key("transition");
      const version = reader.version("version");
      const reason = reader.text("reason");
      const stage = reader.optionalKey("stage");
      reader.done();
      return acting.as(actor, () => {
        const loaded = load(ref);
        checkVersion(loaded.subject, version);
        const transition =
          loaded.workflow.transitions.find((each) => each.key === key) ??
          refuse("unknownTransition", { transition: key });
        return take(loaded, transition, actor, stage, { ...USER_STEP, reason });
      });
    },

    moveStage: (actorId, input) => {
      const actor = actorOf(actorId);
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      const stageKey = reader.key("stage");
      const version = reader.version("version");
      const reason = reader.text("reason");
      const via = reader.optionalKey("transition");
      reader.done();
      return acting.as(actor, () => {
        const loaded = load(ref);
        checkVersion(loaded.subject, version);
        const state = stateOf(loaded);
        const stage =
          (loaded.stageSet === null
            ? null
            : findStage(loaded.stageSet, stageKey)) ??
          refuse("unknownStage", { stage: stageKey });
        const extra = { ...USER_STEP, reason };
        if (stage.state === state)
          return moveInside(loaded, stage.key, actor, extra);
        const leading = leadingTo(loaded, state, stage.state, via);
        if (leading.length > 1)
          refuse("ambiguousTransition", {
            transitions: leading.map((each) => each.key),
          });
        return take(
          loaded,
          leading[0] as WorkflowTransition,
          actor,
          stage.key,
          extra
        );
      });
    },

    start: (actorId, input) => {
      const actor = actorId === null ? null : actorOf(actorId);
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      const asked = reader.optionalKey("state");
      const stage = reader.optionalKey("stage");
      const reason = reader.text("reason");
      const details = detailsOf(reader);
      reader.done();
      return acting.as(actor, () => {
        const loaded = load(ref);
        if (
          sql.get(
            "SELECT id FROM workflow_transition WHERE subject_type = ? AND subject_id = ? LIMIT 1",
            ref.subjectType,
            ref.subjectId
          ) !== undefined
        )
          refuse("alreadyStarted");
        // Where the owner put the record, unless an import names a state; a record without one
        // starts in the flow's initial state.
        const state = asked ?? loaded.subject.state ?? loaded.workflow.initial;
        if (!loaded.workflow.states.some((each) => each.key === state))
          refuse("unknownState", { state });
        return write(loaded, {
          kind: "start",
          transition: null,
          fromState: null,
          toState: state,
          toStage: stageFor(loaded, state, stage),
          actorId: actor,
          source: actor === null ? "system" : "user",
          externalCode: null,
          reason,
          occurredAt: null,
          details,
        });
      });
    },

    applyExternal: (input) => {
      const reader = readInput(input, texts);
      const ref = subjectRefOf(reader);
      const source = reader.source("source");
      const code = codeOf(reader);
      const at = reader.instant("at");
      const reason = reader.text("reason");
      const details = detailsOf(reader);
      reader.done();
      return acting.as(null, (): ExternalResult => {
        const loaded = load(ref);
        const state = stateOf(loaded);
        const target = lookupExternal(loaded.workflow, source, code);
        if (target === null) return { applied: false, why: "unmapped" };
        const extra: StepExtra = {
          reason,
          source,
          externalCode: code,
          occurredAt: at ?? null,
          details,
        };
        if (target.state === state) {
          if (
            target.stage === null ||
            target.stage === (loaded.subject.stage ?? null)
          )
            return { applied: false, why: "unchanged" };
          stageFor(loaded, state, target.stage);
          return {
            applied: true,
            result: moveInside(loaded, target.stage, null, extra),
          };
        }
        const leading = leadingTo(loaded, state, target.state);
        // The system takes the first one it may, in button order; when none may be taken, the
        // first one's blockers are the answer.
        const facts = factsOf(loaded, state, null);
        const chosen =
          leading.find(
            (each) =>
              blockersOf(loaded.workflow, each, facts, ports).length === 0
          ) ?? (leading[0] as WorkflowTransition);
        return {
          applied: true,
          result: take(loaded, chosen, null, target.stage, extra),
        };
      });
    },

    saveExtension: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      const version = reader.version("version");
      const raw = reader.input.extension;
      if (!isRecord(raw)) reader.issue("extension", texts.issues.notObject);
      reader.done();
      const workflow = baseOf(key);
      const extension = raw as Record<string, unknown>;
      const foreign = Object.keys(extension).filter(
        (name) => !USER_EXTENSION_KEYS.includes(name)
      );
      if (foreign.length > 0)
        invalid(
          foreign.map((name) => ({
            field: name,
            message: texts.issues.unknownField(name),
          }))
        );
      const layer = { ...extension, source: "user" } as WorkflowExtension;
      extendWorkflow(workflow, layer, userOptions);
      return acting.as(actor, () => {
        const row = extensionRow(key);
        const before =
          row === undefined
            ? []
            : (toStoredExtension(row).extension.states ?? []).map((s) => s.key);
        const after = new Set((layer.states ?? []).map((s) => s.key));
        checkStatesFree(
          workflow,
          before.filter((state) => !after.has(state))
        );
        const stored: Record<string, unknown> = { ...extension };
        if (row === undefined) {
          if (version !== undefined) refuse("notFound");
          return toStoredExtension(
            extensions.insert({ workflow_key: key, extension: stored })
          );
        }
        return toStoredExtension(
          extensions.update(
            row.id as string,
            lockOf(version, row.version as number),
            { extension: stored }
          )
        );
      });
    },

    removeExtension: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      const version = reader.requiredVersion("version");
      reader.done();
      const workflow = baseOf(key);
      acting.as(actor, () => {
        const row = extensionRow(key) ?? refuse("notFound");
        checkStatesFree(
          workflow,
          (toStoredExtension(row).extension.states ?? []).map((s) => s.key)
        );
        extensions.remove(row.id as string, version);
      });
    },

    saveStageSet: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      const id = reader.optionalId("id");
      const version = reader.version("version");
      reader.done();
      const workflow = effective(key);
      const { key: code, label, stages: items } = reader.input;
      // The set is checked as a layer would add it: its key not the code's, its stages' states
      // known; the problems' paths start at the set.
      relative(/^stageSets\[0\]\./, () =>
        extendWorkflow(
          workflow,
          { source: "user", stageSets: [{ key: code, label, stages: items }] },
          userOptions
        )
      );
      const wanted = (items as Record<string, unknown>[]).map(
        (stage, index) => ({
          code: stage.key as string,
          label: (stage.label as string).trim(),
          state: stage.state as string,
          sort_order: typeof stage.order === "number" ? stage.order : index,
          expected_min:
            typeof stage.expectedMinutes === "number"
              ? stage.expectedMinutes
              : null,
          attributes: (stage.attributes ?? {}) as JsonObject,
        })
      );
      const values = { code: code as string, label: (label as string).trim() };
      return acting.as(actor, () => {
        const clash = stageSets.list({
          where: "workflow_key = ? AND code = ?",
          params: [key, values.code],
        })[0];
        if (clash !== undefined && clash.id !== id)
          refuse("keyTaken", { key: values.code }, [
            { field: "key", message: texts.errors.keyTaken },
          ]);
        let row: Row;
        if (id === undefined)
          row = stageSets.insert({ workflow_key: key, ...values });
        else {
          const existing = stageSets.require(id);
          if (existing.workflow_key !== key) refuse("notFound");
          const own = stages.list({ where: "stage_set_id = ?", params: [id] });
          checkSetFree(workflow, existing, {
            key: values.code,
            stages: wanted.map((stage) => ({
              key: stage.code,
              state: stage.state,
            })),
          });
          // The revision moves on with every save, so the set's version locks its stages too.
          row = stageSets.update(
            id,
            lockOf(version, existing.version as number),
            { ...values, revision: (existing.revision as number) + 1 }
          );
          for (const stage of own)
            if (!wanted.some((each) => each.code === stage.code))
              stages.remove(stage.id as string, stage.version as number);
        }
        const kept = stages.list({
          where: "stage_set_id = ?",
          params: [row.id as string],
        });
        for (const stage of wanted) {
          const existing = kept.find((each) => each.code === stage.code);
          if (existing === undefined)
            stages.insert({ stage_set_id: row.id as string, ...stage });
          else
            stages.update(
              existing.id as string,
              existing.version as number,
              stage
            );
        }
        return stageSetRecord(workflow, row);
      });
    },

    removeStageSet: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const id = reader.id("id");
      const version = reader.requiredVersion("version");
      reader.done();
      acting.as(actor, () => {
        const row = stageSets.require(id);
        checkSetFree(effective(row.workflow_key as string), row, null);
        for (const stage of stages.list({
          where: "stage_set_id = ?",
          params: [id],
        }))
          stages.remove(stage.id as string, stage.version as number);
        stageSets.remove(id, version);
      });
    },

    saveStatusMap: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const key = reader.workflow("workflow");
      const id = reader.optionalId("id");
      const version = reader.version("version");
      const source = reader.source("source");
      const code = codeOf(reader);
      const state = reader.key("state");
      const stage = reader.optionalKey("stage") ?? null;
      const note = reader.text("note", NOTE_MAX);
      reader.done();
      const workflow = effective(key);
      if (!workflow.states.some((each) => each.key === state))
        invalid([
          { field: "state", message: texts.issues.unknownState(state) },
        ]);
      if (
        stage !== null &&
        !allSets(workflow).some((set) =>
          set.stages.some((each) => each.key === stage && each.state === state)
        )
      )
        invalid([
          { field: "stage", message: texts.issues.unknownStage(stage) },
        ]);
      const values = {
        workflow_key: key,
        source,
        external_code: code,
        external_key: uniqueKey(code),
        state,
        stage,
        note,
      };
      return acting.as(actor, (): StatusMapRecord => {
        const clash = statusMaps.list({
          where: "workflow_key = ? AND source = ? AND external_key = ?",
          params: [key, source, values.external_key],
        })[0];
        if (clash !== undefined && clash.id !== id)
          refuse("keyTaken", { code }, [
            { field: "code", message: texts.errors.keyTaken },
          ]);
        if (id === undefined) return toStatusMap(statusMaps.insert(values));
        const existing = statusMaps.require(id);
        // A map belongs to its flow: an id of another flow's map is not one of this flow's.
        if (existing.workflow_key !== key) refuse("notFound");
        return toStatusMap(
          statusMaps.update(
            id,
            lockOf(version, existing.version as number),
            values
          )
        );
      });
    },

    removeStatusMap: (actorId, input) => {
      const actor = requireManage(actorId);
      const reader = readInput(input, texts);
      const id = reader.id("id");
      const version = reader.requiredVersion("version");
      reader.done();
      acting.as(actor, () => {
        statusMaps.remove(id, version);
      });
    },
  };
};

export type { TransitionEvent, WorkflowServiceOptions };
export { createWorkflowService };
