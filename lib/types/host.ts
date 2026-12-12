import type { JsonValue } from "@handijitcom/data";
import type { JsonObject, TransitionRecord } from "./workflow";

/** What a guard expression is evaluated over. */
type GuardScope = {
  /** The subject's record type (`workorder.work_order`): whose variables the guard reads. */
  subjectType: string;
  /** The subject's values by field name (the formula's variables). */
  values: Readonly<Record<string, JsonValue>>;
  /** The subject's current state and stage. */
  state: string;
  stage: string | null;
  /** The transition being checked and its flow. */
  transition: string;
  workflow: string;
  /** The user asking; null for the system. */
  actorId: string | null;
};
/** What a guard expression is checked against when a layer adds it. */
type GuardContext = {
  /** The flow's record type (`workorder.work_order`): whose variables the guard may read. */
  subjectType: string;
  /** The flow's key. */
  workflow: string;
  /** The field names the flow's layers name so far (`fields`), for the evaluator's own use. */
  fields: readonly string[];
};
/**
 * The host's expression evaluator: `@handijitcom/formula` through `createFormulaGuards`, so the package holds no expression language of its own and never calls `eval`.
 * Synchronous: a guard is checked inside the transition's transaction.
 */
type GuardEvaluator = {
  /**
   * Whether `expression` holds over `scope`: `true`, `false` (the guard's message, or the
   * generic one, is shown), or the sentence to show when the values make it fail (a division by
   * zero). Any other answer is a TypeError.
   */
  evaluate: (expression: string, scope: GuardScope) => boolean | string;
  /**
   * The problems of an expression (Turkish sentences), empty when it is sound: formula's static
   * check. Given, it reads every guard a layer adds and every guard of the code's flows when the
   * service is made; left out, a guard is only checked when it is evaluated.
   */
  check?: (expression: string, context: GuardContext) => readonly string[];
};
/**
 * The host's permission check: `@handijitcom/access`'s answer for a local user and a permission
 * key (README, "Permissions through @handijitcom/access"). Synchronous: it is asked inside the
 * transition's transaction.
 */
type PermissionCheck = {
  has: (userId: string, permission: string) => boolean;
};
/** What a requirement check is told. */
type RequirementContext = {
  /** The requirement's parameters as the flow wrote them. */
  params: JsonObject;
  subjectType: string;
  subjectId: string;
  values: Readonly<Record<string, JsonValue>>;
  state: string;
  stage: string | null;
  transition: string;
  workflow: string;
  actorId: string | null;
};
/**
 * A requirement of the host (a document attached through `@handijitcom/domain-attachment`, an
 * approval given through `@handijitcom/domain-customer-approval`): `true` when it is met, `false` when it is not
 * (the flow's or the generic sentence is shown), or the sentence to show.
 */
type RequirementCheck = (context: RequirementContext) => boolean | string;
/** What an action is told, after the ledger row and the owner's record are written. */
type ActionContext = {
  /** The action's parameters as the flow wrote them. */
  params: JsonObject;
  /** The ledger row just written. */
  record: TransitionRecord;
  /** The subject as it was read before the transition. */
  subject: WorkflowSubject;
};
/**
 * An action of the host run after a transition in the same transaction (a stock movement, a
 * message queued, an approval opened); a throw undoes the transition with it.
 */
type TransitionAction = (context: ActionContext) => void;
/** A record as its owner shows it to the flow. */
type WorkflowSubject = {
  id: string;
  /** Its current state; null before the flow started. */
  state: string | null;
  /** Its current stage; null without one. */
  stage?: string | null;
  /** The owner's optimistic lock (`version`); the owner's write is conditional on it. */
  version: number;
  /** Its fields, for guards, required fields and requirements. */
  values: Readonly<Record<string, JsonValue>>;
  /** The flow that governs it, when the record type has more than one. */
  workflow?: string | null;
  /** The stage set it follows (its type's), or null. */
  stageSet?: string | null;
};
/** What the owner is asked to write, inside the transition's transaction. */
type SubjectStateChange = {
  id: string;
  /** The version the flow read; the owner's write is conditional on it (data contract §2.4). */
  version: number;
  state: string;
  stage: string | null;
  /** The ledger row written for it. */
  record: TransitionRecord;
};
/**
 * The owner package's face for one record type (`domain-work-order` for `workorder.work_order`): the
 * flow reads the record and asks the owner to write the new state through the owner's own store
 * (data contract §3.2: no package writes another's table). Both run inside the flow's
 * transaction; a throw undoes the transition.
 */
type SubjectAdapter = {
  /** The record, or null when there is none (or it is deleted). */
  read: (id: string) => WorkflowSubject | null;
  /** Writes the new state and stage under the optimistic lock. */
  write: (change: SubjectStateChange) => void;
};

export type {
  ActionContext,
  GuardContext,
  GuardEvaluator,
  GuardScope,
  PermissionCheck,
  RequirementCheck,
  RequirementContext,
  SubjectAdapter,
  SubjectStateChange,
  TransitionAction,
  WorkflowSubject,
};
