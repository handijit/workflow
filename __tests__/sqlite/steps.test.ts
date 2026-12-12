import { newId } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { isWorkflowError, WORKFLOW_TEXTS } from "../../lib/index";
import { caught, makeHarness, ORDER, SHIP } from "../support/harness";

const ref = (subjectId: string) => ({ subjectType: ORDER, subjectId });

describe("start", () => {
  test("should write the first ledger row and the initial state", () => {
    const h = makeHarness();
    const id = h.owner.add({ complaint: "Ses" });
    const result = h.service.start(null, {
      ...ref(id),
      reason: "İçe aktarıldı",
      details: { from: "file" },
    });
    expect(result.state).toBe("open");
    expect(result.stage).toBeNull();
    expect(result.version).toBe(2);
    expect(result.record).toMatchObject({
      kind: "start",
      seq: 1,
      fromState: null,
      toState: "open",
      source: "system",
      actorId: null,
      stageSet: "body",
      reason: "İçe aktarıldı",
      details: { from: "file" },
    });
    expect(caught(() => h.service.start("admin", ref(id)))).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "alreadyStarted" },
    });
  });

  test("should start in the owner's state, a named state and stage, or refuse an unknown one", () => {
    const h = makeHarness();
    const placed = h.owner.add({ state: "planned" });
    expect(h.service.start("admin", ref(placed)).record.source).toBe("user");
    expect(h.service.status("admin", ref(placed)).state).toBe("planned");
    const staged = h.owner.add();
    const result = h.service.start("admin", {
      ...ref(staged),
      state: "in_progress",
      stage: "paint",
    });
    expect([result.state, result.stage]).toEqual(["in_progress", "paint"]);
    const first = h.owner.add();
    expect(
      h.service.start("admin", { ...ref(first), state: "in_progress" }).stage
    ).toBe("disassembly");
    expect(
      caught(() =>
        h.service.start("admin", { ...ref(h.owner.add()), state: "gone" })
      )
    ).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "unknownState" },
    });
    expect(
      caught(() =>
        h.service.start("admin", {
          ...ref(h.owner.add()),
          state: "open",
          stage: "paint",
        })
      )
    ).toMatchObject({ code: "NOT_FOUND", details: { reason: "unknownStage" } });
  });

  test("should refuse details that are not a JSON object", () => {
    const h = makeHarness();
    for (const details of [[1], "x", { n: Number.NaN }, { d: new Date(0) }]) {
      const error = caught(() =>
        h.service.start("admin", { ...ref(h.owner.add()), details } as never)
      );
      expect(error).toMatchObject({
        code: "INVALID",
        details: { reason: "invalidInput" },
        fields: [{ field: "details", message: WORKFLOW_TEXTS.issues.json }],
      });
    }
  });

  test("should refuse a call without an actor, a missing subject and a bad input", () => {
    const h = makeHarness();
    expect(
      caught(() => h.service.start("" as never, ref(newId())))
    ).toMatchObject({ code: "FORBIDDEN", details: { reason: "forbidden" } });
    expect(caught(() => h.service.start("admin", ref(newId())))).toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      caught(() =>
        h.service.start("admin", {
          subjectType: "other.thing",
          subjectId: newId(),
        })
      )
    ).toMatchObject({
      code: "NOT_FOUND",
      details: { subjectType: "other.thing" },
    });
    const error = caught(() => h.service.start("admin", null as never));
    expect(isWorkflowError(error)).toBe(true);
    expect(error).toMatchObject({ code: "INVALID", fields: [{ field: "" }] });
    expect(
      caught(() =>
        h.service.start("admin", {
          subjectType: "Bad",
          subjectId: "x",
          state: "Bad",
          stage: 3,
          reason: 5,
        } as never)
      ).fields
    ).toHaveLength(5);
  });
});

