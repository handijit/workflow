import { definePermissions } from "@handijitcom/access";
import { newId } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  compileWorkflow,
  createFormulaGuards,
  WORKFLOW_PERMISSIONS,
  WORKFLOW_TEXTS,
} from "../../lib/index";
import type { WorkflowDefinition } from "../../lib/index";
import { createWorkflowService } from "../../lib/sqlite";
import { createGuardTable, createMemorySubjects } from "../../lib/testing";
import { REGISTRY, SHIPMENT, WORK_ORDER } from "../support/fixtures";
import { caught, makeHarness, ORDER, SHIP } from "../support/harness";

const ref = (subjectId: string) => ({ subjectType: ORDER, subjectId });
const FLOW = "workorder.workshop";

describe("the service's checks of the program's ports", () => {
  const base = () => {
    const h = makeHarness();
    return {
      data: h.data,
      options: {
        workflows: [compileWorkflow(SHIPMENT)],
        subjects: { [SHIP]: createMemorySubjects() },
        permissions: h.permissions,
        permissionRegistry: REGISTRY,
      },
    };
  };

  test("should throw a TypeError for every mistake of the program", () => {
    const { data, options } = base();
    const make = (patch: Record<string, unknown>) => () =>
      createWorkflowService(data, { ...options, ...patch } as never);
    expect(make({})).not.toThrow();
    expect(make({ permissionRegistry: {} })).toThrow(/permissionRegistry/);
    expect(make({ permissionRegistry: null })).toThrow(/permissionRegistry/);
    expect(
      make({
        permissionRegistry: definePermissions([{ key: "x.y", label: "X" }]),
      })
    ).toThrow(/manage permission "workflow.manage"/);
    expect(
      make({
        managePermission: "x.y",
        permissionRegistry: definePermissions([{ key: "x.y", label: "X" }]),
      })
    ).not.toThrow();
    expect(
      make({
        workflows: [compileWorkflow(SHIPMENT), compileWorkflow(SHIPMENT)],
      })
    ).toThrow(/given twice/);
    expect(make({ subjects: {} })).toThrow(/no subject adapter/);
    expect(
      make({
        subjects: {
          [SHIP]: createMemorySubjects(),
          [ORDER]: createMemorySubjects(),
        },
      })
    ).toThrow(/has no flow/);
    const order = compileWorkflow(WORK_ORDER);
    const withOrder = (patch: Record<string, unknown>) =>
      make({
        workflows: [order],
        subjects: { [ORDER]: createMemorySubjects() },
        guards: createGuardTable({ "total > 0": () => true }),
        requirements: { "parts.arrived": () => true },
        actions: { "stock.issue": () => undefined },
        ...patch,
      });
    expect(withOrder({})).not.toThrow();
    expect(withOrder({ permissionRegistry: WORKFLOW_PERMISSIONS })).toThrow(
      /names the permission "workorder.reopen"/
    );
    expect(withOrder({ guards: undefined })).toThrow(/needs a guard evaluator/);
    expect(withOrder({ guards: createGuardTable({}) })).toThrow(
      /is refused: Bu koşul tanınmıyor/
    );
    expect(withOrder({ guards: { evaluate: () => true } })).not.toThrow();
    expect(withOrder({ requirements: {} })).toThrow(
      /no requirement check is registered for "parts.arrived"/
    );
    expect(withOrder({ actions: {} })).toThrow(
      /no action is registered for "stock.issue"/
    );
  });
});

