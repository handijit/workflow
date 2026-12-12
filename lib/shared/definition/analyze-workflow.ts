import type { Workflow, WorkflowAnalysis } from "../../types/workflow";

/** Every state reachable from `starts` along `edges`. */
const closure = (
  starts: readonly string[],
  edges: ReadonlyMap<string, readonly string[]>
): Set<string> => {
  const seen = new Set(starts);
  const queue = [...starts];
  for (let state = queue.shift(); state !== undefined; state = queue.shift())
    for (const next of edges.get(state) ?? [])
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  return seen;
};

/**
 * What a flow's shape says, for an editor's warnings: the states a subject can reach from the
 * initial state, the ones it cannot, the non-final states no transition leaves, and the
 * reachable states from which no final state can be reached. Guards, fields and permissions
 * are not considered: a transition counts as a way through.
 */
const analyzeWorkflow = (workflow: Workflow): WorkflowAnalysis => {
  const forward = new Map<string, string[]>();
  const backward = new Map<string, string[]>();
  for (const transition of workflow.transitions)
    for (const from of transition.from) {
      forward.set(from, [...(forward.get(from) ?? []), transition.to]);
      backward.set(transition.to, [
        ...(backward.get(transition.to) ?? []),
        from,
      ]);
    }
  const reachable = closure([workflow.initial], forward);
  const finals = workflow.states
    .filter((state) => state.final)
    .map((state) => state.key);
  const leadsToFinal = closure(finals, backward);
  const keys = workflow.states.map((state) => state.key);
  return Object.freeze({
    reachable: Object.freeze(keys.filter((key) => reachable.has(key))),
    unreachable: Object.freeze(keys.filter((key) => !reachable.has(key))),
    deadEnds: Object.freeze(
      workflow.states
        .filter((state) => !state.final && !forward.has(state.key))
        .map((state) => state.key)
    ),
    trapped: Object.freeze(
      keys.filter((key) => reachable.has(key) && !leadsToFinal.has(key))
    ),
  });
};

export { analyzeWorkflow };
