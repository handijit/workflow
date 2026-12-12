import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "workflow_";

// The module's tables as `@handijitcom/data`'s table registry knows them (data contract §1, §14):
// the class of each, its columns with their types, and the specification's names. The store,
// the sync, the export archive and the contract gate read these declarations;
// `WORKFLOW_SCHEMA_V1_SQL` makes the same tables. The flows themselves are code (the owner's
// default, a sector package's layer); the file keeps only the user's layer, stage sets, status
// code maps and the transition ledger.

const extension = defineTable({
  name: "workflow_extension",
  prefix: PREFIX,
  class: "main",
  columns: {
    workflow_key: { type: "text", businessKey: true },
    extension: { type: "json" },
  },
  description:
    "The user's own layer over a flow (new states and transitions, tightened transitions, labels), one per flow among live rows.",
});

const stageSet = defineTable({
  name: "workflow_stage_set",
  prefix: PREFIX,
  class: "main",
  columns: {
    workflow_key: { type: "text" },
    code: { type: "text", businessKey: true },
    label: { type: "text" },
    revision: { type: "integer" },
  },
  search: ["code", "label"],
  description:
    "A stage set the user keeps, its code unique per flow among live rows; a record type names it by code. `revision` counts its saves, so its `version` locks its stages too.",
});

const stage = defineTable({
  name: "workflow_stage",
  prefix: PREFIX,
  class: "main",
  columns: {
    stage_set_id: {
      type: "id",
      references: "workflow_stage_set",
    },
    code: { type: "text" },
    label: { type: "text" },
    state: { type: "text" },
    sort_order: { type: "integer" },
    expected_min: {
      type: "integer",
      nullable: true,
    },
    attributes: { type: "json" },
  },
  description:
    "A stage of a user's stage set, mapped to one core state; its code unique in its set among live rows.",
});

const statusMap = defineTable({
  name: "workflow_status_map",
  prefix: PREFIX,
  class: "main",
  columns: {
    workflow_key: { type: "text" },
    source: { type: "text" },
    external_code: { type: "text" },
    external_key: {
      type: "text",
      businessKey: "external_code",
    },
    state: { type: "text" },
    stage: { type: "text", nullable: true },
    note: { type: "text" },
  },
  search: ["source", "external_code"],
  description:
    "The user's map of an external status code (a carrier's, a marketplace's) to a state; one per flow, source and folded code among live rows.",
});

const transition = defineTable({
  name: "workflow_transition",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    workflow_key: { type: "text" },
    subject_type: { type: "text" },
    subject_id: { type: "id" },
    seq: { type: "integer" },
    kind: { type: "text" },
    transition_key: { type: "text", nullable: true },
    from_state: { type: "text", nullable: true },
    to_state: { type: "text" },
    from_stage: { type: "text", nullable: true },
    to_stage: { type: "text", nullable: true },
    stage_set: { type: "text", nullable: true },
    actor_user_id: {
      type: "text",
      nullable: true,
    },
    source: { type: "text" },
    external_code: { type: "text", nullable: true },
    reason: { type: "text" },
    occurred_at: { type: "instant" },
    details: { type: "json" },
  },
  description:
    "What happened to a subject: its start, each transition and each stage move, who or what moved it and why; `seq` is the row's place in the subject's history (one past the last row the writing file held, so the order survives clocks that differ between computers). Business history, synced and archived, never changed.",
});

/** The module's tables, in sync order (a row's references travel before it). */
const WORKFLOW_TABLES = Object.freeze({
  extension,
  stageSet,
  stage,
  statusMap,
  transition,
  /** `workflow_schema`, the version `migrateWorkflowSchema` records (auxiliary). */
  schema: schemaTable(PREFIX),
});

export { WORKFLOW_TABLES };