describe("transition", () => {
  test("should check, write the ledger, the owner, the actions and the hook in order", () => {
    const events: string[] = [];
    const h = makeHarness({
      onTransition: ({ record }) => events.push(record.transition ?? "start"),
    });
    const id = h.order({ complaint: "Fren", total: 500 });
    let step = h.service.transition("clerk", {
      ...ref(id),
      transition: "start",
      version: 2,
    });
    expect([step.state, step.stage, step.version]).toEqual([
      "in_progress",
      "disassembly",
      3,
    ]);
    step = h.service.transition("clerk", {
      ...ref(id),
      transition: "complete",
      reason: "  bitti  ",
    });
    expect(step.record).toMatchObject({
      kind: "transition",
      transition: "complete",
      fromState: "in_progress",
      fromStage: "disassembly",
      toState: "completed",
      toStage: null,
      reason: "bitti",
      seq: 3,
      actorId: "clerk",
    });
    expect(h.actions).toEqual([`${id}:{}`]);
    expect(events).toEqual(["start", "start", "complete"]);
    expect(
      h.service.history("clerk", ref(id)).map((row) => row.toState)
    ).toEqual(["open", "in_progress", "completed"]);
    const journal = h.db
      .prepare(
        "SELECT actor_user_id AS actor, reason FROM data_journal WHERE table_name = 'workflow_transition' ORDER BY seq"
      )
      .all();
    expect(journal).toEqual([
      { actor: "admin", reason: null },
      { actor: "clerk", reason: null },
      { actor: "clerk", reason: "bitti" },
    ]);
  });

  test("should block with every reason at once", () => {
    const h = makeHarness();
    const id = h.order();
    const error = caught(() =>
      h.service.transition("clerk", { ...ref(id), transition: "start" })
    );
    expect(error).toMatchObject({
      code: "BLOCKED",
      message: WORKFLOW_TEXTS.blockers.field("Şikâyet"),
      details: {
        reason: "blocked",
        blockers: [{ kind: "field", field: "complaint" }],
      },
      fields: [{ field: "complaint" }],
    });
    const later = h.order({ complaint: "x" });
    h.service.transition("clerk", { ...ref(later), transition: "start" });
    h.service.transition("clerk", { ...ref(later), transition: "await_parts" });
    h.arrived.value = "Parçalar yolda.";
    const two = caught(() =>
      h.service.transition("clerk", { ...ref(later), transition: "resume" })
    );
    expect(two.message).toBe("Parçalar yolda.");
    h.arrived.value = false;
    expect(
      (
        caught(() =>
          h.service.transition("clerk", { ...ref(later), transition: "resume" })
        ).details as { blockers: { message: string }[] }
      ).blockers[0]?.message
    ).toBe(WORKFLOW_TEXTS.blockers.requirement);
    h.arrived.value = true;
    h.service.transition("clerk", { ...ref(later), transition: "resume" });
    const guarded = caught(() =>
      h.service.transition("clerk", { ...ref(later), transition: "complete" })
    );
    expect(guarded.message).toBe("Tutar sıfır olamaz.");
  });

  test("should ask the reason and the permission of a reopening", () => {
    const h = makeHarness();
    const id = h.order({ complaint: "x", total: 1 });
    for (const transition of ["start", "complete", "close"])
      h.service.transition("clerk", { ...ref(id), transition });
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(id), transition: "reopen" })
      )
    ).toMatchObject({
      code: "BLOCKED",
      message: WORKFLOW_TEXTS.blockers.permission,
      details: {
        blockers: [{ kind: "permission", permission: "workorder.reopen" }],
      },
    });
    h.permissions.grant("clerk", "workorder.reopen");
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(id), transition: "reopen" })
      )
    ).toMatchObject({
      code: "INVALID",
      details: { reason: "reasonRequired" },
      fields: [{ field: "reason" }],
    });
    expect(
      h.service.transition("clerk", {
        ...ref(id),
        transition: "reopen",
        reason: "Müşteri geri geldi",
        stage: "paint",
      }).stage
    ).toBe("paint");
  });

  test("should refuse a step that does not fit the subject", () => {
    const h = makeHarness();
    const id = h.order();
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(id), transition: "close" })
      )
    ).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "notFromState", state: "open" },
    });
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(id), transition: "fly" })
      )
    ).toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "unknownTransition" },
    });
    expect(
      caught(() =>
        h.service.transition("clerk", {
          ...ref(id),
          transition: "plan",
          version: 9,
        })
      )
    ).toMatchObject({
      code: "VERSION_CONFLICT",
      details: { currentVersion: 2 },
    });
    const unstarted = h.owner.add();
    expect(
      caught(() =>
        h.service.transition("clerk", { ...ref(unstarted), transition: "plan" })
      )
    ).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "notStarted" },
    });
    const stray = h.owner.add({ state: "lost" });
    expect(caught(() => h.service.status("clerk", ref(stray)))).toMatchObject({
      details: { reason: "unknownState", state: "lost" },
    });
    expect(
      caught(() =>
        h.service.transition("clerk", {
          ...ref(id),
          transition: "start",
          stage: "waiting",
        })
      )
    ).toMatchObject({ code: "BLOCKED" });
    h.owner.store.update(id, 2, { complaint: "x" });
    expect(
      caught(() =>
        h.service.transition("clerk", {
          ...ref(id),
          transition: "start",
          stage: "waiting",
        })
      )
    ).toMatchObject({ details: { reason: "unknownStage", stage: "waiting" } });
  });

  test("should undo every write when an action or the hook throws", () => {
    const h = makeHarness({
      onTransition: ({ record }) => {
        if (record.toState === "planned") throw new Error("hook");
      },
    });
    const id = h.order();
    expect(() =>
      h.service.transition("clerk", { ...ref(id), transition: "plan" })
    ).toThrow("hook");
    expect(h.service.status("clerk", ref(id)).state).toBe("open");
    expect(h.service.history("clerk", ref(id))).toHaveLength(1);
  });

  test("should refuse an owner that does not write the new state with a new version", () => {
    const h = makeHarness();
    const lazy = makeHarness({
      subjects: {
        [ORDER]: { read: h.owner.adapter.read, write: () => undefined },
        [SHIP]: h.shipments,
      },
    });
    const id = h.order();
    expect(() =>
      lazy.service.transition("clerk", { ...ref(id), transition: "plan" })
    ).toThrow(/did not write the state "planned"/);
  });
});

