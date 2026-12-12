import { describe, expect, test } from "vitest";

import { WORKFLOW_TEXTS } from "../lib/index";
import { caught, makeHarness, ORDER } from "./support/harness";

// Each test names a fault of the archived @handijit/workflow 0.1.1 that 1.0.0 fixes.
describe("1.0.0", () => {
  test("ledger details that are not JSON were stored changed or crashed instead of being refused", () => {
    const h = makeHarness();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const details of [{ at: new Date(0) }, { n: Number.NaN }, cycle]) {
      const subjectId = h.owner.add();
      expect(
        caught(() =>
          h.service.start("admin", {
            subjectType: ORDER,
            subjectId,
            details,
          } as never)
        )
      ).toMatchObject({
        code: "INVALID",
        fields: [{ field: "details", message: WORKFLOW_TEXTS.issues.json }],
      });
    }
  });

  test("saving a status map by the id of another flow's map moved it into this flow", () => {
    const h = makeHarness();
    const map = h.service.saveStatusMap("admin", {
      workflow: "shipping.shipment",
      source: "lab.x",
      code: "K",
      state: "ready",
    });
    expect(
      caught(() =>
        h.service.saveStatusMap("admin", {
          id: map.id,
          version: 1,
          workflow: "workorder.workshop",
          source: "lab.x",
          code: "K",
          state: "open",
        })
      )
    ).toMatchObject({ code: "NOT_FOUND", details: { reason: "notFound" } });
    expect(h.service.listStatusMaps("admin")[0]?.workflow).toBe(
      "shipping.shipment"
    );
  });
});
