import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  WORKFLOW_MODULE,
  WORKFLOW_SCHEMA_VERSION,
  WORKFLOW_TABLES,
} from "../../lib/sqlite";

describe("WORKFLOW_MODULE", () => {
  test("should declare the module an engine's migration chain takes, frozen", () => {
    expect(WORKFLOW_MODULE.name).toBe("workflow");
    expect(WORKFLOW_MODULE.layer).toBe("infrastructure");
    expect(WORKFLOW_MODULE.after).toEqual([]);
    expect(WORKFLOW_MODULE.tables).toEqual(Object.values(WORKFLOW_TABLES));
    expect(WORKFLOW_MODULE.steps).toHaveLength(WORKFLOW_SCHEMA_VERSION);
    expect(
      WORKFLOW_MODULE.tables.every((table) => table.prefix === "workflow_")
    ).toBe(true);
    for (const part of [
      WORKFLOW_MODULE,
      WORKFLOW_MODULE.tables,
      WORKFLOW_MODULE.after,
    ])
      expect(Object.isFrozen(part)).toBe(true);
  });

  test("should bring a new file to the package's version with its steps", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(
      migrateModule(db, {
        name: WORKFLOW_MODULE.name,
        steps: WORKFLOW_MODULE.steps,
      })
    ).toEqual({ from: 0, to: WORKFLOW_SCHEMA_VERSION });
    expect(moduleSchemaVersion(db, "workflow")).toBe(WORKFLOW_SCHEMA_VERSION);
    db.close();
  });
});