describe("stages", () => {
  test("should move inside a state under its stage permissions", () => {
    const h = makeHarness();
    const id = h.order({ complaint: "x" });
    h.service.transition("admin", { ...ref(id), transition: "start" });
    expect(
      caught(() => h.service.moveStage("clerk", { ...ref(id), stage: "paint" }))
    ).toMatchObject({
      code: "BLOCKED",
      details: { blockers: [{ permission: "workorder.stage" }] },
    });
    const moved = h.service.moveStage("admin", { ...ref(id), stage: "paint" });
    expect(moved.record).toMatchObject({
      kind: "stage",
      transition: null,
      fromStage: "disassembly",
      toStage: "paint",
      fromState: "in_progress",
      toState: "in_progress",
    });
    expect(
      caught(() => h.service.moveStage("admin", { ...ref(id), stage: "paint" }))
    ).toMatchObject({ code: "WRONG_STATUS", details: { reason: "sameStage" } });
    expect(
      caught(() => h.service.moveStage("admin", { ...ref(id), stage: "nope" }))
    ).toMatchObject({ details: { reason: "unknownStage" } });
  });

  test("should cross states through the one transition that leads there", () => {
    const h = makeHarness();
    const id = h.order({ complaint: "x" });
    h.service.transition("admin", { ...ref(id), transition: "start" });
    const parked = h.service.moveStage("clerk", {
      ...ref(id),
      stage: "waiting",
    });
    expect(parked.record.transition).toBe("await_parts");
    const back = h.order({ complaint: "x" });
    expect(
      h.service.moveStage("clerk", {
        ...ref(back),
        stage: "paint",
        transition: "start",
      }).record.transition
    ).toBe("start");
  });

  test("should refuse no way and two ways", () => {
    const h = makeHarness();
    const id = h.order({ complaint: "x" });
    expect(
      caught(() =>
        h.service.moveStage("clerk", { ...ref(id), stage: "waiting" })
      )
    ).toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "noTransition", state: "awaiting_parts" },
    });
    expect(
      caught(() =>
        h.service.moveStage("clerk", {
          ...ref(id),
          stage: "paint",
          transition: "plan",
        })
      )
    ).toMatchObject({ details: { reason: "noTransition" } });
  });

  test("should refuse a subject without a stage set or with an unknown one", () => {
    const h = makeHarness();
    const bare = h.owner.add({ stage_set: null, complaint: "x" });
    h.service.start("admin", ref(bare));
    expect(
      caught(() =>
        h.service.moveStage("admin", { ...ref(bare), stage: "paint" })
      )
    ).toMatchObject({ details: { reason: "unknownStage" } });
    const stray = h.owner.add({ stage_set: "gone" });
    expect(caught(() => h.service.start("admin", ref(stray)))).toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "unknownStageSet", stageSet: "gone" },
    });
  });
});

