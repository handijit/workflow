import { DatabaseSync } from "node:sqlite";

import { newId } from "@handijitcom/data";
import {
  migrateDataTables,
  savepointTransaction,
} from "@handijitcom/data/sqlite";
import { describe, expect, test, vi } from "vitest";

import {
  availableTransitions,
  blockersOf,
  checkWorkflow,
  compileWorkflow,
  createWorkflowClient,
  createWorkflowDispatcher,
  forActor,
  isBlank,
  isJsonObject,
  isWorkflowError,
  isWorkflowErrorCode,
  isWorkflowMethod,
  reviveWorkflowError,
  stageBlockersOf,
  WORKFLOW_METHODS,
  WORKFLOW_TEXTS,
  WORKFLOW_WRITE_METHODS,
  WorkflowError,
  withWorkflowTexts,
} from "../../lib/index";
import type { TransitionFacts, WorkflowDefinition } from "../../lib/index";
import {
  createWorkflowService,
  migrateWorkflowSchema,
  WORKFLOW_SCHEMA_VERSION,
  workflowSchemaVersion,
} from "../../lib/sqlite";
import {
  createGuardTable,
  createMemorySubjects,
  createPermissionTable,
} from "../../lib/testing";
import { REGISTRY, SHIPMENT, WORK_ORDER } from "../support/fixtures";
import { caught, makeHarness, ORDER, SHIP } from "../support/harness";

const ref = (subjectId: string) => ({ subjectType: ORDER, subjectId });
const FLOW = "workorder.workshop";

describe("the service bridge", () => {
  test("should list the page's methods, reads first", () => {
    expect(WORKFLOW_METHODS).toHaveLength(18);
    expect(WORKFLOW_WRITE_METHODS[0]).toBe("transition");
    expect(WORKFLOW_WRITE_METHODS).toHaveLength(8);
    expect(isWorkflowMethod("status")).toBe(true);
    expect(isWorkflowMethod("start")).toBe(false);
    expect(isWorkflowMethod(1)).toBe(false);
  });

  test("should carry calls and refusals across the bridge for the context's user", async () => {
    const h = makeHarness();
    const id = h.order();
    let readOnly = false;
    const dispatch = createWorkflowDispatcher(h.service, {
      readOnly: () => readOnly,
    });
    const client = createWorkflowClient(async (method, args) =>
      structuredClone(await dispatch(method, structuredClone(args), "clerk"))
    );
    expect((await client.status(ref(id))).state).toBe("open");
    expect(
      (await client.transition({ ...ref(id), transition: "plan" })).record
        .actorId
    ).toBe("clerk");
    const error = await client
      .transition({ ...ref(id), transition: "close" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkflowError);
    expect(error).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "notFromState" },
    });
    readOnly = true;
    await expect(
      client.transition({ ...ref(id), transition: "cancel" })
    ).rejects.toMatchObject({
      code: "READ_ONLY",
    });
    const plain = createWorkflowDispatcher(h.service);
    expect(await plain("listWorkflows", [], "clerk")).toMatchObject({
      ok: true,
    });
    const bound = forActor(h.service, "admin");
    expect((await bound.history(ref(id))).length).toBe(2);
  });
});

