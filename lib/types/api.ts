import type {
  JsonObject,
  AvailableTransition,
  Blocker,
  StageDefinition,
  TransitionRecord,
  Workflow,
  WorkflowAnalysis,
  WorkflowExtension,
  WorkflowStage,
} from "./workflow";

/** A record the flow governs: its type (`workorder.work_order`) and id. */
type SubjectRef = {
  subjectType: string;
  subjectId: string;
};
/** Where a subject is and what it may do next: what a record's screen shows. */
type SubjectStatus = {
  workflow: string;
  state: string;
  stateLabel: string;
  stage: string | null;
  stageLabel: string | null;
  stageSet: string | null;
  /** The owner's optimistic lock, to send back with a transition. */
  version: number;
  /** The transitions that leave the state, each allowed or with its blockers. */
  transitions: readonly AvailableTransition[];
  /** The stages of the current state in the subject's stage set, for a stage move. */
  stages: readonly WorkflowStage[];
  /**
   * Why the user cannot move the subject between the stages of its state (the state's
   * `stagePermissions` it lacks); empty when it can.
   */
  stageBlockers: readonly Blocker[];
};
/** A transition a user asks for. */
type TransitionInput = SubjectRef & {
  transition: string;
  /** The owner's version the user saw; a newer record refuses with `VERSION_CONFLICT`. */
  version?: number;
  reason?: string;
  /** The stage to enter in the target state; default its first stage in the subject's set. */
  stage?: string | null;
};
/** A stage a user moves a subject to (a board's drag): inside its state, or into another. */
type MoveStageInput = SubjectRef & {
  stage: string;
  version?: number;
  reason?: string;
  /** The transition to take when the stage is in another state and more than one leads there. */
  transition?: string;
};
/** What a transition, a stage move or a start wrote. */
type TransitionResult = {
  record: TransitionRecord;
  state: string;
  stage: string | null;
  /** The owner's version after the step, to send with the next one. */
  version: number;
};
/** The first ledger row of a subject: its owner calls it in the same transaction as its insert. */
type StartInput = SubjectRef & {
  /** The state it starts in; default the flow's initial state (an import may name another). */
  state?: string;
  /** Default the state's first stage in the subject's set. */
  stage?: string | null;
  reason?: string;
  details?: JsonObject;
};
/** An external status an integration reports (a carrier's scan, a marketplace's order status). */
type ExternalInput = SubjectRef & {
  /** The external source (`cargo.yurtici`). */
  source: string;
  /** The source's status code. */
  code: string;
  /** When it happened, ISO 8601 UTC; default now. */
  at?: string;
  reason?: string;
  details?: JsonObject;
};
/** What an external status did. */
type ExternalResult =
  | {
      applied: true;
      result: TransitionResult;
    }
  | {
      applied: false;
      /** No map for the code, or the subject is already there. */
      why: "unmapped" | "unchanged";
    };
/** A filter over the transition ledger, for reports. */
type TransitionFilter = {
  workflow?: string;
  subjectType?: string;
  /** Rows that entered this state. */
  state?: string;
  actorId?: string;
  /** Rows written at or after this instant. */
  from?: string;
  /** Rows written before this instant. */
  to?: string;
  /** Default 100, at most 500. */
  limit?: number;
  offset?: number;
};
/** A page of ledger rows, newest first, with the count of every match. */
type TransitionPage = {
  items: readonly TransitionRecord[];
  total: number;
};
/** A flow as a list shows it. */
type WorkflowSummary = {
  key: string;
  label: string;
  subjectType: string;
  /** Whether the user's extension is applied. */
  extended: boolean;
};
/** The user's extension of a flow as the file keeps it (`workflow_extension`). */
type StoredExtension = {
  id: string;
  version: number;
  workflow: string;
  extension: WorkflowExtension;
  updatedAt: string;
};
/** What a user saves as their extension of a flow; its source is always `user`. */
type SaveExtensionInput = {
  workflow: string;
  extension: Omit<WorkflowExtension, "source">;
  /** The stored extension's version; left out for the first one. */
  version?: number;
};
/** A stage set as the editor lists it: the code's (read-only) and the user's. */
type StageSetRecord = {
  /** Null for a set of the code's layers. */
  id: string | null;
  version: number | null;
  workflow: string;
  key: string;
  label: string;
  stages: readonly WorkflowStage[];
  /** The layer that added it; `user` for a set the file keeps. */
  source: string;
  readOnly: boolean;
};
/** A stage set a user saves. */
type SaveStageSetInput = {
  workflow: string;
  /** Left out for a new set. */
  id?: string;
  version?: number;
  key: string;
  label: string;
  stages: readonly StageDefinition[];
};
/** A record to remove under the optimistic lock. */
type RemoveInput = {
  id: string;
  version: number;
};
/** A user's map of an external status code (`workflow_status_map`). */
type StatusMapRecord = {
  id: string;
  version: number;
  workflow: string;
  source: string;
  code: string;
  state: string;
  stage: string | null;
  note: string;
  updatedAt: string;
};
/** A status code map a user saves. */
type SaveStatusMapInput = {
  id?: string;
  version?: number;
  workflow: string;
  source: string;
  code: string;
  state: string;
  stage?: string | null;
  note?: string;
};
/** Where an external code leads and whose map says so. */
type ExternalMapping = {
  state: string;
  stage: string | null;
  /** The user's map (`user`) or the flow's layers (`default`). */
  origin: "user" | "default";
};
/**
 * The flow service. Every method takes the acting user's id first: the host passes the
 * signed-in user from its own session, never an id the page sent. All of it runs synchronously
 * in the data process, inside one transaction per write (nested in the caller's when one is
 * open), so an owner calls it from its own write.
 */
