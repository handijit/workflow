// The flow service over a program's node:sqlite file: the table declarations, the migration and
// the service. The list below IS the entry's public contract; this file holds no logic.
export {
  WORKFLOW_MODULE,
  migrateWorkflowSchema,
  WORKFLOW_SCHEMA_SQL,
  WORKFLOW_SCHEMA_STEPS,
  WORKFLOW_SCHEMA_VERSION,
  workflowSchemaVersion,
} from "./sqlite/schema";
export type { MigrateWorkflowOptions } from "./sqlite/schema";
export { WORKFLOW_TABLES } from "./sqlite/tables";
export { createWorkflowService } from "./sqlite/workflow-service";
export type {
  TransitionEvent,
  WorkflowServiceOptions,
} from "./sqlite/workflow-service";