describe("errors, texts and keys", () => {
  test("should know its codes and revive an error", () => {
    expect(
      [
        "INVALID",
        "NOT_FOUND",
        "CONFLICT",
        "WRONG_STATUS",
        "FORBIDDEN",
        "BLOCKED",
      ].every(isWorkflowErrorCode)
    ).toBe(true);
    expect(isWorkflowErrorCode("INVALID_INPUT")).toBe(false);
    const revived = reviveWorkflowError({
      name: "WorkflowError",
      code: "BLOCKED",
      message: "m",
      fields: [{ field: "a", message: "b" }],
      details: { reason: "blocked" },
    });
    expect(isWorkflowError(revived)).toBe(true);
    expect(revived).toMatchObject({
      code: "BLOCKED",
      fields: [{ field: "a" }],
      details: { reason: "blocked" },
    });
  });

  test("should lay a program's words over every group", () => {
    const texts = withWorkflowTexts({
      errors: { blocked: "B" },
      kind: { stage: "Adım" },
      source: { user: "K" },
      permissions: { group: "G" },
      blockers: { guard: "Koşul" },
    });
    expect([
      texts.errors.blocked,
      texts.errors.forbidden,
      texts.kind.stage,
      texts.source.user,
      texts.permissions.group,
      texts.blockers.guard,
    ]).toEqual([
      "B",
      WORKFLOW_TEXTS.errors.forbidden,
      "Adım",
      "K",
      "G",
      "Koşul",
    ]);
    expect(withWorkflowTexts()).toEqual(WORKFLOW_TEXTS);
    expect(WORKFLOW_TEXTS.errors.blockedMany(2)).toContain("2 şart");
  });

  test("should tell JSON objects and blank values", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const shared = { x: 1 };
    expect(
      isJsonObject({ a: [1, "b", null, true, { c: [] }], d: shared, e: shared })
    ).toBe(true);
    for (const value of [
      cycle,
      { a: [Number.NaN] },
      { f: () => 1 },
      { u: undefined },
      new Map(),
      [1],
      null,
    ])
      expect(isJsonObject(value)).toBe(false);
    expect([undefined, null, " ", []].every((value) => isBlank(value))).toBe(
      true
    );
    expect(
      [0, false, "x", [0], {}].some((value) => isBlank(value as never))
    ).toBe(false);
  });
});

describe("evaluating a transition without the service", () => {
  const flow = compileWorkflow(WORK_ORDER);
  const facts: TransitionFacts = {
    state: "in_progress",
    stage: null,
    values: { total: 0 },
    actorId: "clerk",
    subjectType: ORDER,
    subjectId: "1",
  };
  const transition = (key: string) =>
    flow.transitions.find((each) => each.key === key) as never;

  test("should throw for a port the flow needs and the program left out", () => {
    expect(() => blockersOf(flow, transition("complete"), facts)).toThrow(
      /needs a guard evaluator/
    );
    expect(() => blockersOf(flow, transition("reopen"), facts)).toThrow(
      /needs a permissions check/
    );
    expect(() => blockersOf(flow, transition("resume"), facts)).toThrow(
      /no requirement check is registered for "parts.arrived"/
    );
    expect(() => stageBlockersOf(flow, facts)).toThrow(
      /state "in_progress" names permissions/
    );
    expect(
      blockersOf(flow, transition("reopen"), { ...facts, actorId: null })
    ).toEqual([]);
    expect(stageBlockersOf(flow, { ...facts, state: "nope" })).toEqual([]);
    expect(() =>
      blockersOf(flow, transition("complete"), facts, {
        guards: { evaluate: () => 1 as never },
      })
    ).toThrow(/answered number/);
  });

  test("should take a guard's own sentence and fall back on a field's key", () => {
    const guards = createGuardTable({ "total > 0": () => "Tutar yok." });
    expect(blockersOf(flow, transition("complete"), facts, { guards })).toEqual(
      [{ kind: "guard", expression: "total > 0", message: "Tutar yok." }]
    );
    const blank = createGuardTable({ "total > 0": () => " " });
    expect(
      blockersOf(flow, transition("complete"), facts, { guards: blank })[0]
        ?.message
    ).toBe("Tutar sıfır olamaz.");
    const bare = compileWorkflow({
      ...WORK_ORDER,
      fields: {},
      transitions: [
        {
          key: "go",
          label: "Git",
          from: ["open"],
          to: "planned",
          requiredFields: ["plate"],
          guard: "x",
          requires: [{ key: "r", message: "Belge yok." }],
        },
      ],
    });
    const blockers = blockersOf(
      bare,
      bare.transitions[0] as never,
      { ...facts, state: "open" },
      {
        guards: createGuardTable({ x: () => false }),
        requirements: { r: () => false },
      }
    );
    expect(blockers.map((each) => each.message)).toEqual([
      WORKFLOW_TEXTS.blockers.field("plate"),
      "Belge yok.",
      WORKFLOW_TEXTS.blockers.guard,
    ]);
    expect(
      availableTransitions(
        bare,
        { ...facts, state: "open" },
        {
          guards: createGuardTable({ x: () => true }),
          requirements: { r: () => " " },
        }
      )[0]
    ).toMatchObject({ allowed: false, toLabel: "Planlandı" });
  });
});

