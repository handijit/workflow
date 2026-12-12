import { compileFormula, evaluateFormula } from "@handijitcom/formula";
import type {
  CompileResult,
  Formula,
  FormulaInput,
  FunctionDefinition,
  VariableDeclaration,
} from "@handijitcom/formula";

import type { GuardEvaluator } from "../../types/host";
import { isRecord, isTypeKey } from "../validate/keys";

/** The variables of one record type: its owner's values a guard may read, by name. */
type GuardVariables = Readonly<Record<string, VariableDeclaration>>;

/** Options of `createFormulaGuards`. */
type FormulaGuardOptions = {
  /**
   * Per record type (`workorder.work_order`), the subject's values a guard may read, declared as
   * `@handijitcom/formula` variables under the names the owner's adapter gives them in `values`
   * (`tutar: { type: "number", scale: 2 }`, a Kurus as its safe integer). A record type left
   * out offers no variables.
   */
  variables: Readonly<Record<string, GuardVariables>>;
  /** The host's own functions offered to every guard (formula's `FunctionDefinition`). */
  functions?: Readonly<Record<string, FunctionDefinition>>;
  /**
   * The company's today as `YYYY-MM-DD` (read in its time zone through `@handijitcom/tr`), for
   * `BUGÜN()`; asked only when a guard that calls it is evaluated.
   */
  today: () => string;
};

const BOOLEAN = { type: "boolean" } as const;
type Condition = Formula<typeof BOOLEAN>;

/**
 * The guard evaluator over `@handijitcom/formula`: a guard is a formula that gives a
 * boolean over the subject's declared values. `check` is formula's static check with its
 * Turkish sentences (unknown names with a "did you mean", type mismatches, a result that is not
 * a boolean). `evaluate` compiles each guard once per record type and evaluates it exactly:
 * `doğru` holds, `yanlış` and `boş` do not, and a failure the values cause (a division by zero,
 * a day that does not exist) comes back as formula's sentence for the blocker. A value of the
 * wrong type for its declaration is the host's mistake and throws formula's `TypeError`, and a
 * value left out of `values` is `null` when its declaration is nullable and a `TypeError`
 * otherwise; either throw reaches the caller of `status()` as well as of a step. So does
 * a declaration formula refuses (a `RangeError` for a scale out of range), tried once here so
 * that it throws when the evaluator is made, not at the first guard.
 */
const createFormulaGuards = ({
  variables,
  functions,
  today,
}: FormulaGuardOptions): GuardEvaluator => {
  if (!isRecord(variables))
    throw new TypeError(
      "createFormulaGuards: variables are declared per record type, as an object"
    );
  if (typeof today !== "function")
    throw new TypeError(
      "createFormulaGuards: today is a function that gives the company's day"
    );
  const environment = (subjectType: string) => ({
    variables: Object.hasOwn(variables, subjectType)
      ? variables[subjectType]
      : {},
    ...(functions === undefined ? {} : { functions }),
  });
  const compile = (
    expression: string,
    subjectType: string
  ): CompileResult<typeof BOOLEAN> =>
    compileFormula(expression, {
      ...environment(subjectType),
      result: BOOLEAN,
    });
  // Every declaration is tried once: formula throws for a malformed one or a name it cannot read.
  for (const subjectType of Object.keys(variables)) {
    if (!isTypeKey(subjectType))
      throw new TypeError(
        `createFormulaGuards: "${subjectType}" is not a record type (<short name>.<entity>)`
      );
    compile("doğru", subjectType);
  }
  const compiled = new Map<string, Condition>();
  const conditionOf = (expression: string, subjectType: string): Condition => {
    const key = `${subjectType}\n${expression}`;
    const hit = compiled.get(key);
    if (hit !== undefined) return hit;
    const result = compile(expression, subjectType);
    if (!result.ok)
      throw new TypeError(
        `createFormulaGuards: the guard "${expression}" of "${subjectType}" does not compile: ${result.issues.map((issue) => issue.message).join(" ")}`
      );
    compiled.set(key, result.formula);
    return result.formula;
  };
  return {
    check: (expression, { subjectType }) => {
      const result = compile(expression, subjectType);
      return result.ok ? [] : result.issues.map((issue) => issue.message);
    },
    evaluate: (expression, scope) => {
      const condition = conditionOf(expression, scope.subjectType);
      const values: Record<string, FormulaInput> = {};
      for (const name of condition.variables) {
        if (Object.hasOwn(scope.values, name)) {
          values[name] = scope.values[name] as FormulaInput;
          continue;
        }
        // A compiled guard names its record type's declared variables only.
        const declared = (variables[scope.subjectType] as GuardVariables)[
          name
        ] as VariableDeclaration;
        if (declared.nullable !== true)
          throw new TypeError(
            `createFormulaGuards: the values of "${scope.subjectType}" leave out "${name}", which is not declared nullable; the owner's adapter gives it, or the declaration says nullable: true`
          );
        values[name] = null;
      }
      const outcome = evaluateFormula(
        condition,
        values,
        condition.usesToday ? { today: today() } : {}
      );
      return outcome.ok ? outcome.value === true : outcome.issue.message;
    },
  };
};

export type { FormulaGuardOptions, GuardVariables };
export { createFormulaGuards };