describe("a record type with two flows", () => {
  const FIELD: WorkflowDefinition = {
    ...SHIPMENT,
    key: "workorder.field",
    subjectType: ORDER,
    externalCodes: {},
  };

  test("should follow the flow each subject names", () => {
    const h = makeHarness();
    const subjects = createMemorySubjects();
    const service = createWorkflowService(h.data, {
      workflows: [
        compileWorkflow(SHIPMENT),
        compileWorkflow({ ...FIELD, key: "workorder.other" }),
        compileWorkflow(FIELD),
      ],
      subjects: { [SHIP]: h.shipments, [ORDER]: subjects },
      permissions: h.permissions,
      permissionRegistry: REGISTRY,
    });
    const named = newId();
    subjects.put({
      id: named,
      state: null,
      version: 1,
      values: {},
      workflow: "workorder.field",
    });
    expect(service.start("admin", ref(named)).record.workflow).toBe(
      "workorder.field"
    );
    const stray = newId();
    subjects.put({
      id: stray,
      state: null,
      version: 1,
      values: {},
      workflow: "workorder.none",
    });
    expect(caught(() => service.start("admin", ref(stray)))).toMatchObject({
      code: "NOT_FOUND",
      details: { workflow: "workorder.none" },
    });
    const unnamed = newId();
    subjects.put({ id: unnamed, state: null, version: 1, values: {} });
    expect(() => service.start("admin", ref(unnamed))).toThrow(
      /has 2 flows, so its adapter must name/
    );
  });

  test("should ask which transition when two lead to the stage's state", () => {
    const TWO: WorkflowDefinition = {
      ...WORK_ORDER,
      transitions: [
        { key: "start", label: "Başla", from: ["open"], to: "in_progress" },
        {
          key: "rush",
          label: "Hemen başla",
          from: ["open"],
          to: "in_progress",
        },
      ],
    };
    const h = makeHarness({
      workflows: [compileWorkflow(TWO), compileWorkflow(SHIPMENT)],
    });
    const id = h.order();
    expect(
      caught(() => h.service.moveStage("clerk", { ...ref(id), stage: "paint" }))
    ).toMatchObject({
      code: "INVALID",
      details: {
        reason: "ambiguousTransition",
        transitions: ["start", "rush"],
      },
    });
    expect(
      h.service.moveStage("clerk", {
        ...ref(id),
        stage: "paint",
        transition: "rush",
      }).record.transition
    ).toBe("rush");
  });
});

describe("external status codes", () => {
  test("should apply a carrier's code through the transition that leads there", () => {
    const h = makeHarness();
    const id = h.shipment();
    h.service.start(null, { subjectType: SHIP, subjectId: id });
    const input = { subjectType: SHIP, subjectId: id, source: "cargo.yurtici" };
    expect(h.service.applyExternal({ ...input, code: "BİLİNMEZ" })).toEqual({
      applied: false,
      why: "unmapped",
    });
    expect(h.service.applyExternal({ ...input, code: "ready" })).toEqual({
      applied: false,
      why: "unmapped",
    });
    const moved = h.service.applyExternal({
      ...input,
      code: "yolda",
      at: "2026-12-01T10:00:00.000Z",
      details: { scan: 1 },
    });
    expect(moved).toMatchObject({
      applied: true,
      result: {
        state: "on_way",
        record: {
          source: "cargo.yurtici",
          externalCode: "yolda",
          actorId: null,
          occurredAt: "2026-12-01T10:00:00.000Z",
          details: { scan: 1 },
        },
      },
    });
    expect(h.service.applyExternal({ ...input, code: "YOLDA" })).toEqual({
      applied: false,
      why: "unchanged",
    });
    expect(
      h.service.mapExternal("admin", {
        workflow: SHIP,
        source: "cargo.yurtici",
        code: "teslim edildi",
      })
    ).toEqual({
      state: "delivered",
      stage: null,
      origin: "default",
    });
    expect(
      caught(() => h.service.applyExternal({ ...input, code: " " }))
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "code", message: WORKFLOW_TEXTS.issues.externalCode }],
    });
  });

  test("should prefer the user's map, take the first allowed transition and move stages", () => {
    const h = makeHarness();
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "Boyada",
      state: "in_progress",
      stage: "paint",
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "Bitti",
      state: "completed",
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "Söküm",
      state: "in_progress",
      stage: "disassembly",
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "Kapalı",
      state: "closed",
    });
    const id = h.order({ complaint: "x" });
    const input = { ...ref(id), source: "lab.x" };
    expect(h.service.applyExternal({ ...input, code: "boyada" })).toMatchObject(
      {
        result: { state: "in_progress", stage: "paint" },
      }
    );
    expect(h.service.applyExternal({ ...input, code: "BOYADA" })).toEqual({
      applied: false,
      why: "unchanged",
    });
    expect(h.service.applyExternal({ ...input, code: "söküm" })).toMatchObject({
      result: { stage: "disassembly", record: { kind: "stage" } },
    });
    expect(
      caught(() => h.service.applyExternal({ ...input, code: "bitti" }))
    ).toMatchObject({
      code: "BLOCKED",
      message: "Tutar sıfır olamaz.",
    });
    expect(
      caught(() => h.service.applyExternal({ ...input, code: "kapalı" }))
    ).toMatchObject({
      details: { reason: "noTransition" },
    });
    const bare = h.owner.add({ stage_set: null, complaint: "x" });
    h.service.start("admin", ref(bare));
    h.service.transition("admin", { ...ref(bare), transition: "start" });
    expect(
      caught(() =>
        h.service.applyExternal({
          ...ref(bare),
          source: "lab.x",
          code: "boyada",
        })
      )
    ).toMatchObject({
      details: { reason: "unknownStage" },
    });
  });
});

