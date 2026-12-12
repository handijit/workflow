import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

/**
 * Why a flow operation was refused, in the refusal codes every package shares (ORTAK §10):
 *
 * - `INVALID`: an input or a layer to correct (`fields` names each path and what to do).
 * - `NOT_FOUND`: the flow, the subject, the transition, the stage or the stage set does not exist
 *   (any more).
 * - `CONFLICT`: the key is taken by another stage set or status code map.
 * - `WRONG_STATUS`: the subject's state does not take this step (not started, started already, a
 *   state the flow no longer has, a transition that does not leave it, no way to the asked state,
 *   the stage it is already in).
 * - `FORBIDDEN`: no acting user, or the user lacks the manage permission.
 * - `BLOCKED`: the transition's conditions are not met (`details.blockers`), or subjects, stage
 *   sets or status code maps still stand on what a save would remove.
 *
 * `details.reason` names the refusal (`WorkflowRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type WorkflowErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "FORBIDDEN"
  | "BLOCKED";

/** The refusal behind an error, in its `details.reason`; each has a sentence in `WORKFLOW_TEXTS.errors`. */
type WorkflowRefusal =
  | "invalidDefinition"
  | "invalidInput"
  | "notFound"
  | "notStarted"
  | "alreadyStarted"
  | "unknownState"
  | "unknownTransition"
  | "notFromState"
  | "noTransition"
  | "ambiguousTransition"
  | "blocked"
  | "reasonRequired"
  | "unknownStage"
  | "unknownStageSet"
  | "sameStage"
  | "stateInUse"
  | "stageInUse"
  | "keyTaken"
  | "forbidden";

/** The code of each refusal. */
const WORKFLOW_REFUSAL_CODES: Readonly<
  Record<WorkflowRefusal, WorkflowErrorCode>
> = Object.freeze({
  invalidDefinition: "INVALID",
  invalidInput: "INVALID",
  notFound: "NOT_FOUND",
  notStarted: "WRONG_STATUS",
  alreadyStarted: "WRONG_STATUS",
  unknownState: "WRONG_STATUS",
  unknownTransition: "NOT_FOUND",
  notFromState: "WRONG_STATUS",
  noTransition: "WRONG_STATUS",
  ambiguousTransition: "INVALID",
  blocked: "BLOCKED",
  reasonRequired: "INVALID",
  unknownStage: "NOT_FOUND",
  unknownStageSet: "NOT_FOUND",
  sameStage: "WRONG_STATUS",
  stateInUse: "BLOCKED",
  stageInUse: "BLOCKED",
  keyTaken: "CONFLICT",
  forbidden: "FORBIDDEN",
});

const CODES: ReadonlySet<string> = new Set(
  Object.values(WORKFLOW_REFUSAL_CODES)
);

/** Whether a value is one of the error codes. */
const isWorkflowErrorCode = (value: unknown): value is WorkflowErrorCode =>
  typeof value === "string" && CODES.has(value);

/**
 * A refusal the user can act on: `@handijitcom/data`'s `ServiceError`, so the service bridge
 * carries it across a process with its class, code, fields and details. `message` is the
 * Turkish text shown as it is; `code` is for the program's own decisions; `details.reason`
 * names the refusal; `fields` names what to correct (a definition's path, a required field);
 * `details.blockers` lists why a transition cannot be taken. A programmer's mistake (a
 * malformed call from code) throws `TypeError`.
 */
class WorkflowError extends ServiceError<WorkflowErrorCode> {
  constructor(
    message: string,
    code: WorkflowErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "WorkflowError";
  }
}

/** True for a `WorkflowError`, also one from another copy of this package or another process. */
const isWorkflowError = (value: unknown): value is WorkflowError =>
  isServiceError(value, "WorkflowError");

/** A `WorkflowError` rebuilt from a failure that crossed a process (data's service client). */
const reviveWorkflowError = (failure: ServiceFailure): WorkflowError =>
  new WorkflowError(failure.message, failure.code as WorkflowErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

/** The error of a refusal with the fields to correct: its sentence, its code, `details.reason`. */
const workflowError = (
  message: string,
  reason: WorkflowRefusal,
  fields: readonly FieldIssue[]
): WorkflowError =>
  new WorkflowError(message, WORKFLOW_REFUSAL_CODES[reason], {
    details: { reason },
    fields,
  });

export type { WorkflowErrorCode, WorkflowRefusal };
export {
  isWorkflowError,
  isWorkflowErrorCode,
  reviveWorkflowError,
  WORKFLOW_REFUSAL_CODES,
  WorkflowError,
  workflowError,
};
