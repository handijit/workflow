import { describe, expect, test } from "vitest";

import {
  analyzeWorkflow,
  checkWorkflow,
  compileWorkflow,
  extendWorkflow,
  isWorkflowError,
  WORKFLOW_TEXTS,
  withWorkflowTexts,
} from "../../lib/index";
import type { Workflow, WorkflowDefinition } from "../../lib/index";
import { createGuardTable } from "../../lib/testing";
import { SHIPMENT, WORK_ORDER } from "../support/fixtures";

const I = WORKFLOW_TEXTS.issues;
const paths = (issues: readonly { field: string }[]): string[] =>
  issues.map((issue) => issue.field);

const MINI: WorkflowDefinition = {
  key: "demo.flow",
  subjectType: "demo.item",
  label: "Demo",
  initial: "a",
  states: [
    { key: "a", label: "A" },
    { key: "b", label: "B", tone: "success" },
    { key: "z", label: "Z", final: true },
  ],
  transitions: [
    { key: "go", label: "Git", from: ["a"], to: "b" },
    { key: "stop", label: "Dur", from: "any", to: "z" },
  ],
};

describe("compileWorkflow", () => {
  test("should freeze a flow with its defaults and write `any` out", () => {
    const flow = compileWorkflow(WORK_ORDER);
    expect(Object.isFrozen(flow)).toBe(true);
    expect(flow.states[0]).toEqual({
      key: "open",
      label: "Açık",
      final: false,
      tone: "info",
      order: 0,
      description: "",
      stagePermissions: [],
      source: "workorder.workshop",
    });
    const cancel = flow.transitions.find((each) => each.key === "cancel");
    expect(cancel?.from).toEqual([
      "open",
      "planned",
      "in_progress",
      "awaiting_parts",
      "completed",
    ]);
    expect(cancel?.fromAny).toBe(true);
    expect(cancel?.tone).toBe("danger");
    const complete = flow.transitions.find((each) => each.key === "complete");
    expect(complete).toMatchObject({
      guards: [
        {
          expression: "total > 0",
          message: "Tutar sıfır olamaz.",
          source: "workorder.workshop",
        },
      ],
      actions: [{ key: "stock.issue", params: {} }],
      reason: "none",
    });
    expect(flow.stageSets[0]?.stages.map((stage) => stage.key)).toEqual([
      "disassembly",
      "paint",
      "waiting",
    ]);
    expect(flow.externalCodes).toEqual({});
    expect(compileWorkflow(SHIPMENT).externalCodes["cargo.yurtici"]).toEqual({
      YOLDA: { state: "on_way", stage: null },
      "TESLİM EDİLDİ": { state: "delivered", stage: null },
    });
  });

  test("should order states and transitions by order, then by place", () => {
    const flow = compileWorkflow({
      ...MINI,
      states: [
        { key: "a", label: "A", order: 5 },
        { key: "b", label: "B", order: 5 },
        { key: "z", label: "Z", final: true, order: -1 },
      ],
      transitions: [
        { key: "go", label: "Git", from: ["a"], to: "b", order: 3 },
        {
          key: "stop",
          label: "Dur",
          from: "any",
          to: "z",
          order: 3,
          tone: "warning",
        },
      ],
    });
    expect(flow.states.map((s) => s.key)).toEqual(["z", "a", "b"]);
    expect(flow.transitions.map((t) => [t.key, t.tone])).toEqual([
      ["go", "neutral"],
      ["stop", "warning"],
    ]);
  });

  test("should report every problem of a broken definition with its path", () => {
    const issues = checkWorkflow({
      key: "Bad",
      subjectType: "nope",
      label: "",
      initial: "z",
      extra: 1,
      states: [
        {
          key: "a",
          label: "A",
          final: "yes",
          tone: "pink",
          order: 1.5,
          description: 5,
          stagePermissions: ["Bad Key", "x.y", "x.y"],
          other: 1,
        },
        { key: "a", label: "A2" },
        { key: "z", label: "Z", final: true },
        "state",
        { key: "B", label: "" },
      ],
      fields: { "1bad": "X", ok: "", fine: "Güzel" },
      stageSets: [
        { key: "-", label: "S", stages: [] },
        { key: "s", label: "S", stages: "x" },
        {
          key: "t",
          label: "T",
          stages: [
            { key: "q", label: "Q", state: "a" },
            { key: "q", label: "Q", state: "a" },
          ],
        },
        {
          key: "u",
          label: "U",
          stages: [
            {
              key: "Q",
              label: "",
              state: "nope",
              expectedMinutes: -1,
              attributes: [1],
              order: "1",
            },
            "x",
          ],
        },
        "set",
      ],
      transitions: [
        { key: "t1", label: "T", from: [], to: "a" },
        { key: "t2", label: "T", to: "a" },
        { key: "t3", label: "T", from: "a", to: "a" },
        { key: "t4", label: "T", from: ["a", "a", "z", "nope", 3], to: "z" },
        {
          key: "t5",
          label: "T",
          from: ["z"],
          to: "a",
          reason: "maybe",
          guard: "",
          guardMessage: 5,
          requiredFields: ["9x", "ok", "ok"],
          requires: [
            "r",
            { key: "has space" },
            { key: "r", params: [1] },
            { key: "r", message: 4, x: 1 },
          ],
          permissions: "x",
          actions: [
            7,
            { key: " " },
            { key: "a", params: { n: Number.NaN } },
            { key: "a", y: 1 },
          ],
          order: "1",
          tone: 1,
        },
        { key: "t1", label: "T", from: ["a"], to: "" },
        "transition",
      ],
      externalCodes: {
        "Bad Source": {},
        "cargo.x": {
          " pad": "a",
          "": "a",
          OK: "a",
          ok: "a",
          N: "nope",
          S: { state: "a", stage: "q", x: 1 },
          T: { state: "a", stage: "none" },
          U: 5,
          V: { state: "a", stage: null },
          W: { state: "z", stage: 3 },
        },
        "cargo.y": 5,
      },
    });
    expect(issues).toContainEqual({
      field: "extra",
      message: I.unknownField("extra"),
    });
    expect(paths(issues)).toEqual(
      expect.arrayContaining([
        "key",
        "subjectType",
        "label",
        "initial",
        "states[0].other",
        "states[0].final",
        "states[0].tone",
        "states[0].order",
        "states[0].description",
        "states[0].stagePermissions[0]",
        "states[0].stagePermissions[2]",
        "states[1].key",
        "states[3]",
        "states[4].key",
        "states[4].label",
        "fields.1bad",
        "fields.ok",
        "stageSets[0].key",
        "stageSets[0].stages",
        "stageSets[1].stages",
        "stageSets[2].stages[1].key",
        "stageSets[3].stages[0].key",
        "stageSets[3].stages[0].label",
        "stageSets[3].stages[0].state",
        "stageSets[3].stages[0].order",
        "stageSets[3].stages[0].expectedMinutes",
        "stageSets[3].stages[0].attributes",
        "stageSets[3].stages[1]",
        "stageSets[4]",
        "transitions[0].from",
        "transitions[1].from",
        "transitions[2].from",
        "transitions[3].from[1]",
        "transitions[3].from[3]",
        "transitions[3].from[4]",
        "transitions[4].reason",
        "transitions[4].guard",
        "transitions[4].guardMessage",
        "transitions[4].requiredFields[0]",
        "transitions[4].requiredFields[2]",
        "transitions[4].requires[0]",
        "transitions[4].requires[1].key",
        "transitions[4].requires[2].params",
        "transitions[4].requires[3].x",
        "transitions[4].requires[3].message",
        "transitions[4].permissions",
        "transitions[4].actions[0]",
        "transitions[4].actions[1].key",
        "transitions[4].actions[2].params",
        "transitions[4].actions[3].y",
        "transitions[4].order",
        "transitions[4].tone",
        "transitions[5].key",
        "transitions[5].to",
        "transitions[6]",
        "externalCodes.Bad Source",
        "externalCodes.cargo.x. pad",
        "externalCodes.cargo.x.",
        "externalCodes.cargo.x.ok",
        "externalCodes.cargo.x.N",
        "externalCodes.cargo.x.S.x",
        "externalCodes.cargo.x.T.stage",
        "externalCodes.cargo.x.U",
        "externalCodes.cargo.x.W.stage",
        "externalCodes.cargo.y",
      ])
    );
    expect(issues).toContainEqual({
      field: "transitions[3].from[1]",
      message: I.duplicate("a"),
    });
    expect(issues).toContainEqual({
      field: "transitions[2].from",
      message: I.notList,
    });
    expect(issues).toContainEqual({
      field: "initial",
      message: I.initialFinal,
    });
  });

  test("should report the top level shapes", () => {
    expect(checkWorkflow(null)).toEqual([{ field: "", message: I.notObject }]);
    expect(paths(checkWorkflow({ ...MINI, states: [] }))).toEqual([
      "states",
      "initial",
      "transitions[0].to",
      "transitions[0].from[0]",
      "transitions[1].to",
    ]);
    expect(
      paths(
        checkWorkflow({
          ...MINI,
          states: 1,
          transitions: 1,
          stageSets: 1,
          fields: 1,
          externalCodes: 1,
        })
      )
    ).toEqual([
      "states",
      "initial",
      "fields",
      "stageSets",
      "transitions",
      "externalCodes",
    ]);
    expect(checkWorkflow({ ...MINI, initial: "" })).toEqual([
      { field: "initial", message: I.required },
    ]);
    expect(checkWorkflow({ ...MINI, initial: "q" })).toEqual([
      { field: "initial", message: I.unknownState("q") },
    ]);
  });

  test("should throw every problem at once as INVALID, in the program's words", () => {
    const texts = withWorkflowTexts({ issues: { statesEmpty: "Durum yok." } });
    let error: unknown;
    try {
      compileWorkflow({ ...MINI, states: [] }, [], { texts });
    } catch (caught) {
      error = caught;
    }
    expect(isWorkflowError(error)).toBe(true);
    expect(error).toMatchObject({
      code: "INVALID",
      message: WORKFLOW_TEXTS.errors.invalidDefinition,
      details: { reason: "invalidDefinition" },
    });
    expect((error as { fields: unknown[] }).fields[0]).toEqual({
      field: "states",
      message: "Durum yok.",
    });
    expect(() => compileWorkflow(null)).toThrow(
      WORKFLOW_TEXTS.errors.invalidDefinition
    );
  });

  test("should check guards, requirements, actions and permissions against the program", () => {
    const guards = createGuardTable({ "ok()": () => true });
    const definition = {
      ...MINI,
      transitions: [
        {
          key: "go",
          label: "Git",
          from: ["a"],
          to: "b",
          guard: "bad()",
          requires: [{ key: "r" }],
          actions: ["x"],
          permissions: ["p.q"],
        },
      ],
    };
    expect(
      checkWorkflow(definition, [], {
        guards,
        requirements: [],
        actions: [],
        permissions: [],
      })
    ).toEqual([
      { field: "transitions[0].guard", message: "Bu koşul tanınmıyor." },
      {
        field: "transitions[0].requires[0].key",
        message: I.unknownRequirement("r"),
      },
      {
        field: "transitions[0].permissions[0]",
        message: I.unknownPermission("p.q"),
      },
      { field: "transitions[0].actions[0]", message: I.unknownAction("x") },
    ]);
    expect(checkWorkflow(definition, [], { guards: null })).toEqual([
      { field: "transitions[0].guard", message: I.guardsUnavailable },
    ]);
    expect(
      checkWorkflow(definition, [], { guards: { evaluate: () => true } })
    ).toEqual([]);
    expect(checkWorkflow(definition)).toEqual([]);
  });
});