type WorkflowService = {
  listWorkflows: (actorId: string) => readonly WorkflowSummary[];
  getWorkflow: (
    actorId: string,
    input: {
      workflow: string;
    }
  ) => Workflow;
  analyze: (
    actorId: string,
    input: {
      workflow: string;
    }
  ) => WorkflowAnalysis;
  status: (actorId: string, input: SubjectRef) => SubjectStatus;
  history: (actorId: string, input: SubjectRef) => readonly TransitionRecord[];
  listTransitions: (
    actorId: string,
    input?: TransitionFilter
  ) => TransitionPage;
  getExtension: (
    actorId: string,
    input: {
      workflow: string;
    }
  ) => StoredExtension | null;
  listStageSets: (
    actorId: string,
    input: {
      workflow: string;
    }
  ) => readonly StageSetRecord[];
  listStatusMaps: (
    actorId: string,
    input?: {
      workflow?: string;
      source?: string;
    }
  ) => readonly StatusMapRecord[];
  mapExternal: (
    actorId: string,
    input: {
      workflow: string;
      source: string;
      code: string;
    }
  ) => ExternalMapping | null;
  transition: (actorId: string, input: TransitionInput) => TransitionResult;
  moveStage: (actorId: string, input: MoveStageInput) => TransitionResult;
  saveExtension: (
    actorId: string,
    input: SaveExtensionInput
  ) => StoredExtension;
  removeExtension: (
    actorId: string,
    input: {
      workflow: string;
      version: number;
    }
  ) => void;
  saveStageSet: (actorId: string, input: SaveStageSetInput) => StageSetRecord;
  removeStageSet: (actorId: string, input: RemoveInput) => void;
  saveStatusMap: (
    actorId: string,
    input: SaveStatusMapInput
  ) => StatusMapRecord;
  removeStatusMap: (actorId: string, input: RemoveInput) => void;
};
/**
 * What only the data process calls, never a page: the owner's start and an integration's
 * external status. The actor of a start may be null (the system).
 */
type WorkflowEngine = WorkflowService & {
  start: (actorId: string | null, input: StartInput) => TransitionResult;
  applyExternal: (input: ExternalInput) => ExternalResult;
};
/** The service's method names a page may call. */
type WorkflowMethod = keyof WorkflowService;
/**
 * The service as a page reaches it: the same methods without the actor and answering with a
 * promise (main adds the signed-in user as the bridge's context, never an id the page sent).
 */
type WorkflowClient = {
  [Method in WorkflowMethod]: WorkflowService[Method] extends (
    actorId: string,
    ...rest: infer Rest
  ) => infer Result
    ? (...rest: Rest) => Promise<Result>
    : never;
};

export type {
  ExternalInput,
  ExternalMapping,
  ExternalResult,
  MoveStageInput,
  RemoveInput,
  SaveExtensionInput,
  SaveStageSetInput,
  SaveStatusMapInput,
  StageSetRecord,
  StartInput,
  StatusMapRecord,
  StoredExtension,
  SubjectRef,
  SubjectStatus,
  TransitionFilter,
  TransitionInput,
  TransitionPage,
  TransitionResult,
  WorkflowClient,
  WorkflowEngine,
  WorkflowMethod,
  WorkflowService,
  WorkflowSummary,
};
