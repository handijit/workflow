import type { Row } from "@handijitcom/data";
import type {
  JsonObject,
  StatusMapRecord,
  StoredExtension,
  TransitionKind,
  TransitionRecord,
  WorkflowExtension,
  WorkflowStage,
} from "@handijitcom/workflow";

/** A json column's text as the value it holds; an object column that holds nothing is `{}`. */
const jsonOf = <T>(text: unknown): T => JSON.parse(text as string) as T;

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

/** A `workflow_transition` row as the ledger record the service answers. */
const toTransitionRecord = (row: Row): TransitionRecord => ({
  id: row.id as string,
  workflow: row.workflow_key as string,
  subjectType: row.subject_type as string,
  subjectId: row.subject_id as string,
  seq: row.seq as number,
  kind: row.kind as TransitionKind,
  transition: textOrNull(row.transition_key),
  fromState: textOrNull(row.from_state),
  toState: row.to_state as string,
  fromStage: textOrNull(row.from_stage),
  toStage: textOrNull(row.to_stage),
  stageSet: textOrNull(row.stage_set),
  actorId: textOrNull(row.actor_user_id),
  source: row.source as string,
  externalCode: textOrNull(row.external_code),
  reason: row.reason as string,
  occurredAt: row.occurred_at as string,
  createdAt: row.created_at as string,
  details: jsonOf<JsonObject>(row.details),
});

/** A `workflow_extension` row as the user's layer, its source `user`. */
const toStoredExtension = (row: Row): StoredExtension => ({
  id: row.id as string,
  version: row.version as number,
  workflow: row.workflow_key as string,
  extension: {
    ...jsonOf<Omit<WorkflowExtension, "source">>(row.extension),
    source: "user",
  },
  updatedAt: row.updated_at as string,
});

/** A `workflow_stage` row as a stage. */
const toStage = (row: Row): WorkflowStage => ({
  key: row.code as string,
  label: row.label as string,
  state: row.state as string,
  order: row.sort_order as number,
  expectedMinutes:
    typeof row.expected_min === "number" ? row.expected_min : null,
  attributes: jsonOf<JsonObject>(row.attributes),
});

/** A `workflow_status_map` row as the user's map. */
const toStatusMap = (row: Row): StatusMapRecord => ({
  id: row.id as string,
  version: row.version as number,
  workflow: row.workflow_key as string,
  source: row.source as string,
  code: row.external_code as string,
  state: row.state as string,
  stage: textOrNull(row.stage),
  note: row.note as string,
  updatedAt: row.updated_at as string,
});

export { toStage, toStatusMap, toStoredExtension, toTransitionRecord };