describe("the input reader", () => {
  test("should name every malformed field", () => {
    const h = makeHarness();
    const id = h.order();
    expect(
      caught(() =>
        h.service.transition("clerk", {
          ...ref(id),
          transition: "plan",
          version: 0,
          reason: "x".repeat(1001),
          stage: "Bad",
        })
      ).fields
    ).toEqual([
      { field: "version", message: WORKFLOW_TEXTS.issues.order },
      { field: "reason", message: WORKFLOW_TEXTS.issues.tooLong(1000) },
      { field: "stage", message: WORKFLOW_TEXTS.issues.key },
    ]);
    expect(
      caught(() => h.service.removeStatusMap("admin", { id: "x" } as never))
        .fields
    ).toEqual([
      { field: "id", message: WORKFLOW_TEXTS.issues.required },
      { field: "version", message: WORKFLOW_TEXTS.issues.required },
    ]);
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          id: "x",
          workflow: "Bad",
          source: "Bad",
          code: 5,
          state: "s",
        } as never)
      ).fields
    ).toEqual([
      { field: "workflow", message: WORKFLOW_TEXTS.issues.workflowKey },
      { field: "id", message: WORKFLOW_TEXTS.issues.required },
      { field: "source", message: WORKFLOW_TEXTS.issues.source },
      { field: "code", message: WORKFLOW_TEXTS.issues.tooLong(64) },
    ]);
    expect(
      caught(() =>
        h.service.applyExternal({
          ...ref(id),
          source: "lab.x",
          code: null,
          at: "now",
        } as never)
      ).fields
    ).toEqual([
      { field: "code", message: WORKFLOW_TEXTS.issues.externalCode },
      { field: "at", message: WORKFLOW_TEXTS.issues.required },
    ]);
    expect(
      h.service.start("admin", {
        ...ref(h.owner.add()),
        state: null,
        reason: null,
      } as never).state
    ).toBe("open");
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(id), transition: "Bad" })
      ).fields
    ).toEqual([{ field: "transition", message: WORKFLOW_TEXTS.issues.key }]);
    expect(
      caught(() =>
        h.service.removeStatusMap("admin", { id: newId(), version: 1.5 })
      ).fields
    ).toEqual([{ field: "version", message: WORKFLOW_TEXTS.issues.order }]);
    h.service.saveExtension("admin", {
      workflow: FLOW,
      extension: { fields: { plate: "Plaka" } },
    });
    expect(
      h.service.saveExtension("admin", {
        workflow: FLOW,
        version: 1,
        extension: {},
      }).version
    ).toBe(2);
  });
});

describe("the schema", () => {
  test("should migrate once, in the host's transaction when given", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(workflowSchemaVersion(db)).toBe(0);
    expect(
      migrateWorkflowSchema(db, { transaction: savepointTransaction(db) })
    ).toEqual({ from: 0, to: WORKFLOW_SCHEMA_VERSION });
    expect(migrateWorkflowSchema(db)).toEqual({ from: 1, to: 1 });
    expect(workflowSchemaVersion(db)).toBe(1);
  });
});

