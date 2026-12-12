import type { JsonValue } from "@handijitcom/data";

/** A JSON object: the parameters of a requirement or an action, a stage's own attributes. */
type JsonObject = {
  readonly [key: string]: JsonValue;
};
/** How a state or a transition is coloured on screen; the program maps it to its tokens. */
type Tone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";
/** Whether a transition asks the user why: never, if they want to, or always. */
type ReasonRule = "none" | "optional" | "required";
/** A state of a flow (`open`, `in_progress`, `closed`). */
type StateDefinition = {
  /** The state's key, `[a-z][a-z0-9_]*`, at most 64 characters; what the owner's record keeps. */
  key: string;
  /** The name shown on screen (Turkish). */
  label: string;
  /**
   * A final state (`closed`, `cancelled`): a transition `from: "any"` never leaves it and the flow
   * may end there. A transition that names it in `from` (a reopening) still leaves it.
   */
  final?: boolean;
  /** Its colour on a badge or a board column; default `neutral`. */
  tone?: Tone;
  /** Its place on a board and in lists; default its place in the list. */
  order?: number;
  /** One sentence for the editor. */
  description?: string;
  /**
   * The permission keys (`@handijitcom/access`) a user needs, all of them, to move a subject from
   * one stage of this state to another (`moveStage` inside the state). Default none: any user
   * may move it along its stages; a transition into the state asks for the transition's own.
   */
  stagePermissions?: readonly string[];
};
/** A requirement the host checks before a transition: a document attached, an approval given. */
type Requirement = {
  /** The host's requirement key (`attachment.attached`, `approval.approved`). */
  key: string;
  /** What the host's check is told besides the subject (`{ label: "delivery" }`). */
  params?: JsonObject;
  /** The sentence shown while it is not met; default the host's answer or a generic one. */
  message?: string;
};
/** An action run after a transition, in the same transaction: by key, or by key and params. */
type ActionRef =
  | string
  | {
      key: string;
      params?: JsonObject;
    };
/** A transition of a flow: from some states to one state, with what it asks first. */
type TransitionDefinition = {
  /** The transition's key, `[a-z][a-z0-9_]*`, at most 64 characters. */
  key: string;
  /** The button's text (Turkish): "Tamamla", "Yeniden aç". */
  label: string;
  /**
   * The states it leaves: a list, or `"any"` for every state that is not final and not `to`
   * (a cancellation).
   */
  from: readonly string[] | "any";
  /** The state it enters. */
  to: string;
  /** A condition in the host's formula language over the subject's values; must hold. */
  guard?: string;
  /** The sentence shown while `guard` does not hold; default a generic one. */
  guardMessage?: string;
  /** The subject's fields that must not be empty (a value, not blank text, not an empty list). */
  requiredFields?: readonly string[];
  /** The host's requirements that must be met. */
  requires?: readonly Requirement[];
  /** The permission keys (`@handijitcom/access`) a user needs, all of them. */
  permissions?: readonly string[];
  /** Whether the user is asked why; default `none`. */
  reason?: ReasonRule;
  /** The host's actions run after it, in order, in the same transaction. */
  actions?: readonly ActionRef[];
  /** Its place among the buttons; default its place in the list. */
  order?: number;
  /** The button's colour; default the target state's. */
  tone?: Tone;
};
/** A stage of a stage set: a step inside one core state (`paint` inside `in_progress`). */
type StageDefinition = {
  /** The stage's key, unique in its set; `[a-z][a-z0-9_]*`, at most 64 characters. */
  key: string;
  /** The name shown on screen. */
  label: string;
  /** The core state it belongs to. */
  state: string;
  /** Its place inside its state; default its place in the list. */
  order?: number;
  /** How long a subject is expected to stay, in minutes (a board's colour threshold). */
  expectedMinutes?: number | null;
  /** The owner's own facts about the stage (a message template code). */
  attributes?: JsonObject;
};
/** A named list of stages mapped to the core states. */
type StageSetDefinition = {
  /** The set's key, what the owner's record type names; letters, digits, `_`, `.`, `-`. */
  key: string;
  /** The name shown on screen. */
  label: string;
  /** The stages, each in one core state. */
  stages: readonly StageDefinition[];
};
/** Where an external status code leads: a state, or a state and one of its stages. */
type ExternalTarget =
  | string
  | {
      state: string;
      stage?: string | null;
    };
/**
 * External status codes by source (`cargo.yurtici`), each code mapped to a state: a carrier's,
 * a marketplace's or an integrator's statuses.
 */
