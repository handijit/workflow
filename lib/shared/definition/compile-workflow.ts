import type { FieldIssue } from "@handijitcom/data";

import type {
  Tone,
  Workflow,
  WorkflowStageSet,
  WorkflowState,
  WorkflowTransition,
} from "../../types/workflow";
import { workflowError } from "../errors/workflow-error";
import { WORKFLOW_TEXTS } from "../texts/workflow.texts";
import {
  isTypeKey,
  isFieldName,
  isRecord,
  isSourceKey,
  reasonRank,
} from "../validate/keys";
import type { Checker, CompileOptions, Draft, TransitionDraft } from "./draft";
import {
  at,
  join,
  keyList,
  label,
  list,
  object,
  onlyKeys,
  optionalOrder,
  optionalReason,
  optionalText,
  optionalTone,
  parseActions,
  parseExternalCodes,
  parseFields,
  parseFrom,
  parseGuard,
  parsePermissions,
  parseRequirements,
  parseStageSet,
  parseState,
  parseTransition,
  MESSAGE_MAX,
  DESCRIPTION_MAX,
} from "./parse-parts";

const DEFINITION_KEYS = [
  "key",
  "subjectType",
  "label",
  "initial",
  "states",
  "transitions",
  "fields",
  "stageSets",
  "externalCodes",
];
const EXTENSION_KEYS = [
  "source",
  "states",
  "transitions",
  "stateChanges",
  "transitionChanges",
  "fields",
  "stageSets",
  "externalCodes",
];
const STATE_CHANGE_KEYS = [
  "label",
  "tone",
  "order",
  "description",
  "stagePermissions",
];
const TRANSITION_CHANGE_KEYS = [
  "label",
  "order",
  "tone",
  "from",
  "guard",
  "guardMessage",
  "requiredFields",
  "requires",
  "permissions",
  "reason",
  "actions",
  "disabled",
];

const checkerOf = (options: CompileOptions): Checker => {
  const issues: FieldIssue[] = [];
  return {
    texts: options.texts ?? WORKFLOW_TEXTS,
    options,
    issues,
    issue: (field, message) => {
      issues.push({ field, message });
    },
  };
};

/** The definition's layer as a draft, or null when it is too broken to extend. */
const draftOf = (check: Checker, value: unknown): Draft | null => {
  if (!isRecord(value)) {
    check.issue("", check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, "", value, DEFINITION_KEYS);
  if (!isTypeKey(value.key)) check.issue("key", check.texts.issues.workflowKey);
  if (!isTypeKey(value.subjectType))
    check.issue("subjectType", check.texts.issues.subjectType);
  const name = label(check, "label", value.label);
  const key = isTypeKey(value.key) ? value.key : "";
  const draft: Draft = {
    key,
    subjectType: isTypeKey(value.subjectType) ? value.subjectType : "",
    label: name ?? "",
    initial: "",
    states: new Map(),
    transitions: new Map(),
    fields: {},
    stageSets: new Map(),
    externalCodes: new Map(),
    layers: [],
    seq: 0,
  };
  const states = list(check, "states", value.states);
  if (states !== null && states.length === 0)
    check.issue("states", check.texts.issues.statesEmpty);
  (states ?? []).forEach((item, index) => {
    const state = parseState(check, at("states", index), item, draft, key);
    if (state !== null) draft.states.set(state.key, state);
  });
  const initial = draft.states.get(value.initial as string);
  if (typeof value.initial !== "string" || value.initial === "")
    check.issue("initial", check.texts.issues.required);
  else if (initial === undefined)
    check.issue("initial", check.texts.issues.unknownState(value.initial));
  else if (initial.final)
    check.issue("initial", check.texts.issues.initialFinal);
  else draft.initial = initial.key;
  parseFields(check, "fields", value.fields, draft);
  addStageSets(check, "stageSets", value.stageSets, draft, key);
  (list(check, "transitions", value.transitions) ?? []).forEach(
    (item, index) => {
      const transition = parseTransition(
        check,
        at("transitions", index),
        item,
        draft,
        key
      );
      if (transition !== null)
        draft.transitions.set(transition.key, transition);
    }
  );
  parseExternalCodes(check, "externalCodes", value.externalCodes, draft);
  return draft;
};

const addStageSets = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  source: string
): void => {
  (list(check, path, value) ?? []).forEach((item, index) => {
    const set = parseStageSet(check, at(path, index), item, draft, source);
    if (set !== null) draft.stageSets.set(set.key, set);
  });
};