describe("the user's layer", () => {
  test("should save, apply, update and remove the user's extension", () => {
    const h = makeHarness();
    expect(
      caught(() =>
        h.service.saveExtension("clerk", { workflow: FLOW, extension: {} })
      )
    ).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(h.service.getExtension("admin", { workflow: FLOW })).toBeNull();
    const saved = h.service.saveExtension("admin", {
      workflow: FLOW,
      extension: {
        states: [{ key: "washing", label: "Yıkamada" }],
        transitions: [
          {
            key: "wash",
            label: "Yıkamaya al",
            from: ["completed"],
            to: "washing",
          },
        ],
        transitionChanges: { close: { from: ["washing"] } },
      },
    });
    expect(saved).toMatchObject({
      version: 1,
      workflow: FLOW,
      extension: { source: "user" },
    });
    expect(h.service.listWorkflows("admin")[0]?.extended).toBe(true);
    const flow = h.service.getWorkflow("admin", { workflow: FLOW });
    expect(flow.layers).toEqual(["user"]);
    expect(h.service.getWorkflow("admin", { workflow: FLOW })).toStrictEqual(
      flow
    );
    const id = h.order({ complaint: "x", total: 1 });
    for (const transition of ["start", "complete", "wash"])
      h.service.transition("admin", { ...ref(id), transition });
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          version: 1,
          extension: {},
        })
      )
    ).toMatchObject({
      code: "BLOCKED",
      details: { reason: "stateInUse", states: ["washing"] },
    });
    expect(
      caught(() =>
        h.service.removeExtension("admin", { workflow: FLOW, version: 1 })
      )
    ).toMatchObject({
      details: { reason: "stateInUse" },
    });
    h.service.transition("admin", { ...ref(id), transition: "close" });
    expect(
      caught(() =>
        h.service.saveExtension("admin", { workflow: FLOW, extension: {} })
      )
    ).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    const updated = h.service.saveExtension("admin", {
      workflow: FLOW,
      version: 1,
      extension: {},
    });
    expect(updated.version).toBe(2);
    h.service.removeExtension("admin", { workflow: FLOW, version: 2 });
    expect(h.service.getExtension("admin", { workflow: FLOW })).toBeNull();
    expect(
      caught(() =>
        h.service.removeExtension("admin", { workflow: FLOW, version: 2 })
      )
    ).toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          version: 3,
          extension: {},
        })
      )
    ).toMatchObject({
      code: "NOT_FOUND",
    });
  });

  test("should refuse a layer the user may not write, by its own paths", () => {
    const h = makeHarness();
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          extension: { source: "x", stageSets: [] } as never,
        })
      )
    ).toMatchObject({
      code: "INVALID",
      details: { reason: "invalidDefinition" },
      fields: [
        {
          field: "source",
          message: WORKFLOW_TEXTS.issues.unknownField("source"),
        },
        {
          field: "stageSets",
          message: WORKFLOW_TEXTS.issues.unknownField("stageSets"),
        },
      ],
    });
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          extension: {
            transitions: [
              {
                key: "x",
                label: "X",
                from: ["open"],
                to: "closed",
                guard: "nope",
                actions: ["mail"],
                requires: [{ key: "sign" }],
                permissions: ["a.b"],
              },
            ],
          },
        })
      ).fields
    ).toEqual([
      { field: "transitions[0].guard", message: "Bu koşul tanınmıyor." },
      {
        field: "transitions[0].requires[0].key",
        message: WORKFLOW_TEXTS.issues.unknownRequirement("sign"),
      },
      {
        field: "transitions[0].permissions[0]",
        message: WORKFLOW_TEXTS.issues.unknownPermission("a.b"),
      },
      {
        field: "transitions[0].actions[0]",
        message: WORKFLOW_TEXTS.issues.unknownAction("mail"),
      },
    ]);
    expect(
      caught(() =>
        h.service.saveExtension("admin", {
          workflow: FLOW,
          extension: [] as never,
        })
      )
    ).toMatchObject({
      fields: [
        { field: "extension", message: WORKFLOW_TEXTS.issues.notObject },
      ],
    });
    const noGuards = makeHarness({
      guards: undefined,
      workflows: [
        compileWorkflow({
          ...WORK_ORDER,
          transitions: WORK_ORDER.transitions.filter(
            (t) => t.guard === undefined
          ),
        }),
        compileWorkflow(SHIPMENT),
      ],
    });
    expect(
      caught(() =>
        noGuards.service.saveExtension("admin", {
          workflow: FLOW,
          extension: { transitionChanges: { close: { guard: "total > 0" } } },
        })
      ).fields
    ).toEqual([
      {
        field: "transitionChanges.close.guard",
        message: WORKFLOW_TEXTS.issues.guardsUnavailable,
      },
    ]);
  });
});