type ExternalCodes = Readonly<
  Record<string, Readonly<Record<string, ExternalTarget>>>
>;
/** A flow as its owner package writes it: the default layer. */
type WorkflowDefinition = {
  /** The flow's key, `<short name>.<name>` (`workorder.work_order`, `workorder.workshop`). */
  key: string;
  /** The record type it governs, `<short name>.<entity>` (`workorder.work_order`). */
  subjectType: string;
  /** The flow's name shown in the editor. */
  label: string;
  /** The state a new subject starts in; not final. */
  initial: string;
  states: readonly StateDefinition[];
  transitions: readonly TransitionDefinition[];
  /** The names of the subject's fields, for the required-field messages. */
  fields?: Readonly<Record<string, string>>;
  stageSets?: readonly StageSetDefinition[];
  externalCodes?: ExternalCodes;
};
/** What an extension changes on a state it did not add. */
type StateChange = {
  label?: string;
  tone?: Tone;
  order?: number;
  description?: string;
  /** More permission keys for a stage move inside the state; added to the ones there. */
  stagePermissions?: readonly string[];
};
/**
 * What an extension changes on a transition it did not add. Its conditions only tighten: a
 * guard is added to the ones there, fields, requirements, permissions and actions are added,
 * the reason rule only rises. `from` is the one widening: it adds states the transition leaves
 * (a state this layer added joins it), each still under all of the transition's conditions. An
 * extension may disable a transition another extension added, never one of the definition's.
 */
type TransitionChange = {
  label?: string;
  order?: number;
  tone?: Tone;
  /** More states it leaves: a state this layer added joins a transition of an earlier one. */
  from?: readonly string[];
  guard?: string;
  guardMessage?: string;
  requiredFields?: readonly string[];
  requires?: readonly Requirement[];
  permissions?: readonly string[];
  reason?: ReasonRule;
  actions?: readonly ActionRef[];
  disabled?: boolean;
};
/** A layer over a flow: a sector package's, or the user's own. */
type WorkflowExtension = {
  /** Who wrote it: a package (`paket.lastik`) or `user`. */
  source: string;
  /** New states. */
  states?: readonly StateDefinition[];
  /** New transitions. */
  transitions?: readonly TransitionDefinition[];
  /** Changes to states of earlier layers, by key. */
  stateChanges?: Readonly<Record<string, StateChange>>;
  /** Changes to transitions of earlier layers, by key. */
  transitionChanges?: Readonly<Record<string, TransitionChange>>;
  /** More field names. */
  fields?: Readonly<Record<string, string>>;
  /** New stage sets. */
  stageSets?: readonly StageSetDefinition[];
  /** More external codes; a code an earlier layer mapped is mapped again. */
  externalCodes?: ExternalCodes;
};
/** A state of a compiled flow. */
type WorkflowState = {
  key: string;
  label: string;
  final: boolean;
  tone: Tone;
  order: number;
  description: string;
  /** The permissions a user needs for a stage move inside it, every layer's. */
  stagePermissions: readonly string[];
  /** The layer that added it: the flow's key, or an extension's source. */
  source: string;
};
/** A guard of a compiled transition: one per layer that added one. */
type WorkflowGuard = {
  expression: string;
  /** The sentence shown while it does not hold; null for the generic one. */
  message: string | null;
  source: string;
};
/** An action of a compiled transition. */
type WorkflowAction = {
  key: string;
  params: JsonObject;
};
/** A requirement of a compiled transition. */
type WorkflowRequirement = {
  key: string;
  params: JsonObject;
  message: string | null;
};
/** A transition of a compiled flow: every layer applied, `from` written out. */
type WorkflowTransition = {
  key: string;
  label: string;
  /** The states it leaves, `"any"` written out. */
  from: readonly string[];
  /** Whether it was written `from: "any"`: a state a later layer adds is left by it too. */
  fromAny: boolean;
  to: string;
  guards: readonly WorkflowGuard[];
  requiredFields: readonly string[];
  requires: readonly WorkflowRequirement[];
  permissions: readonly string[];
  reason: ReasonRule;
  actions: readonly WorkflowAction[];
  order: number;
  tone: Tone;
  source: string;
};
/** A stage of a compiled stage set. */
type WorkflowStage = {
  key: string;
  label: string;
  state: string;
  order: number;
  expectedMinutes: number | null;
  attributes: JsonObject;
};
/** A compiled stage set: stages ordered by their state's order, then their own. */
type WorkflowStageSet = {
  key: string;
  label: string;
  stages: readonly WorkflowStage[];
  /** The layer that added it; `user` for a set kept in the file. */
  source: string;
};
/** Where an external code leads, written out. */
type WorkflowExternalTarget = {
  state: string;
  stage: string | null;
};
/** A flow with every layer applied and checked; frozen. */
type Workflow = {
  key: string;
  subjectType: string;
  label: string;
  initial: string;
  /** States in board order (`order`, then the order they were added). */
  states: readonly WorkflowState[];
  /** Transitions in button order. */
  transitions: readonly WorkflowTransition[];
  fields: Readonly<Record<string, string>>;
  stageSets: readonly WorkflowStageSet[];
  externalCodes: Readonly<
    Record<string, Readonly<Record<string, WorkflowExternalTarget>>>
  >;
  /** The layers applied after the definition, in order. */
  layers: readonly string[];
};
/** What a flow's shape says about it: problems an editor warns about, not errors. */
type WorkflowAnalysis = {
  /** States a subject can reach from the initial state, in board order. */
  reachable: readonly string[];
  /** States no path from the initial state reaches. */
  unreachable: readonly string[];
  /** States that are not final and that no transition leaves. */
  deadEnds: readonly string[];
  /** Reachable states from which no final state can be reached. */
  trapped: readonly string[];
};
/** What a transition is checked against. */
type TransitionFacts = {
  /** The subject's current state. */
  state: string;
  /** The subject's current stage, or null. */
  stage: string | null;
  /** The subject's values, for guards, required fields and requirements. */
  values: Readonly<Record<string, JsonValue>>;
  /** The user asking; null for the system (an integration, a scheduler). */
  actorId: string | null;
  /** The record type and id of the subject. */
  subjectType: string;
  subjectId: string;
};
/** Why a transition cannot be taken now. */
type Blocker =
  | {
      kind: "permission";
      permission: string;
      message: string;
    }
  | {
      kind: "field";
      field: string;
      message: string;
    }
  | {
      kind: "requirement";
      requirement: string;
      message: string;
    }
  | {
      kind: "guard";
      expression: string;
      message: string;
    };