/** Applies one extension to the draft, its problems reported under `path`. */
const applyExtension = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): void => {
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return;
  }
  onlyKeys(check, path, value, EXTENSION_KEYS);
  const source =
    isSourceKey(value.source) && value.source !== draft.key
      ? value.source
      : null;
  if (!isSourceKey(value.source))
    check.issue(join(path, "source"), check.texts.issues.source);
  else if (source === null)
    check.issue(join(path, "source"), check.texts.issues.taken(value.source));
  const layer = source ?? "";
  (list(check, join(path, "states"), value.states) ?? []).forEach(
    (item, index) => {
      const state = parseState(
        check,
        at(join(path, "states"), index),
        item,
        draft,
        layer
      );
      if (state !== null) draft.states.set(state.key, state);
    }
  );
  applyStateChanges(
    check,
    join(path, "stateChanges"),
    value.stateChanges,
    draft
  );
  parseFields(check, join(path, "fields"), value.fields, draft);
  addStageSets(check, join(path, "stageSets"), value.stageSets, draft, layer);
  (list(check, join(path, "transitions"), value.transitions) ?? []).forEach(
    (item, index) => {
      const transition = parseTransition(
        check,
        at(join(path, "transitions"), index),
        item,
        draft,
        layer
      );
      if (transition !== null)
        draft.transitions.set(transition.key, transition);
    }
  );
  applyTransitionChanges(
    check,
    join(path, "transitionChanges"),
    value.transitionChanges,
    draft,
    layer
  );
  parseExternalCodes(
    check,
    join(path, "externalCodes"),
    value.externalCodes,
    draft
  );
  draft.layers.push(layer);
};

const applyStateChanges = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): void => {
  for (const [key, change] of Object.entries(
    object(check, path, value) ?? {}
  )) {
    const changePath = join(path, key);
    const state = draft.states.get(key);
    if (state === undefined) {
      check.issue(changePath, check.texts.issues.unknownState(key));
      continue;
    }
    if (!isRecord(change)) {
      check.issue(changePath, check.texts.issues.notObject);
      continue;
    }
    onlyKeys(check, changePath, change, STATE_CHANGE_KEYS);
    if (change.label !== undefined) {
      const name = label(check, join(changePath, "label"), change.label);
      if (name !== null) state.label = name;
    }
    state.tone =
      optionalTone(check, join(changePath, "tone"), change.tone) ?? state.tone;
    state.order =
      optionalOrder(check, join(changePath, "order"), change.order) ??
      state.order;
    if (change.description !== undefined)
      state.description = optionalText(
        check,
        join(changePath, "description"),
        change.description,
        DESCRIPTION_MAX
      );
    for (const permission of parsePermissions(
      check,
      join(changePath, "stagePermissions"),
      change.stagePermissions
    ))
      if (!state.stagePermissions.includes(permission))
        state.stagePermissions.push(permission);
  }
};

const applyTransitionChanges = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  source: string
): void => {
  for (const [key, change] of Object.entries(
    object(check, path, value) ?? {}
  )) {
    const changePath = join(path, key);
    const transition = draft.transitions.get(key);
    if (transition === undefined) {
      check.issue(changePath, check.texts.issues.unknownTransition(key));
      continue;
    }
    if (!isRecord(change)) {
      check.issue(changePath, check.texts.issues.notObject);
      continue;
    }
    onlyKeys(check, changePath, change, TRANSITION_CHANGE_KEYS);
    applyTransitionChange(check, changePath, change, draft, transition, source);
  }
};

const applyTransitionChange = (
  check: Checker,
  path: string,
  change: Record<string, unknown>,
  draft: Draft,
  transition: TransitionDraft,
  source: string
): void => {
  if (change.disabled !== undefined && typeof change.disabled !== "boolean")
    check.issue(join(path, "disabled"), check.texts.issues.boolean);
  if (change.disabled === true) {
    if (transition.source === draft.key)
      check.issue(
        join(path, "disabled"),
        check.texts.issues.definitionTransition
      );
    else draft.transitions.delete(transition.key);
    return;
  }
  if (change.label !== undefined) {
    const name = label(check, join(path, "label"), change.label);
    if (name !== null) transition.label = name;
  }
  transition.order =
    optionalOrder(check, join(path, "order"), change.order) ?? transition.order;
  transition.tone =
    optionalTone(check, join(path, "tone"), change.tone) ?? transition.tone;
  if (change.from !== undefined)
    for (const state of parseFrom(
      check,
      join(path, "from"),
      change.from,
      draft,
      transition.to
    ))
      if (!transition.from.includes(state)) transition.from.push(state);
  if (change.guard !== undefined) {
    const guard = parseGuard(check, join(path, "guard"), change.guard, draft);
    const message = optionalText(
      check,
      join(path, "guardMessage"),
      change.guardMessage,
      MESSAGE_MAX
    );
    if (guard !== null)
      transition.guards.push({
        expression: guard,
        message: message === "" ? null : message,
        source,
      });
  } else if (change.guardMessage !== undefined)
    check.issue(join(path, "guard"), check.texts.issues.required);
  for (const field of keyList(
    check,
    join(path, "requiredFields"),
    change.requiredFields,
    isFieldName,
    check.texts.issues.fieldName
  ))
    if (!transition.requiredFields.includes(field))
      transition.requiredFields.push(field);
  transition.requires.push(
    ...parseRequirements(check, join(path, "requires"), change.requires)
  );
  for (const permission of parsePermissions(
    check,
    join(path, "permissions"),
    change.permissions
  ))
    if (!transition.permissions.includes(permission))
      transition.permissions.push(permission);
  const reason = optionalReason(check, join(path, "reason"), change.reason);
  if (reason !== undefined) {
    if (reasonRank(reason) < reasonRank(transition.reason))
      check.issue(join(path, "reason"), check.texts.issues.reasonLowered);
    else transition.reason = reason;
  }
  transition.actions.push(
    ...parseActions(check, join(path, "actions"), change.actions)
  );
};