describe("the user's stage sets", () => {
  const STAGES = [
    { key: "wait", label: " Sıra ", state: "open" },
    {
      key: "work",
      label: "İş",
      state: "in_progress",
      order: 5,
      expectedMinutes: 30,
      attributes: { sms: "T1" },
    },
  ];

  test("should save, list, update and remove a set", () => {
    const h = makeHarness();
    const saved = h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "Quick",
      label: " Hızlı ",
      stages: STAGES,
    });
    expect(saved).toMatchObject({
      version: 1,
      key: "Quick",
      label: "Hızlı",
      source: "user",
      readOnly: false,
    });
    expect(saved.stages).toEqual([
      {
        key: "wait",
        label: "Sıra",
        state: "open",
        order: 0,
        expectedMinutes: null,
        attributes: {},
      },
      {
        key: "work",
        label: "İş",
        state: "in_progress",
        order: 5,
        expectedMinutes: 30,
        attributes: { sms: "T1" },
      },
    ]);
    expect(
      h.service
        .listStageSets("admin", { workflow: FLOW })
        .map((set) => [set.key, set.readOnly, set.id === null])
    ).toEqual([
      ["body", true, true],
      ["Quick", false, false],
    ]);
    const id = h.owner.add({ stage_set: "Quick", complaint: "x" });
    h.service.start("admin", ref(id));
    expect(h.service.status("admin", ref(id)).stage).toBe("wait");
    h.service.transition("admin", { ...ref(id), transition: "start" });
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          id: saved.id as string,
          version: 1,
          key: "Quick",
          label: "H",
          stages: STAGES.slice(0, 1),
        })
      )
    ).toMatchObject({
      code: "BLOCKED",
      details: {
        reason: "stageInUse",
        stageSet: "Quick",
        stages: ["work"],
        count: 1,
      },
    });
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          id: saved.id as string,
          version: 1,
          key: "Renamed",
          label: "H",
          stages: STAGES,
        })
      )
    ).toMatchObject({ details: { reason: "stageInUse" } });
    expect(
      caught(() =>
        h.service.removeStageSet("admin", {
          id: saved.id as string,
          version: 1,
        })
      )
    ).toMatchObject({
      details: { reason: "stageInUse" },
    });
    const more = [
      ...STAGES,
      { key: "check", label: "Kontrol", state: "in_progress" },
    ];
    const updated = h.service.saveStageSet("admin", {
      workflow: FLOW,
      id: saved.id as string,
      version: 1,
      key: "Quick",
      label: "H",
      stages: more.slice(1),
    });
    expect(updated.version).toBe(2);
    expect(updated.stages.map((stage) => stage.key)).toEqual(["check", "work"]);
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          id: saved.id as string,
          key: "Quick",
          label: "H",
          stages: more,
        })
      )
    ).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    h.service.transition("admin", { ...ref(id), transition: "cancel" });
    h.service.removeStageSet("admin", { id: saved.id as string, version: 2 });
    expect(h.service.listStageSets("admin", { workflow: FLOW })).toHaveLength(
      1
    );
  });

  test("should refuse a taken key, a foreign set and a broken set by its own paths", () => {
    const h = makeHarness();
    const saved = h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "q",
      label: "Q",
      stages: STAGES,
    });
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          key: "q",
          label: "Q",
          stages: STAGES,
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      details: { reason: "keyTaken", key: "q" },
      fields: [{ field: "key" }],
    });
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          key: "body",
          label: "Q",
          stages: STAGES,
        })
      ).fields
    ).toEqual([{ field: "key", message: WORKFLOW_TEXTS.issues.taken("body") }]);
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          key: "z",
          label: "",
          stages: [{ key: "a", label: "A", state: "nope" }],
        })
      ).fields
    ).toEqual([
      { field: "label", message: WORKFLOW_TEXTS.issues.label },
      {
        field: "stages[0].state",
        message: WORKFLOW_TEXTS.issues.unknownState("nope"),
      },
    ]);
    h.db
      .prepare(
        "UPDATE workflow_stage_set SET workflow_key = 'shipping.shipment' WHERE id = ?"
      )
      .run(saved.id);
    expect(
      caught(() =>
        h.service.saveStageSet("admin", {
          workflow: FLOW,
          id: saved.id as string,
          version: 1,
          key: "q",
          label: "Q",
          stages: STAGES,
        })
      )
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  test("should keep a status map's stage from going away with its set", () => {
    const h = makeHarness();
    const saved = h.service.saveStageSet("admin", {
      workflow: FLOW,
      key: "q",
      label: "Q",
      stages: STAGES,
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "İŞTE",
      state: "in_progress",
      stage: "work",
    });
    expect(
      caught(() =>
        h.service.removeStageSet("admin", {
          id: saved.id as string,
          version: 1,
        })
      )
    ).toMatchObject({
      details: { reason: "stageInUse", stages: ["work"] },
    });
    h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: "BOYA",
      state: "in_progress",
      stage: "paint",
    });
    const page = h.service.listStatusMaps("admin", {
      workflow: FLOW,
      source: "lab.x",
    });
    expect(page.map((map) => map.code)).toEqual(["BOYA", "İŞTE"]);
  });
});

