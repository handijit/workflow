import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { WORKFLOW_TABLES } from "./tables";

/** The module's short name (ORTAK §2): its tables are `workflow_…`, its version `workflow_schema`. */
const NAME = "workflow";

/**
 * The flow tables (data contract §1, §2; `WORKFLOW_TABLES` declares them), in one step: the
 * first release, with no file made before it.
 *
 * - `workflow_extension` (main): the user's layer over a flow, as JSON; one per flow.
 * - `workflow_stage_set`, `workflow_stage` (main): the user's stage sets and their stages, each
 *   stage mapped to a core state. A set's `revision` moves on with every save, so the set's
 *   `version` is the lock of its stages as well.
 * - `workflow_status_map` (main): the user's maps of external status codes to states.
 * - `workflow_transition` (ledger): every start, transition and stage move of every subject,
 *   only added, through the record store. `seq` orders a subject's rows: one past the last row
 *   the writing file held, so the order does not hang on clocks that differ between computers.
 */
const WORKFLOW_SCHEMA_SQL = `
CREATE TABLE workflow_extension (
  ${COMMON_COLUMNS_SQL},
  workflow_key TEXT NOT NULL,
  extension TEXT NOT NULL DEFAULT '{}'
);
${liveUniqueIndexSql("workflow_extension_key_idx", "workflow_extension", ["workflow_key"])};

CREATE TABLE workflow_stage_set (
  ${COMMON_COLUMNS_SQL},
  workflow_key TEXT NOT NULL,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  ${SEARCH_COLUMN_SQL}
);
${liveUniqueIndexSql("workflow_stage_set_code_idx", "workflow_stage_set", ["workflow_key", "code"])};

CREATE TABLE workflow_stage (
  ${COMMON_COLUMNS_SQL},
  stage_set_id TEXT NOT NULL REFERENCES workflow_stage_set (id),
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  state TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  expected_min INTEGER CHECK (expected_min IS NULL OR expected_min >= 0),
  attributes TEXT NOT NULL DEFAULT '{}'
);
${liveUniqueIndexSql("workflow_stage_code_idx", "workflow_stage", ["stage_set_id", "code"])};

CREATE TABLE workflow_status_map (
  ${COMMON_COLUMNS_SQL},
  workflow_key TEXT NOT NULL,
  source TEXT NOT NULL,
  external_code TEXT NOT NULL,
  external_key TEXT NOT NULL,
  state TEXT NOT NULL,
  stage TEXT,
  note TEXT NOT NULL DEFAULT '',
  ${SEARCH_COLUMN_SQL}
);
${liveUniqueIndexSql("workflow_status_map_code_idx", "workflow_status_map", ["workflow_key", "source", "external_key"])};

CREATE TABLE workflow_transition (
  ${COMMON_COLUMNS_SQL},
  workflow_key TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL CHECK (length(subject_id) = 36),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  kind TEXT NOT NULL CHECK (kind IN ('start', 'transition', 'stage')),
  transition_key TEXT,
  from_state TEXT,
  to_state TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT,
  stage_set TEXT,
  actor_user_id TEXT,
  source TEXT NOT NULL,
  external_code TEXT,
  reason TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  CHECK ((kind = 'transition') = (transition_key IS NOT NULL)),
  CHECK ((kind = 'start') = (from_state IS NULL))
);
CREATE INDEX workflow_transition_subject_idx
  ON workflow_transition (subject_type, subject_id, seq);
CREATE INDEX workflow_transition_state_idx
  ON workflow_transition (workflow_key, to_state, created_at);
CREATE INDEX workflow_transition_actor_idx
  ON workflow_transition (actor_user_id, created_at);
CREATE INDEX workflow_transition_created_idx ON workflow_transition (created_at);
`;

/** The module's migration steps for `@handijitcom/data`'s `migrateModule`: one, the first release. */
const WORKFLOW_SCHEMA_STEPS: readonly ModuleStep[] = [WORKFLOW_SCHEMA_SQL];

/** The version this package's service expects. */
const WORKFLOW_SCHEMA_VERSION = WORKFLOW_SCHEMA_STEPS.length;

/** Options of `migrateWorkflowSchema`. */
type MigrateWorkflowOptions = {
  /** The host's transaction helper; default: savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the flow tables to `WORKFLOW_SCHEMA_VERSION` inside one transaction and records it in
 * `workflow_schema`, through `@handijitcom/data`'s module migration (data contract §10.1).
 * Idempotent. Call it from a step of the host's own migration chain, after
 * `migrateDataTables`. A database newer than this package throws data's `SchemaTooNewError`
 * instead of being changed.
 */
const migrateWorkflowSchema = (
  db: SqlConnection,
  { transaction }: MigrateWorkflowOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: NAME,
    steps: WORKFLOW_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/** The version of the flow tables in `db` (0 before the first migration). Reads only. */
const workflowSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, NAME);

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty).
 */
const WORKFLOW_MODULE = Object.freeze({
  name: "workflow",
  layer: "infrastructure",
  tables: Object.freeze(Object.values(WORKFLOW_TABLES)),
  steps: WORKFLOW_SCHEMA_STEPS,
  after: Object.freeze([]),
} as const);

export type { MigrateWorkflowOptions };
export {
  WORKFLOW_MODULE,
  migrateWorkflowSchema,
  WORKFLOW_SCHEMA_SQL,
  WORKFLOW_SCHEMA_STEPS,
  WORKFLOW_SCHEMA_VERSION,
  workflowSchemaVersion,
};