describe("the testing helpers", () => {
  test("should keep subjects in memory under a version", () => {
    const id = newId();
    const subjects = createMemorySubjects([
      { id, state: "a", version: 1, values: {} },
    ]);
    subjects.edit(id, { n: 1 });
    expect(subjects.read(id)).toMatchObject({ version: 2, values: { n: 1 } });
    expect(() =>
      subjects.write({
        id,
        version: 1,
        state: "b",
        stage: null,
        record: {} as never,
      })
    ).toThrow(/is at version 2, not 1/);
    expect(() => subjects.edit("none", {})).toThrow(/no subject "none"/);
    subjects.drop(id);
    expect(subjects.read(id)).toBeNull();
    expect(createMemorySubjects().writes).toEqual([]);
  });

  test("should grant and revoke, and refuse an unknown guard", () => {
    const permissions = createPermissionTable();
    expect(permissions.has("u", "a.b")).toBe(false);
    permissions.grant("u", "a.b", "c.d");
    permissions.revoke("u", "c.d");
    permissions.revoke("v", "a.b");
    expect([
      permissions.has("u", "a.b"),
      permissions.has("u", "c.d"),
      permissions.has("v", "a.b"),
    ]).toEqual([true, false, false]);
    const guards = createGuardTable({}, { unknownMessage: "?" });
    expect(
      guards.check?.("x", { subjectType: ORDER, workflow: FLOW, fields: [] })
    ).toEqual(["?"]);
    expect(() => guards.evaluate("x", {} as never)).toThrow(/no guard for "x"/);
    expect(guards.asked).toEqual(["x"]);
  });
});

describe("the service's remaining paths", () => {
  test("should name how many conditions block, and show a stored layer", () => {
    const h = makeHarness();
    const id = h.order();
    const TWO = {
      transitionChanges: { start: { requires: [{ key: "parts.arrived" }] } },
    };
    h.service.saveExtension("admin", { workflow: FLOW, extension: TWO });
    expect(
      h.service.getExtension("admin", { workflow: FLOW })?.extension
    ).toEqual({ ...TWO, source: "user" });
    h.arrived.value = false;
    const error = caught(() =>
      h.service.transition("clerk", { ...ref(id), transition: "start" })
    );
    expect(error).toMatchObject({
      code: "BLOCKED",
      message: WORKFLOW_TEXTS.errors.blockedMany(2),
      fields: [{ field: "complaint" }],
    });
  });

  test("should keep states that user sets and maps use, and sets that maps use", () => {
    const h = makeHarness();
    h.service.saveExtension("admin", {
      workflow: FLOW,
      extension: {
        states: [
          { key: "wash", label: "Yıkama" },
          { key: "dry", label: "Kurutma" },
        ],
      },
    });
    h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "w",
      label: "W",
      stages: [
        { key: "rinse", label: "Durula", state: "wash" },
        { key: "queue", label: "Sıra", state: "open" },
      ],
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "A",
      state: "open",
    });
    h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "v",
      label: "V",
      stages: [{ key: "rinse", label: "Durula", state: "wash" }],
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "K",
      state: "dry",
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "R",
      state: "wash",
      stage: "rinse",
    });
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          version: 1,
          extension: {},
        })
      )
    ).toMatchObject({
      details: { reason: "stateInUse", states: ["dry", "wash"] },
    });
    const sets = h.service.listStageSets("admin", { workflow: FLOW });
    const w = sets.find((set) => set.key === "w");
    // Another user set still has the map's stage, so `w` may go.
    h.order({ stage_set: "v" });
    const other = h.order({ stage_set: "w" });
    h.service.transition("admin", { ...ref(other), transition: "plan" });
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          id: w?.id as string,
          version: 1,
          key: "w2",
          label: "W",
          stages: [{ key: "rinse", label: "Durula", state: "wash" }],
        })
      )
    ).toMatchObject({
      details: { reason: "stageInUse", stages: [], count: 1 },
    });
    h.service.transition("admin", { ...ref(other), transition: "cancel" });
    h.service.removeStageSet("admin", { id: w?.id as string, version: 1 });
  });

  test("should sort a stage whose state left the code's flow last", () => {
    const h = makeHarness();
    h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "q",
      label: "Q",
      stages: [
        { key: "late", label: "Geç", state: "awaiting_parts" },
        { key: "early", label: "Erken", state: "open" },
      ],
    });
    const trimmed: WorkflowDefinition = {
      ...WORK_ORDER,
      states: WORK_ORDER.states.filter(
        (state) => state.key !== "awaiting_parts"
      ),
      transitions: WORK_ORDER.transitions.filter(
        (each) => !["await_parts", "resume"].includes(each.key)
      ),
      stageSets: [],
    };
    const later = createWorkflowService(h.data, {
      workflows: [compileWorkflow(trimmed), compileWorkflow(SHIPMENT)],
      subjects: { [ORDER]: h.owner.adapter, [SHIP]: h.shipments },
      permissions: h.permissions,
      permissionRegistry: REGISTRY,
      guards: h.guards,
      actions: { "stock.issue": vi.fn() },
    });
    expect(
      later
        .listStageSets("admin", { workflow: FLOW })[0]
        ?.stages.map((stage) => stage.key)
    ).toEqual(["early", "late"]);
  });

  test("should move a subject without a stage of its own along its set", () => {
    const h = makeHarness();
    const id = h.shipment();
    const subjects = createMemorySubjects([
      { id, state: "in_progress", version: 1, values: {}, stageSet: "body" },
    ]);
    const service = createWorkflowService(h.data, {
      workflows: [compileWorkflow(WORK_ORDER), compileWorkflow(SHIPMENT)],
      subjects: { [ORDER]: subjects, [SHIP]: h.shipments },
      permissions: h.permissions,
      permissionRegistry: REGISTRY,
      guards: h.guards,
      requirements: { "parts.arrived": () => true },
      actions: { "stock.issue": vi.fn() },
    });
    expect(
      service.moveStage("admin", { ...ref(id), stage: "paint" }).record
        .fromStage
    ).toBeNull();
  });
});