describe("extensions", () => {
  const SECTOR = {
    source: "paket.lastik",
    states: [{ key: "c", label: "C", order: 1 }],
    transitions: [{ key: "cee", label: "C'ye", from: ["a"], to: "c" }],
    stateChanges: {
      a: {
        label: " Başla ",
        tone: "info",
        order: 9,
        description: "İlk",
        stagePermissions: ["x.y"],
      },
    },
    transitionChanges: {
      go: {
        label: "Git!",
        order: -1,
        tone: "warning",
        from: ["c"],
        guard: "ok()",
        guardMessage: "Olmaz",
        requiredFields: ["n"],
        requires: [{ key: "r", params: { a: 1 } }],
        permissions: ["p.q"],
        reason: "optional",
        actions: [{ key: "x", params: { b: 2 } }],
      },
      cee: { disabled: false, reason: "required" },
    },
    fields: { n: "Ad" },
    stageSets: [
      {
        key: "s",
        label: "S",
        stages: [{ key: "one", label: "Bir", state: "c" }],
      },
    ],
    externalCodes: { "cargo.x": { GO: "b", c: { state: "c", stage: "one" } } },
  };

  test("should lay a sector's layer and a user's over the definition", () => {
    const flow = compileWorkflow(MINI, [
      SECTOR,
      {
        source: "user",
        stateChanges: { a: { stagePermissions: ["x.y"] } },
        transitionChanges: {
          cee: { disabled: true },
          go: {
            guard: "ok()",
            requiredFields: ["n"],
            permissions: ["p.q"],
            from: ["c"],
          },
        },
        externalCodes: { "cargo.x": { go: "z" } },
      },
    ]);
    expect(flow.layers).toEqual(["paket.lastik", "user"]);
    expect(flow.states.map((s) => [s.key, s.label, s.tone, s.order])).toEqual([
      ["b", "B", "success", 1],
      ["c", "C", "neutral", 1],
      ["z", "Z", "neutral", 2],
      ["a", "Başla", "info", 9],
    ]);
    expect(flow.states.find((s) => s.key === "a")?.stagePermissions).toEqual([
      "x.y",
    ]);
    expect(flow.transitions.map((t) => t.key)).toEqual(["go", "stop"]);
    expect(flow.transitions[0]).toMatchObject({
      label: "Git!",
      from: ["c", "a"],
      tone: "warning",
      reason: "optional",
      requiredFields: ["n"],
      permissions: ["p.q"],
      requires: [{ key: "r", params: { a: 1 }, message: null }],
      actions: [{ key: "x", params: { b: 2 } }],
      guards: [
        { expression: "ok()", message: "Olmaz", source: "paket.lastik" },
        { expression: "ok()", message: null, source: "user" },
      ],
    });
    expect(flow.transitions[1]?.from).toEqual(["b", "c", "a"]);
    expect(flow.externalCodes["cargo.x"]).toEqual({
      c: { state: "c", stage: "one" },
      go: { state: "z", stage: null },
    });
    expect(flow.fields).toEqual({ n: "Ad" });
  });

  test("should equal one layer at a time, also after the flow crossed a process", () => {
    const once = compileWorkflow(MINI, [SECTOR]);
    const step = extendWorkflow(compileWorkflow(MINI), SECTOR);
    expect(step).toStrictEqual(once);
    const crossed = JSON.parse(
      JSON.stringify(compileWorkflow(MINI))
    ) as Workflow;
    expect(JSON.parse(JSON.stringify(extendWorkflow(crossed, SECTOR)))).toEqual(
      JSON.parse(JSON.stringify(once))
    );
    const later = extendWorkflow(step, {
      source: "user",
      stateChanges: { c: { tone: "danger" } },
      states: [{ key: "d", label: "D", final: true }],
    });
    expect(later.transitions.find((t) => t.key === "cee")?.tone).toBe("danger");
    expect(later.transitions.find((t) => t.key === "stop")?.from).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  test("should keep a reopening that names a final state through `any`", () => {
    const flow = compileWorkflow(
      {
        ...MINI,
        transitions: [{ key: "again", label: "Yine", from: "any", to: "a" }],
      },
      [{ source: "user", transitionChanges: { again: { from: ["z"] } } }]
    );
    expect(extendWorkflow(flow, { source: "x" }).transitions[0]?.from).toEqual([
      "b",
      "z",
    ]);
  });

  test("should report what a layer may not do", () => {
    const issues = checkWorkflow(MINI, [
      { source: "demo.flow", states: [{ key: "a", label: "A" }] },
      { source: "Bad" },
      "layer",
      {
        source: "user",
        extra: 1,
        stateChanges: {
          q: {},
          a: "x",
          b: {
            label: "",
            tone: "x",
            order: "x",
            description: 1,
            stagePermissions: [1],
            other: 1,
          },
        },
        transitionChanges: {
          q: {},
          go: "x",
          stop: { disabled: true },
          other: 1,
        },
        stageSets: [
          {
            key: "s",
            label: "S",
            stages: [{ key: "x", label: "X", state: "a" }],
          },
          {
            key: "s",
            label: "S",
            stages: [{ key: "x", label: "X", state: "a" }],
          },
        ],
      },
      {
        source: "user2",
        transitionChanges: {
          go: {
            disabled: "yes",
            guardMessage: "x",
            reason: "none",
            from: ["b"],
            label: 1,
          },
        },
      },
    ]);
    expect(issues).toEqual([
      { field: "extensions[0].source", message: I.taken("demo.flow") },
      { field: "extensions[0].states[0].key", message: I.taken("a") },
      { field: "extensions[1].source", message: I.source },
      { field: "extensions[2]", message: I.notObject },
      { field: "extensions[3].extra", message: I.unknownField("extra") },
      { field: "extensions[3].stateChanges.q", message: I.unknownState("q") },
      { field: "extensions[3].stateChanges.a", message: I.notObject },
      {
        field: "extensions[3].stateChanges.b.other",
        message: I.unknownField("other"),
      },
      { field: "extensions[3].stateChanges.b.label", message: I.label },
      { field: "extensions[3].stateChanges.b.tone", message: I.tone },
      { field: "extensions[3].stateChanges.b.order", message: I.order },
      {
        field: "extensions[3].stateChanges.b.description",
        message: I.tooLong(500),
      },
      {
        field: "extensions[3].stateChanges.b.stagePermissions[0]",
        message: I.permissionKey,
      },
      { field: "extensions[3].stageSets[1].key", message: I.taken("s") },
      {
        field: "extensions[3].transitionChanges.q",
        message: I.unknownTransition("q"),
      },
      { field: "extensions[3].transitionChanges.go", message: I.notObject },
      {
        field: "extensions[3].transitionChanges.stop.disabled",
        message: I.definitionTransition,
      },
      {
        field: "extensions[3].transitionChanges.other",
        message: I.unknownTransition("other"),
      },
      {
        field: "extensions[4].transitionChanges.go.disabled",
        message: I.boolean,
      },
      { field: "extensions[4].transitionChanges.go.label", message: I.label },
      {
        field: "extensions[4].transitionChanges.go.from[0]",
        message: I.fromIncludesTo,
      },
      {
        field: "extensions[4].transitionChanges.go.guard",
        message: I.required,
      },
    ]);
    expect(
      checkWorkflow(MINI, [
        { source: "user", transitionChanges: { stop: { reason: "required" } } },
        { source: "u2", transitionChanges: { stop: { reason: "optional" } } },
      ])
    ).toEqual([
      {
        field: "extensions[1].transitionChanges.stop.reason",
        message: I.reasonLowered,
      },
    ]);
    expect(() =>
      extendWorkflow(compileWorkflow(MINI), { source: "Bad" })
    ).toThrow(WORKFLOW_TEXTS.errors.invalidDefinition);
    expect(
      checkWorkflow(MINI, [
        { source: "u", transitionChanges: { go: { guard: "" } } },
      ])
    ).toEqual([
      { field: "extensions[0].transitionChanges.go.guard", message: I.guard },
    ]);
  });
});

describe("analyzeWorkflow", () => {
  test("should find unreachable states, dead ends and trapped states", () => {
    const flow = compileWorkflow({
      ...MINI,
      states: [
        ...MINI.states,
        { key: "lost", label: "L" },
        { key: "loop", label: "O" },
        { key: "dead", label: "D" },
      ],
      transitions: [
        { key: "go", label: "Git", from: ["a"], to: "b" },
        { key: "end", label: "Son", from: ["b"], to: "z" },
        { key: "spin", label: "Dön", from: ["a"], to: "loop" },
        { key: "back", label: "Geri", from: ["loop"], to: "dead" },
        { key: "out", label: "Çık", from: ["lost"], to: "z" },
      ],
    });
    expect(analyzeWorkflow(flow)).toEqual({
      reachable: ["a", "b", "z", "loop", "dead"],
      unreachable: ["lost"],
      deadEnds: ["dead"],
      trapped: ["loop", "dead"],
    });
  });
});