// What a compiled flow does not show but another layer needs: where each state and transition
// was added (the tie-breaker of equal orders) and a transition's own tone (null: its target
// state's, which a later layer may change). Kept beside the frozen objects, not on them.
const PLACES = new WeakMap<object, number>();
const OWN_TONES = new WeakMap<object, Tone | null>();
const NEXT_PLACE = new WeakMap<object, number>();

const byPlace = (
  a: { order: number; seq: number },
  b: { order: number; seq: number }
): number => a.order - b.order || a.seq - b.seq;

/** The draft as a frozen flow: `"any"` written out, everything in its order. */
const freeze = (draft: Draft): Workflow => {
  const states = [...draft.states.values()].sort(byPlace);
  const final = new Set(
    states.filter((state) => state.final).map((s) => s.key)
  );
  const toneOf = new Map<string, Tone>(states.map((s) => [s.key, s.tone]));
  const place = new Map(states.map((state, index) => [state.key, index]));
  const transitions = [...draft.transitions.values()]
    .sort(byPlace)
    .map((t): WorkflowTransition => {
      const frozen: WorkflowTransition = Object.freeze({
        key: t.key,
        label: t.label,
        from: Object.freeze(
          states
            .map((state) => state.key)
            .filter((state) =>
              t.fromAny
                ? state !== t.to &&
                  (!final.has(state) || t.from.includes(state))
                : t.from.includes(state)
            )
        ),
        fromAny: t.fromAny,
        to: t.to,
        guards: Object.freeze(
          t.guards.map((guard) => Object.freeze({ ...guard }))
        ),
        requiredFields: Object.freeze([...t.requiredFields]),
        requires: Object.freeze(
          t.requires.map((requirement) => Object.freeze({ ...requirement }))
        ),
        permissions: Object.freeze([...t.permissions]),
        reason: t.reason,
        actions: Object.freeze(
          t.actions.map((action) => Object.freeze({ ...action }))
        ),
        order: t.order,
        tone: t.tone ?? (toneOf.get(t.to) as Tone),
        source: t.source,
      });
      PLACES.set(frozen, t.seq);
      OWN_TONES.set(frozen, t.tone);
      return frozen;
    });
  const stageSets = [...draft.stageSets.values()].map((set): WorkflowStageSet =>
    Object.freeze({
      key: set.key,
      label: set.label,
      source: set.source,
      stages: Object.freeze(
        [...set.stages]
          .sort(
            (a, b) =>
              (place.get(a.state) as number) - (place.get(b.state) as number) ||
              byPlace(a, b)
          )
          .map((stage) =>
            Object.freeze({
              key: stage.key,
              label: stage.label,
              state: stage.state,
              order: stage.order,
              expectedMinutes: stage.expectedMinutes,
              attributes: stage.attributes,
            })
          )
      ),
    })
  );
  const workflow: Workflow = Object.freeze({
    key: draft.key,
    subjectType: draft.subjectType,
    label: draft.label,
    initial: draft.initial,
    states: Object.freeze(
      states.map(({ seq, ...state }): WorkflowState => {
        const frozen = Object.freeze({
          ...state,
          stagePermissions: Object.freeze([...state.stagePermissions]),
        });
        PLACES.set(frozen, seq);
        return frozen;
      })
    ),
    transitions: Object.freeze(transitions),
    fields: Object.freeze({ ...draft.fields }),
    stageSets: Object.freeze(stageSets),
    externalCodes: Object.freeze(
      Object.fromEntries(
        [...draft.externalCodes].map(([source, codes]) => [
          source,
          Object.freeze(
            Object.fromEntries(
              [...codes].map(([code, target]) => [code, Object.freeze(target)])
            )
          ),
        ])
      )
    ),
    layers: Object.freeze([...draft.layers]),
  });
  NEXT_PLACE.set(workflow, draft.seq);
  return workflow;
};

