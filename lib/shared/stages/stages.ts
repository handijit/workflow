import { uniqueKey } from "@handijitcom/data";

import type {
  Workflow,
  WorkflowExternalTarget,
  WorkflowStage,
  WorkflowStageSet,
} from "../../types/workflow";

/** The stages of `set` inside `state`, in their order. */
const stagesIn = (
  set: WorkflowStageSet,
  state: string
): readonly WorkflowStage[] =>
  set.stages.filter((stage) => stage.state === state);

/** The stage a subject enters with `state`: the state's first stage in `set`, or null. */
const defaultStage = (
  set: WorkflowStageSet | null,
  state: string
): string | null =>
  set === null ? null : (stagesIn(set, state)[0]?.key ?? null);

/** The stage of `set` by key, or null. */
const findStage = (set: WorkflowStageSet, key: string): WorkflowStage | null =>
  set.stages.find((stage) => stage.key === key) ?? null;

/**
 * Where the flow's own layers map an external status code of `source` (a carrier's
 * `DELIVERED`), or null. Codes compare case- and Turkish-letter-insensitively (data's
 * `uniqueKey`): `Teslim Edildi` matches `TESLİM EDİLDİ`.
 */
const mapExternalCode = (
  workflow: Workflow,
  source: string,
  code: string
): WorkflowExternalTarget | null => {
  const codes = Object.hasOwn(workflow.externalCodes, source)
    ? workflow.externalCodes[source]
    : undefined;
  if (codes === undefined) return null;
  const folded = uniqueKey(code);
  for (const [each, target] of Object.entries(codes))
    if (uniqueKey(each) === folded) return target;
  return null;
};

export { defaultStage, findStage, mapExternalCode, stagesIn };
