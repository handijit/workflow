import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

const EXPECTED = {
  index: [
    "WORKFLOW_ERROR_REVIVERS",
    "WORKFLOW_MANAGE_PERMISSION",
    "WORKFLOW_METHODS",
    "WORKFLOW_PERMISSIONS",
    "WORKFLOW_REFUSAL_CODES",
    "WORKFLOW_TEXTS",
    "WORKFLOW_WRITE_METHODS",
    "WorkflowError",
    "analyzeWorkflow",
    "availableTransitions",
    "blockersOf",
    "checkWorkflow",
    "compileWorkflow",
    "createFormulaGuards",
    "createWorkflowClient",
    "createWorkflowDispatcher",
    "defaultStage",
    "extendWorkflow",
    "findStage",
    "forActor",
    "isBlank",
    "isItemKey",
    "isJsonObject",
    "isSourceKey",
    "isStageSetKey",
    "isTypeKey",
    "isWorkflowError",
    "isWorkflowErrorCode",
    "isWorkflowMethod",
    "mapExternalCode",
    "reviveWorkflowError",
    "stageBlockersOf",
    "stagesIn",
    "transitionsFrom",
    "withWorkflowTexts",
    "workflowPermissionKeys",
  ],
  sqlite: [
    "WORKFLOW_MODULE",
    "WORKFLOW_SCHEMA_SQL",
    "WORKFLOW_SCHEMA_STEPS",
    "WORKFLOW_SCHEMA_VERSION",
    "WORKFLOW_TABLES",
    "createWorkflowService",
    "migrateWorkflowSchema",
    "workflowSchemaVersion",
  ],
  testing: [
    "createGuardTable",
    "createMemorySubjects",
    "createPermissionTable",
  ],
};

describe("public entry points", () => {
  test("should expose exactly the documented surface of each entry", () => {
    expect(Object.keys(pure).sort()).toEqual([...EXPECTED.index].sort());
    expect(Object.keys(sqlite).sort()).toEqual([...EXPECTED.sqlite].sort());
    expect(Object.keys(testing).sort()).toEqual([...EXPECTED.testing].sort());
  });

  test("should declare the package's permission and the flows' keys", () => {
    expect(pure.WORKFLOW_PERMISSIONS.keys).toEqual([
      pure.WORKFLOW_MANAGE_PERMISSION,
    ]);
    expect(pure.isItemKey("open")).toBe(true);
    expect(pure.isTypeKey("workorder.work_order")).toBe(true);
    expect(pure.isSourceKey("paket.lastik")).toBe(true);
    expect(pure.isStageSetKey("body-2")).toBe(true);
    expect(pure.isItemKey("Open")).toBe(false);
  });

  test("should make the tables the registry declares, with the workflow_ prefix, in one step", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    sqlite.migrateWorkflowSchema(db);
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'workflow_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    expect(tables).toEqual([
      "workflow_extension",
      "workflow_schema",
      "workflow_stage",
      "workflow_stage_set",
      "workflow_status_map",
      "workflow_transition",
    ]);
    expect(sqlite.WORKFLOW_SCHEMA_STEPS).toEqual([sqlite.WORKFLOW_SCHEMA_SQL]);
    expect(sqlite.WORKFLOW_SCHEMA_VERSION).toBe(1);
    const declared = Object.values(sqlite.WORKFLOW_TABLES)
      .map((table) => table.name)
      .sort();
    expect(declared).toEqual(tables);
    for (const table of Object.values(sqlite.WORKFLOW_TABLES).filter(
      (each) => each.name !== "workflow_schema"
    )) {
      const columns = (
        db.prepare(`PRAGMA table_info(${table.name})`).all() as {
          name: string;
        }[]
      ).map((row) => row.name);
      for (const column of Object.keys(table.columns))
        expect(columns).toContain(column);
    }
    expect(sqlite.WORKFLOW_TABLES.transition.class).toBe("ledger");
  });
});