describe("the user's status maps", () => {
  test("should save, update, refuse and remove a map", () => {
    const h = makeHarness();
    const saved = h.service.saveStatusMap("admin", {
      workflow: FLOW,
      source: "lab.x",
      code: " Hazır ",
      state: "completed",
      note: "not",
    });
    expect(saved).toMatchObject({
      version: 1,
      code: "Hazır",
      state: "completed",
      stage: null,
      note: "not",
    });
    expect(
      h.service.mapExternal("admin", {
        workflow: FLOW,
        source: "lab.x",
        code: "HAZIR",
      })
    ).toEqual({
      state: "completed",
      stage: null,
      origin: "user",
    });
    expect(
      h.service.mapExternal("admin", {
        workflow: FLOW,
        source: "lab.y",
        code: "HAZIR",
      })
    ).toBeNull();
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          workflow: FLOW,
          source: "lab.x",
          code: "hazır",
          state: "open",
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      fields: [{ field: "code" }],
    });
    const updated = h.service.saveStatusMap("admin", {
      id: saved.id,
      version: 1,
      workflow: FLOW,
      source: "lab.x",
      code: "hazır",
      state: "open",
    });
    expect(updated.version).toBe(2);
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          id: saved.id,
          workflow: FLOW,
          source: "lab.x",
          code: "hazır",
          state: "open",
        })
      )
    ).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          workflow: FLOW,
          source: "lab.x",
          code: "a",
          state: "nope",
        })
      ).fields
    ).toEqual([
      { field: "state", message: WORKFLOW_TEXTS.issues.unknownState("nope") },
    ]);
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          workflow: FLOW,
          source: "lab.x",
          code: "a",
          state: "open",
          stage: "paint",
        })
      ).fields
    ).toEqual([
      { field: "stage", message: WORKFLOW_TEXTS.issues.unknownStage("paint") },
    ]);
    expect(h.service.listStatusMaps("admin")).toHaveLength(1);
    h.service.removeStatusMap("admin", { id: saved.id, version: 2 });
    expect(h.service.listStatusMaps("admin", {})).toHaveLength(0);
  });
});

describe("guards over @handijitcom/formula in the service", () => {
  test("should evaluate a guard over the subject's declared values", () => {
    const h = makeHarness({
      guards: createFormulaGuards({
        variables: { [ORDER]: { total: { type: "number", scale: 0 } } },
        today: () => "2026-12-12",
      }),
    });
    const id = h.order({ complaint: "x", total: 0 });
    h.service.transition("admin", { ...ref(id), transition: "start" });
    expect(
      caught(() =>
        h.service.transition("admin", { ...ref(id), transition: "complete" })
      ).message
    ).toBe("Tutar sıfır olamaz.");
  });
});