/** A compiled flow back as a draft, so another layer can be applied to it. */
const thaw = (workflow: Workflow): Draft => {
  const final = new Set(
    workflow.states.filter((state) => state.final).map((state) => state.key)
  );
  // A flow that crossed a process lost its side tables: its list positions stand in.
  let next = 0;
  const placeOf = (item: object): number => {
    const place = PLACES.get(item) ?? next;
    next = Math.max(next, place + 1);
    return place;
  };
  const states = new Map(
    workflow.states.map((state) => [
      state.key,
      {
        ...state,
        stagePermissions: [...state.stagePermissions],
        seq: placeOf(state),
      },
    ])
  );
  const transitions = new Map(
    workflow.transitions.map((t) => [
      t.key,
      {
        ...t,
        // With "any", only the final states it names were written out by hand.
        from: t.fromAny
          ? t.from.filter((state) => final.has(state))
          : [...t.from],
        guards: [...t.guards],
        requiredFields: [...t.requiredFields],
        requires: [...t.requires],
        permissions: [...t.permissions],
        actions: [...t.actions],
        tone: OWN_TONES.has(t) ? (OWN_TONES.get(t) as Tone | null) : t.tone,
        seq: placeOf(t),
      },
    ])
  );
  const stageSets = new Map(
    workflow.stageSets.map((set) => [
      set.key,
      {
        ...set,
        stages: set.stages.map((stage, index) => ({ ...stage, seq: index })),
      },
    ])
  );
  return {
    key: workflow.key,
    subjectType: workflow.subjectType,
    label: workflow.label,
    initial: workflow.initial,
    states,
    transitions,
    fields: { ...workflow.fields },
    stageSets,
    externalCodes: new Map(
      Object.entries(workflow.externalCodes).map(([source, codes]) => [
        source,
        new Map(Object.entries(codes)),
      ])
    ),
    layers: [...workflow.layers],
    seq: Math.max(next, NEXT_PLACE.get(workflow) ?? 0),
  };
};

const fail = (check: Checker): never => {
  throw workflowError(
    check.texts.errors.invalidDefinition,
    "invalidDefinition",
    check.issues
  );
};

/**
 * The problems of a definition and its extensions, empty when they compile: each with the path
 * of the value to correct (`transitions[2].to`, `extensions[0].states[1].key`) and a Turkish
 * sentence. Nothing is thrown for a bad definition.
 */
const checkWorkflow = (
  definition: unknown,
  extensions: readonly unknown[] = [],
  options: CompileOptions = {}
): readonly FieldIssue[] => {
  const check = checkerOf(options);
  const draft = draftOf(check, definition);
  if (draft !== null)
    extensions.forEach((extension, index) => {
      applyExtension(check, at("extensions", index), extension, draft);
    });
  return check.issues;
};

/**
 * A flow with its layers applied in order (the package's default, then a sector package's,
 * then the user's own) and checked: frozen, `"any"` written out, states, transitions and stages
 * in their order. A problem anywhere throws `WorkflowError` (`INVALID_DEFINITION`) with every
 * problem in `fields`, the paths as `checkWorkflow` gives them.
 */
const compileWorkflow = (
  definition: unknown,
  extensions: readonly unknown[] = [],
  options: CompileOptions = {}
): Workflow => {
  const check = checkerOf(options);
  const draft = draftOf(check, definition);
  if (draft !== null)
    extensions.forEach((extension, index) => {
      applyExtension(check, at("extensions", index), extension, draft);
    });
  if (draft === null || check.issues.length > 0) return fail(check);
  return freeze(draft);
};

/**
 * One more layer over a compiled flow (the user's extension over the code's layers), checked:
 * the problems' paths start at the extension (`transitions[0].to`). Throws `WorkflowError`
 * (`INVALID_DEFINITION`) on any problem; the flow given is left as it is.
 */
const extendWorkflow = (
  workflow: Workflow,
  extension: unknown,
  options: CompileOptions = {}
): Workflow => {
  const check = checkerOf(options);
  const draft = thaw(workflow);
  applyExtension(check, "", extension, draft);
  if (check.issues.length > 0) return fail(check);
  return freeze(draft);
};

export type { CompileOptions };
export { checkWorkflow, compileWorkflow, extendWorkflow };
