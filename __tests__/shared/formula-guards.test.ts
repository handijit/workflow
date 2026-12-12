import { describe, expect, test } from "vitest";

import { createFormulaGuards } from "../../lib/index";
import type { GuardContext, GuardScope } from "../../lib/index";

const ORDER = "workorder.work_order";

const context: GuardContext = {
  subjectType: ORDER,
  workflow: ORDER,
  fields: ["total", "count"],
};

const scopeOf = (
  values: GuardScope["values"],
  subjectType: string = ORDER
): GuardScope => ({
  subjectType,
  values,
  state: "islemde",
  stage: null,
  transition: "tamamla",
  workflow: ORDER,
  actorId: "teknisyen",
});

const make = (today: () => string = () => "2026-11-12") =>
  createFormulaGuards({
    variables: {
      [ORDER]: {
        pending_approvals: { type: "number", scale: 0 },
        total: { type: "number", scale: 2, nullable: true },
        count: { type: "number", scale: 0 },
        tür: { type: "text" },
        vade: { type: "date", nullable: true },
      },
    },
    functions: {
      ÇİFT: {
        parameters: [{ type: "number", scale: 0 }],
        result: { type: "boolean" },
        evaluate: ([value]) => (value as number) % 2 === 0,
      },
    },
    today,
  });

describe("createFormulaGuards", () => {
  test("check is formula's static check, with its Turkish sentences", () => {
    const guards = make();
    expect(guards.check?.("pending_approvals = 0", context)).toEqual([]);
    expect(guards.check?.('tür içinde ["servis"; "montaj"]', context)).toEqual(
      []
    );
    expect(guards.check?.("ÇİFT(count)", context)).toEqual([]);
    const unknown = guards.check?.("totl > 1000", context) ?? [];
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toMatch(/“totl” adında bir değer yok/);
    expect(unknown[0]).toMatch(/total/);
    // A guard must give a boolean.
    expect(guards.check?.("total + 1", context)).toHaveLength(1);
    // A record type without declarations offers no variables.
    expect(
      guards.check?.("total > 0", { ...context, subjectType: "kargo.shipment" })
    ).toHaveLength(1);
    expect(
      guards.check?.("doğru", { ...context, subjectType: "kargo.shipment" })
    ).toEqual([]);
  });

  test("evaluate: doğru holds, yanlış and boş do not, a failure is formula's sentence", () => {
    const guards = make();
    expect(
      guards.evaluate(
        "pending_approvals = 0",
        scopeOf({ pending_approvals: 0 })
      )
    ).toBe(true);
    expect(
      guards.evaluate(
        "pending_approvals = 0",
        scopeOf({ pending_approvals: 2 })
      )
    ).toBe(false);
    // A Kurus is its safe integer: 1.500,00 TL is 150000.
    expect(guards.evaluate("total >= 1000", scopeOf({ total: 150_000 }))).toBe(
      true
    );
    // A nullable value left out of the subject's values is boş: a bound does not hold.
    expect(guards.evaluate("total >= 1000", scopeOf({}))).toBe(false);
    expect(guards.evaluate("total >= 1000", scopeOf({ total: null }))).toBe(
      false
    );
    expect(
      guards.evaluate("EĞER(count > 0; doğru; boş)", scopeOf({ count: 0 }))
    ).toBe(false);
    expect(guards.evaluate("ÇİFT(count)", scopeOf({ count: 4 }))).toBe(true);
    // Text compares by the Turkish rule.
    expect(guards.evaluate('tür = "SERVİS"', scopeOf({ tür: "servis" }))).toBe(
      true
    );
    const failed = guards.evaluate(
      "total / count > 5",
      scopeOf({ total: 1000, count: 0 })
    );
    expect(typeof failed).toBe("string");
    expect(failed).toMatch(/sıfır/i);
  });

  test("today is asked only by a guard that calls BUGÜN()", () => {
    let asked = 0;
    const guards = make(() => {
      asked += 1;
      return "2026-11-12";
    });
    expect(
      guards.evaluate(
        "pending_approvals = 0",
        scopeOf({ pending_approvals: 0 })
      )
    ).toBe(true);
    expect(asked).toBe(0);
    expect(
      guards.evaluate("vade < BUGÜN()", scopeOf({ vade: "2026-11-01" }))
    ).toBe(true);
    expect(
      guards.evaluate("vade < BUGÜN()", scopeOf({ vade: "2026-12-01" }))
    ).toBe(false);
    expect(asked).toBe(2);
  });

  test("the host's mistakes are TypeErrors", () => {
    expect(() =>
      createFormulaGuards({
        variables: null as unknown as Record<string, never>,
        today: () => "2026-11-12",
      })
    ).toThrow(/per record type/);
    expect(() =>
      createFormulaGuards({
        variables: {},
        today: "2026-11-12" as unknown as () => string,
      })
    ).toThrow(/today is a function/);
    expect(() =>
      createFormulaGuards({
        variables: { workorder: {} },
        today: () => "2026-11-12",
      })
    ).toThrow(/"workorder" is not a record type/);
    // A declaration formula refuses throws at once, not at the first guard.
    expect(() =>
      createFormulaGuards({
        variables: {
          [ORDER]: { total: { type: "number", scale: 99 } },
        },
        today: () => "2026-11-12",
      })
    ).toThrow(RangeError);
    const guards = make();
    // A guard that does not compile was never checked: the program's mistake.
    expect(() => guards.evaluate("totl > 0", scopeOf({}))).toThrow(
      /the guard "totl > 0" of "workorder.work_order" does not compile/
    );
    // A value of the wrong type for its declaration is the owner's mistake.
    expect(() =>
      guards.evaluate(
        "pending_approvals = 0",
        scopeOf({ pending_approvals: "0" })
      )
    ).toThrow(TypeError);
    // A value a non-nullable declaration needs is missing.
    expect(() => guards.evaluate("count > 0", scopeOf({}))).toThrow(TypeError);
  });
});
