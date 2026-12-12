import type {
  GuardEvaluator,
  PermissionCheck,
  RequirementCheck,
} from "../../types/host";
import type {
  AvailableTransition,
  Blocker,
  TransitionFacts,
  Workflow,
  WorkflowTransition,
} from "../../types/workflow";
import type { WorkflowTexts } from "../texts/workflow.texts";
import { WORKFLOW_TEXTS } from "../texts/workflow.texts";
import { isBlank } from "../validate/keys";

/** The host's ports a transition is checked through. */
type EvaluationPorts = {
  /** Needed when a transition has a guard. */
  guards?: GuardEvaluator;
  /** Needed when a transition names permissions and a user asks. */
  permissions?: PermissionCheck;
  /** The host's requirement checks by key; needed for every key a transition names. */
  requirements?: Readonly<Record<string, RequirementCheck>>;
  /** The texts of the blockers; default `WORKFLOW_TEXTS`. */
  texts?: WorkflowTexts;
};

/** The permissions of `keys` a user lacks, as blockers; none for the system. */
const missingPermissions = (
  keys: readonly string[],
  actorId: string | null,
  permissions: PermissionCheck | undefined,
  texts: WorkflowTexts,
  what: string
): Blocker[] => {
  if (actorId === null) return [];
  const blockers: Blocker[] = [];
  for (const permission of keys) {
    if (permissions === undefined)
      throw new TypeError(
        `workflow: ${what} names permissions, so the service needs a permissions check`
      );
    if (!permissions.has(actorId, permission))
      blockers.push({
        kind: "permission",
        permission,
        message: texts.blockers.permission,
      });
  }
  return blockers;
};

/**
 * Why `transition` cannot be taken from `facts` now: empty when it can. The order is the one
 * to show: permissions (a user's only; the system holds every permission), empty required
 * fields, unmet requirements, guards that do not hold. Everything is checked, so the user
 * sees every reason at once. A transition that does not leave the current state is not
 * blocked here: `transitionsFrom` decides what is offered. A missing port for a guard, a
 * permission or a requirement key is the program's mistake and throws `TypeError`; so does a
 * guard that answers something other than a boolean or a sentence.
 */
const blockersOf = (
  workflow: Workflow,
  transition: WorkflowTransition,
  facts: TransitionFacts,
  {
    guards,
    permissions,
    requirements = {},
    texts = WORKFLOW_TEXTS,
  }: EvaluationPorts = {}
): Blocker[] => {
  const { actorId } = facts;
  const blockers: Blocker[] = missingPermissions(
    transition.permissions,
    actorId,
    permissions,
    texts,
    `transition "${transition.key}"`
  );
  for (const field of transition.requiredFields)
    if (isBlank(facts.values[field]))
      blockers.push({
        kind: "field",
        field,
        message: texts.blockers.field(workflow.fields[field] ?? field),
      });
  for (const requirement of transition.requires) {
    const check = Object.hasOwn(requirements, requirement.key)
      ? requirements[requirement.key]
      : undefined;
    if (check === undefined)
      throw new TypeError(
        `workflow: no requirement check is registered for "${requirement.key}"`
      );
    const answer = check({
      params: requirement.params,
      subjectType: facts.subjectType,
      subjectId: facts.subjectId,
      values: facts.values,
      state: facts.state,
      stage: facts.stage,
      transition: transition.key,
      workflow: workflow.key,
      actorId,
    });
    if (answer !== true)
      blockers.push({
        kind: "requirement",
        requirement: requirement.key,
        message:
          typeof answer === "string" && answer.trim() !== ""
            ? answer
            : (requirement.message ?? texts.blockers.requirement),
      });
  }
  for (const guard of transition.guards) {
    if (guards === undefined)
      throw new TypeError(
        `workflow: transition "${transition.key}" has a guard, so the service needs a guard evaluator`
      );
    const holds: unknown = guards.evaluate(guard.expression, {
      subjectType: facts.subjectType,
      values: facts.values,
      state: facts.state,
      stage: facts.stage,
      transition: transition.key,
      workflow: workflow.key,
      actorId,
    });
    if (typeof holds !== "boolean" && typeof holds !== "string")
      throw new TypeError(
        `workflow: the guard evaluator answered ${typeof holds} for "${guard.expression}", not a boolean or a sentence`
      );
    if (holds !== true)
      blockers.push({
        kind: "guard",
        expression: guard.expression,
        message:
          typeof holds === "string" && holds.trim() !== ""
            ? holds
            : (guard.message ?? texts.blockers.guard),
      });
  }
  return blockers;
};

/**
 * Why the user of `facts` cannot move the subject from one stage of its state to another: the
 * state's `stagePermissions` the user lacks. Empty when they can, and always for the system.
 */
const stageBlockersOf = (
  workflow: Workflow,
  facts: TransitionFacts,
  { permissions, texts = WORKFLOW_TEXTS }: EvaluationPorts = {}
): Blocker[] => {
  const state = workflow.states.find((each) => each.key === facts.state);
  return missingPermissions(
    state?.stagePermissions ?? [],
    facts.actorId,
    permissions,
    texts,
    `state "${facts.state}"`
  );
};

/** The transitions that leave `state`, in button order. */
const transitionsFrom = (
  workflow: Workflow,
  state: string
): readonly WorkflowTransition[] =>
  workflow.transitions.filter((transition) => transition.from.includes(state));

/**
 * The transitions a subject is offered in its current state, each with whether it can be taken
 * now and why not: what the buttons of a record's screen show.
 */
const availableTransitions = (
  workflow: Workflow,
  facts: TransitionFacts,
  ports: EvaluationPorts = {}
): AvailableTransition[] => {
  const labels = new Map(workflow.states.map((s) => [s.key, s.label]));
  return transitionsFrom(workflow, facts.state).map((transition) => {
    const blockers = blockersOf(workflow, transition, facts, ports);
    return {
      key: transition.key,
      label: transition.label,
      to: transition.to,
      toLabel: labels.get(transition.to) as string,
      tone: transition.tone,
      reason: transition.reason,
      allowed: blockers.length === 0,
      blockers,
    };
  });
};

export type { EvaluationPorts };
export { availableTransitions, blockersOf, stageBlockersOf, transitionsFrom };
