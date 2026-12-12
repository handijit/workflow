import { DatabaseSync } from "node:sqlite";

import { defineTable, newId } from "@handijitcom/data";
import type { JsonValue } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  createDataContext,
  createStore,
  migrateDataTables,
} from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { compileWorkflow } from "../../lib/index";
import type { SubjectAdapter, WorkflowSubject } from "../../lib/index";
import { createWorkflowService, migrateWorkflowSchema } from "../../lib/sqlite";
import type { WorkflowServiceOptions } from "../../lib/sqlite";
import {
  createGuardTable,
  createMemorySubjects,
  createPermissionTable,
} from "../../lib/testing";
import { ORDER, REGISTRY, SHIP, SHIPMENT, WORK_ORDER } from "./fixtures";

const OWNER = defineTable({
  name: "demo_order",
  prefix: "demo_",
  class: "main",
  columns: {
    state: { type: "text", nullable: true },
    stage: { type: "text", nullable: true },
    workflow: { type: "text", nullable: true },
    stage_set: { type: "text", nullable: true },
    complaint: { type: "text" },
    total: { type: "integer" },
  },
});

/** A work order owner in SQLite: transactional, under data's optimistic lock. */
const sqliteOwner = (data: DataContext) => {
  data.db.exec(`CREATE TABLE demo_order (
    ${COMMON_COLUMNS_SQL}, state TEXT, stage TEXT, workflow TEXT, stage_set TEXT,
    complaint TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0)`);
  const store = createStore(data, OWNER);
  const adapter: SubjectAdapter = {
    read: (id) => {
      const row = store.get(id);
      if (row === undefined) return null;
      return {
        id,
        state: row.state as string | null,
        stage: row.stage as string | null,
        version: row.version as number,
        workflow: row.workflow as string | null,
        stageSet: row.stage_set as string | null,
        values: {
          complaint: row.complaint as string,
          total: row.total as number,
        },
      };
    },
    write: (change) => {
      store.update(change.id, change.version, {
        state: change.state,
        stage: change.stage,
      });
    },
  };
  const add = (values: Partial<Record<string, JsonValue>> = {}): string =>
    store.insert({ complaint: "", total: 0, stage_set: "body", ...values })
      .id as string;
  return { adapter, add, store };
};

type HarnessOptions = Partial<WorkflowServiceOptions> & {
  clock?: () => number;
};

/** A file with the flow tables, a SQLite work order owner, memory shipments and the service. */
const makeHarness = (options: HarnessOptions = {}) => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migrateWorkflowSchema(db);
  let tick = Date.UTC(2026, 11, 12);
  const data = createDataContext(db, {
    now: options.clock ?? (() => (tick += 1000)),
  });
  const owner = sqliteOwner(data);
  const shipments = createMemorySubjects();
  const permissions = createPermissionTable({
    admin: ["*"],
    clerk: [],
  });
  const guards = createGuardTable({
    "total > 0": (scope) => (scope.values.total as number) > 0,
  });
  const arrived = { value: true as boolean | string };
  const actions: string[] = [];
  const service = createWorkflowService(data, {
    workflows: [compileWorkflow(WORK_ORDER), compileWorkflow(SHIPMENT)],
    subjects: { [ORDER]: owner.adapter, [SHIP]: shipments },
    permissions,
    permissionRegistry: REGISTRY,
    guards,
    requirements: { "parts.arrived": () => arrived.value },
    actions: {
      "stock.issue": ({ record, params }) => {
        actions.push(`${record.subjectId}:${JSON.stringify(params)}`);
      },
    },
    ...options,
  });
  /** A work order, started (in `open`). */
  const order = (values: Partial<Record<string, JsonValue>> = {}): string => {
    const id = owner.add(values);
    service.start("admin", { subjectType: ORDER, subjectId: id });
    return id;
  };
  const shipment = (subject: Partial<WorkflowSubject> = {}): string => {
    const id = subject.id ?? newId();
    shipments.put({ id, state: null, version: 1, values: {}, ...subject });
    return id;
  };
  return {
    actions,
    arrived,
    data,
    db,
    guards,
    order,
    owner,
    permissions,
    service,
    shipment,
    shipments,
  };
};

/** The error a call throws. */
const caught = (work: () => unknown): Record<string, unknown> => {
  try {
    work();
  } catch (error) {
    return error as Record<string, unknown>;
  }
  throw new Error("expected a throw");
};

export { caught, makeHarness, ORDER, SHIP };
