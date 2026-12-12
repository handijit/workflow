// The pure entry: flow definitions, their layers and checks, transition evaluation, stage sets,
// external codes, guards over @handijitcom/formula, permissions, texts, the error class and the
// service bridge. It imports neither `node:*` nor `electron`, so it loads in Electron's main
// process, the data process, a preload, a page and Node. The list below IS the entry's public
// contract; this file holds no logic.
export {
  createWorkflowClient,
  createWorkflowDispatcher,
  forActor,
  isWorkflowMethod,
  WORKFLOW_ERROR_REVIVERS,
  WORKFLOW_METHODS,
  WORKFLOW_WRITE_METHODS,
} from "./shared/api/methods";
export { analyzeWorkflow } from "./shared/definition/analyze-workflow";
export {
  checkWorkflow,
  compileWorkflow,
  extendWorkflow,
} from "./shared/definition/compile-workflow";
export type { CompileOptions } from "./shared/definition/draft";
export {
  isWorkflowError,
  isWorkflowErrorCode,
  reviveWorkflowError,
  WORKFLOW_REFUSAL_CODES,
  WorkflowError,
} from "./shared/errors/workflow-error";
export type {
  WorkflowErrorCode,
  WorkflowRefusal,
} from "./shared/errors/workflow-error";
export {
  availableTransitions,
  blockersOf,
  stageBlockersOf,
  transitionsFrom,
} from "./shared/evaluate/evaluate-transitions";
export type { EvaluationPorts } from "./shared/evaluate/evaluate-transitions";
export { createFormulaGuards } from "./shared/guards/formula-guards";
export type {
  FormulaGuardOptions,
  GuardVariables,
} from "./shared/guards/formula-guards";
export {
  WORKFLOW_MANAGE_PERMISSION,
  WORKFLOW_PERMISSIONS,
  workflowPermissionKeys,
} from "./shared/permissions/permissions";
export {
  defaultStage,
  findStage,
  mapExternalCode,
  stagesIn,
} from "./shared/stages/stages";
export {
  WORKFLOW_TEXTS,
  withWorkflowTexts,
} from "./shared/texts/workflow.texts";
export type {
  WorkflowTextOverrides,
  WorkflowTexts,
} from "./shared/texts/workflow.texts";
export {
  isBlank,
  isItemKey,
  isJsonObject,
  isSourceKey,
  isStageSetKey,
  isTypeKey,
} from "./shared/validate/keys";
export type * from "./types/api";
export type * from "./types/host";
export type * from "./types/workflow";