describe("status and reads", () => {
  test("should show the buttons with their blockers and the stages", () => {
    const h = makeHarness();
    const id = h.order({ complaint: "x" });
    h.service.transition("admin", { ...ref(id), transition: "start" });
    const status = h.service.status("clerk", ref(id));
    expect(status).toMatchObject({
      workflow: "workorder.workshop",
      state: "in_progress",
      stateLabel: "İşlemde",
      stage: "disassembly",
      stageLabel: "Söküm",
      stageSet: "body",
      version: 3,
    });
    expect(status.stages.map((stage) => stage.key)).toEqual([
      "disassembly",
      "paint",
    ]);
    expect(status.stageBlockers).toHaveLength(1);
    expect(
      status.transitions.map((each) => [
        each.key,
        each.allowed,
        each.toLabel,
        each.tone,
      ])
    ).toEqual([
      ["await_parts", true, "Parça bekliyor", "warning"],
      ["complete", false, "Tamamlandı", "success"],
      ["cancel", true, "İptal", "danger"],
    ]);
    const bare = h.owner.add({ stage_set: null });
    h.service.start("admin", ref(bare));
    expect(h.service.status("clerk", ref(bare))).toMatchObject({
      stage: null,
      stageLabel: null,
      stageSet: null,
      stages: [],
    });
  });

  test("should list flows, the flow, its analysis and the ledger", () => {
    const h = makeHarness();
    expect(h.service.listWorkflows("clerk")).toEqual([
      {
        key: "workorder.workshop",
        label: "Atölye iş emri",
        subjectType: ORDER,
        extended: false,
      },
      {
        key: "shipping.shipment",
        label: "Gönderi",
        subjectType: SHIP,
        extended: false,
      },
    ]);
    expect(
      h.service.getWorkflow("clerk", { workflow: "shipping.shipment" }).initial
    ).toBe("ready");
    expect(
      h.service.analyze("clerk", { workflow: "workorder.workshop" })
    ).toMatchObject({
      unreachable: [],
      deadEnds: [],
      trapped: [],
    });
    expect(
      caught(() => h.service.getWorkflow("clerk", { workflow: "no.flow" }))
    ).toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "notFound", workflow: "no.flow" },
    });
    const a = h.order({ complaint: "x" });
    const b = h.order();
    h.service.transition("clerk", { ...ref(a), transition: "start" });
    const all = h.service.listTransitions("clerk");
    expect([all.total, all.items[0]?.subjectId]).toEqual([3, a]);
    expect(h.service.listTransitions("clerk", { state: "open" }).total).toBe(2);
    expect(
      h.service.listTransitions("clerk", {
        workflow: "workorder.workshop",
        subjectType: ORDER,
        actorId: "clerk",
        from: all.items[0]?.createdAt,
        to: "2999-01-01T00:00:00.000Z",
        limit: 1,
        offset: 0,
      }).items
    ).toHaveLength(1);
    expect(
      h.service
        .listTransitions("clerk", { limit: 9999, offset: 2 })
        .items.map((row) => row.subjectId)
    ).toEqual([a]);
    expect(
      h.service.listTransitions("clerk", { limit: -1, offset: -1 }).items
    ).toHaveLength(3);
    expect(b).not.toBe(a);
    expect(
      caught(() => h.service.listTransitions("clerk", { from: "yesterday" }))
    ).toMatchObject({ code: "INVALID", fields: [{ field: "from" }] });
  });
});