describe("checkWorkflow's remaining shapes", () => {
  test("should report lists and objects of a layer that are not", () => {
    const MINI = {
      key: "a.b",
      subjectType: "a.b",
      label: "A",
      initial: "a",
      states: [{ key: "a", label: "A" }],
      transitions: [],
    };
    expect(
      checkWorkflow(MINI, [
        {
          source: "u",
          states: 1,
          transitions: 1,
          stateChanges: 1,
          transitionChanges: [],
        },
      ]).map((each) => each.field)
    ).toEqual([
      "extensions[0].states",
      "extensions[0].stateChanges",
      "extensions[0].transitions",
      "extensions[0].transitionChanges",
    ]);
    expect(
      checkWorkflow(
        {
          ...MINI,
          transitions: [
            {
              key: "Bad",
              label: "X",
              from: ["a"],
              to: "a",
              requires: "x",
              actions: "y",
            },
          ],
          externalCodes: { "c.d": { X: { state: "nope" } } },
        },
        [],
        {
          permissions: ["a.b"],
        }
      ).map((each) => each.field)
    ).toEqual([
      "transitions[0].key",
      "transitions[0].from[0]",
      "transitions[0].requires",
      "transitions[0].actions",
      "externalCodes.c.d.X.state",
    ]);
    expect(
      checkWorkflow(
        {
          ...MINI,
          states: [...MINI.states, { key: "b", label: "B" }],
          transitions: [
            {
              key: "go",
              label: "Git",
              from: ["a"],
              to: "b",
              permissions: ["a.b"],
              requires: [{ key: "r", message: "Olmaz" }],
            },
          ],
        },
        [],
        { permissions: ["a.b"] }
      )
    ).toEqual([]);
  });
});
