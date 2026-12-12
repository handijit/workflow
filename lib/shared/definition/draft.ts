import type { FieldIssue } from "@handijitcom/data";

import type { GuardEvaluator } from "../../types/host";
import type {
  JsonObject,
  ReasonRule,
  Tone,
  WorkflowAction,
  WorkflowExternalTarget,
  WorkflowGuard,
  WorkflowRequirement,
  WorkflowStage,
} from "../../types/workflow";
import type { WorkflowTexts } from "../texts/workflow.texts";

/** Options of `compileWorkflow`, `extendWorkflow` and `checkWorkflow`. */
type CompileOptions = {
  /** The texts of the problems; default `WORKFLOW_TEXTS`. */
  texts?: WorkflowTexts;
  /**
   * The host's evaluator: its `check` reads every guard as it is added. `null` says the
   * program has none, so a guard is a problem. Left out, guards are taken as written.
   */
  guards?: GuardEvaluator | null;
  /** The host's requirement keys; given, any other key is a problem. */
  requirements?: readonly string[];
  /** The host's action keys; given, any other key is a problem. */
  actions?: readonly string[];
  /**
   * The permission keys the program's `@handijitcom/access` registry declares (`registry.keys`);
   * given, any other key is a problem.
   */
  permissions?: readonly string[];
};

/** A state while the layers are applied. */
type StateDraft = {
  key: string;
  label: string;
  final: boolean;
  tone: Tone;
  order: number;
  description: string;
  stagePermissions: string[];
  source: string;
  seq: number;
};

/** A transition while the layers are applied. */
type TransitionDraft = {
  key: string;
  label: string;
  /** The states named in `from` (with `fromAny`, only the final ones matter). */
  from: string[];
  fromAny: boolean;
  to: string;
  guards: WorkflowGuard[];
  requiredFields: string[];
  requires: WorkflowRequirement[];
  permissions: string[];
  reason: ReasonRule;
  actions: WorkflowAction[];
  order: number;
  /** Null until the end: the target state's tone. */
  tone: Tone | null;
  source: string;
  seq: number;
};

/** A stage set while the layers are applied. */
type StageSetDraft = {
  key: string;
  label: string;
  stages: (WorkflowStage & { seq: number })[];
  source: string;
};

/** A flow while the layers are applied. */
type Draft = {
  key: string;
  subjectType: string;
  label: string;
  initial: string;
  states: Map<string, StateDraft>;
  transitions: Map<string, TransitionDraft>;
  fields: Record<string, string>;
  stageSets: Map<string, StageSetDraft>;
  externalCodes: Map<string, Map<string, WorkflowExternalTarget>>;
  layers: string[];
  /** The next position for an item a layer adds. */
  seq: number;
};

/** What every check of one compile shares. */
type Checker = {
  texts: WorkflowTexts;
  options: CompileOptions;
  issues: FieldIssue[];
  issue: (field: string, message: string) => void;
};

const EMPTY: JsonObject = Object.freeze({});

export type {
  Checker,
  CompileOptions,
  Draft,
  StageSetDraft,
  StateDraft,
  TransitionDraft,
};
export { EMPTY };
