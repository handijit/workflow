import {
  createServiceClient,
  createServiceDispatcher,
} from "@handijitcom/data";
import type { ServiceDispatcher, ServiceInvoke } from "@handijitcom/data";

import type {
  WorkflowClient,
  WorkflowMethod,
  WorkflowService,
} from "../../types/api";
import { reviveWorkflowError } from "../errors/workflow-error";

/**
 * Every method a page may call, in one list, reads first: `@handijitcom/data`'s service bridge
 * answers these and nothing else, and the client offers exactly these. `start` and
 * `applyExternal` are not here: only the data process calls them.
 */
const WORKFLOW_METHODS: readonly WorkflowMethod[] = [
  "listWorkflows",
  "getWorkflow",
  "analyze",
  "status",
  "history",
  "listTransitions",
  "getExtension",
  "listStageSets",
  "listStatusMaps",
  "mapExternal",
  "transition",
  "moveStage",
  "saveExtension",
  "removeExtension",
  "saveStageSet",
  "removeStageSet",
  "saveStatusMap",
  "removeStatusMap",
];

/** The methods that write: a read-only (expired) program refuses them. */
const WORKFLOW_WRITE_METHODS: readonly WorkflowMethod[] =
  WORKFLOW_METHODS.slice(WORKFLOW_METHODS.indexOf("transition"));

const METHOD_SET: ReadonlySet<string> = new Set(WORKFLOW_METHODS);

/** Whether a value names a method a page may call. */
const isWorkflowMethod = (value: unknown): value is WorkflowMethod =>
  typeof value === "string" && METHOD_SET.has(value);

/** The error revivers of the module's client: a `WorkflowError` comes back as one. */
const WORKFLOW_ERROR_REVIVERS = { WorkflowError: reviveWorkflowError } as const;

/**
 * The service as one user reaches it in the same process: every page method with `actorId`
 * filled in, answering with a promise as the client does.
 */
const forActor = (
  service: WorkflowService,
  actorId: string
): WorkflowClient => {
  const bound: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  for (const method of WORKFLOW_METHODS) {
    const call = service[method] as (...args: unknown[]) => unknown;
    bound[method] = async (...args: unknown[]) => call(actorId, ...args);
  }
  return bound as WorkflowClient;
};

/**
 * The renderer's half of the bridge (`@handijitcom/data`'s service client): `WorkflowClient` over
 * the program's `invoke`. A refusal comes back as a `WorkflowError` with its code, fields and
 * details; a stale `version` as data's `DataError` (`VERSION_CONFLICT`).
 */
const createWorkflowClient = (invoke: ServiceInvoke): WorkflowClient =>
  createServiceClient<WorkflowClient, WorkflowMethod>({
    methods: WORKFLOW_METHODS,
    invoke,
    errors: WORKFLOW_ERROR_REVIVERS,
  });

/**
 * Main's (or the data process's) half: answers a `WorkflowClient`'s calls with the service for
 * the call's context, the signed-in user's id the IPC handler passes (data's
 * `serveServiceOverIpc` `context`), never an id the page sent. Writes are refused while
 * `readOnly()` is true; a call without a context is refused as `FORBIDDEN` by the service.
 */
const createWorkflowDispatcher = (
  service: WorkflowService,
  { readOnly }: { readOnly?: () => boolean } = {}
): ServiceDispatcher<string> =>
  createServiceDispatcher<WorkflowClient, WorkflowMethod, string>({
    methods: WORKFLOW_METHODS,
    service: (actorId) => forActor(service, actorId),
    writes: WORKFLOW_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

export {
  createWorkflowClient,
  createWorkflowDispatcher,
  forActor,
  isWorkflowMethod,
  WORKFLOW_ERROR_REVIVERS,
  WORKFLOW_METHODS,
  WORKFLOW_WRITE_METHODS,
};