/** A transition as a user is offered it. */
type AvailableTransition = {
  key: string;
  label: string;
  to: string;
  toLabel: string;
  tone: Tone;
  reason: ReasonRule;
  /** Whether it can be taken now. */
  allowed: boolean;
  /** Why not, in the order to show them; empty when allowed. */
  blockers: readonly Blocker[];
};
/** What kind of step a ledger row records. */
type TransitionKind = "start" | "transition" | "stage";
/** One row of the transition ledger (`workflow_transition`): what happened to a subject. */
type TransitionRecord = {
  id: string;
  workflow: string;
  subjectType: string;
  subjectId: string;
  /**
   * Its place in the subject's history: one past the last row the writing file held. Two
   * computers that move the same subject before they sync write the same place; their rows
   * then follow each other by `createdAt`.
   */
  seq: number;
  kind: TransitionKind;
  /** The transition's key; null for a start and a stage move. */
  transition: string | null;
  /** The state before; null for a start. */
  fromState: string | null;
  toState: string;
  fromStage: string | null;
  toStage: string | null;
  /** The stage set the stages belong to; null without one. */
  stageSet: string | null;
  /** The user; null for the system. */
  actorId: string | null;
  /** `user`, `system`, or the external source that moved it (`cargo.yurtici`). */
  source: string;
  /** The external status code; null when none moved it. */
  externalCode: string | null;
  reason: string;
  /** When it happened: an external event's own instant, else the moment it was decided. */
  occurredAt: string;
  /** When it was written. */
  createdAt: string;
  /** The owner's or the action's facts kept with it. */
  details: JsonObject;
};

export type {
  ActionRef,
  AvailableTransition,
  Blocker,
  ExternalCodes,
  ExternalTarget,
  JsonObject,
  ReasonRule,
  Requirement,
  StageDefinition,
  StageSetDefinition,
  StateChange,
  StateDefinition,
  Tone,
  TransitionChange,
  TransitionDefinition,
  TransitionFacts,
  TransitionKind,
  TransitionRecord,
  Workflow,
  WorkflowAction,
  WorkflowAnalysis,
  WorkflowDefinition,
  WorkflowExtension,
  WorkflowExternalTarget,
  WorkflowGuard,
  WorkflowRequirement,
  WorkflowStage,
  WorkflowStageSet,
  WorkflowState,
  WorkflowTransition,
};
