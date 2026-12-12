import type { GuardEvaluator, GuardScope } from "@handijitcom/workflow";

/** A guard of the table: what an expression answers over a scope (a sentence: it fails). */
type GuardFunction = (scope: GuardScope) => boolean | string;

/** Options of `createGuardTable`. */
type GuardTableOptions = {
  /** The sentence `check` gives for an expression the table does not hold. */
  unknownMessage?: string;
};

/** A guard evaluator over a fixed table, with the expressions it was asked about. */
type GuardTable = GuardEvaluator & {
  /** Every expression `evaluate` was asked about, in order. */
  readonly asked: readonly string[];
};

/**
 * A stand-in for the host's formula evaluator in tests: each expression the flows use maps to
 * a function of the scope. `evaluate` throws `TypeError` for an expression the table does not
 * hold (a test's mistake); `check` reports it as a problem, as formula's static check would.
 * It holds no expression language: the program's guards are `@handijitcom/formula`'s.
 */
const createGuardTable = (
  table: Readonly<Record<string, GuardFunction>>,
  { unknownMessage = "Bu koşul tanınmıyor." }: GuardTableOptions = {}
): GuardTable => {
  const asked: string[] = [];
  const lookup = (expression: string): GuardFunction | undefined =>
    Object.hasOwn(table, expression) ? table[expression] : undefined;
  return {
    asked,
    evaluate: (expression, scope) => {
      asked.push(expression);
      const guard = lookup(expression);
      if (guard === undefined)
        throw new TypeError(
          `createGuardTable: no guard for "${expression}" in the table`
        );
      return guard(scope);
    },
    check: (expression) =>
      lookup(expression) === undefined ? [unknownMessage] : [],
  };
};

export type { GuardFunction, GuardTable, GuardTableOptions };
export { createGuardTable };
