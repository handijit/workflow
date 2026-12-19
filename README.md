# @handijitcom/workflow

[![npm version](https://img.shields.io/npm/v/@handijitcom/workflow.svg)](https://www.npmjs.com/package/@handijitcom/workflow)
[![license](https://img.shields.io/npm/l/@handijitcom/workflow.svg)](./LICENSE)

Status flows for Han Dijit's offline desktop programs: the states and transitions of a work
order, a file, a quality record, a shipment or a document, checked before every step and
written to an append-only ledger. A flow is code written by its owner package, layered by a
sector package and by the user's own extension; each transition may ask for a guard in the
program's formula language, required fields, a document or an approval, permission keys and a
reason, and run actions in the same transaction. Stage sets split a core state into steps (a
board's columns), and external status codes (a carrier's, a marketplace's) map onto states. The
package keeps its tables in the program's own SQLite file under the portfolio's data contract
and reaches the program's formula evaluator, permission check and records through small
interfaces, so it fits any engine.

- **Three layers, one checked flow.** The owner's default, a sector package's layer and the
  user's own (kept in the file) compile into one frozen flow. A layer adds states and
  transitions, and on the ones before it adds conditions only: guards, fields, requirements,
  permissions and actions are added, a reason rule only rises, and only a transition another
  layer added can be switched off. The one widening is `from`: a layer may let a transition
  leave more states (its own new state, say), each under all of the transition's conditions.
  Every problem comes back at once, with its path and a Turkish sentence.
- **Transitions that say why not.** A step checks the user's permissions (keys of
  `@handijitcom/access`'s registry), empty required fields, the host's requirements (a document
  attached, an approval given) and guards (`@handijitcom/formula` conditions), all at once;
  `status` lists every transition with its blockers for the record's buttons.
- **Guards in the program's formula language.** `createFormulaGuards` reads each guard with
  formula's static check (Turkish sentences, "did you mean") when a layer adds it and when the
  service is made, and evaluates it exactly over the subject's declared values.
- **One transaction per step.** The ledger row, the owner's state (written by the owner, under
  its optimistic lock), the actions and the engine's hook run together; a throw anywhere undoes
  all of them, and an owner calls the service from inside its own write.
- **History is a ledger, not the journal.** `workflow_transition` is the business history of
  every subject: synced, archived, never changed, ordered by its place in the
  subject's history so clocks that differ between computers cannot reorder it. The journal
  still records who wrote each row.
- **Stage sets**: sub-steps mapped to core states (`disassembly`, `filler`, `paint` inside
  `in_progress`), from the code or kept by the user; a stage move inside a state (under the
  state's `stagePermissions`, when it names any), or across states through the transition that
  leads there.
- **External status codes**: a carrier's `TESLİM EDİLDİ` maps to `delivered` whatever its letter
  case; the flow's layers give defaults and the user's maps win; an integration applies them as
  the system.
- **Checked shapes**: `analyzeWorkflow` finds unreachable states, dead ends and states with no
  way to a final one, for the editor's warnings.
- **Property-tested**: random flows and layers check that `"any"` and layering behave, that
  layering at once equals layering one at a time, and, against the service, that a step is
  written exactly when the pure check allows it and that the ledger stays one chain.
- **Offline, engine-agnostic, Turkish.** No network call; no expression language of its own
  (no `eval`); every user text overridable.
- **Refusals in the shared codes** (ORTAK §10): `INVALID`, `NOT_FOUND`, `CONFLICT`,
  `WRONG_STATUS`, `FORBIDDEN`, `BLOCKED`, each with `details.reason` (`WORKFLOW_REFUSAL_CODES`).
- **64 tests, 100 % coverage** of statements, branches, functions and lines.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [When to use it](#when-to-use-it)
- [Tables](#tables)
- [API reference](#api-reference)
- [Guides](#guides)
- [Semantics](#semantics)
- [Bundle size](#bundle-size)
- [TypeScript](#typescript)
- [FAQ and troubleshooting](#faq-and-troubleshooting)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [License](#license)

## Requirements

- Node.js 24 or later (`node:sqlite`), or Electron's utility process for the `sqlite` entry.
- The peers `@handijitcom/data` (^0.8.1), `@handijitcom/formula` (^0.1.0) and `@handijitcom/access`
  (^0.1.0), with theirs: `@handijitcom/decimal`, `@handijitcom/tr`, `@handijitcom/tr-codes` and
  `@handijitcom/app-kit`. A program on the portfolio's engines has them all anyway.
- The host's ports: a permission check over `@handijitcom/access` (see
  [Permissions](#permissions-through-handijitaccess)), the program's merged permission registry,
  and the guard evaluator (`createFormulaGuards`) when a flow has guards.

## Installation

```sh
npm install @handijitcom/workflow @handijitcom/data @handijitcom/formula @handijitcom/access \
  @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes @handijitcom/app-kit
```

## Quick start

A work order's flow, a record of the owner's, a start and two steps: a blocked one and an
allowed one.

```ts
import { DatabaseSync } from "node:sqlite";

import { definePermissions, mergePermissions } from "@handijitcom/access";
import { newId } from "@handijitcom/data";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { compileWorkflow, WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import {
  createWorkflowService,
  migrateWorkflowSchema,
} from "@handijitcom/workflow/sqlite";
import {
  createMemorySubjects,
  createPermissionTable,
} from "@handijitcom/workflow/testing";

const workOrder = compileWorkflow({
  key: "workorder.work_order",
  subjectType: "workorder.work_order",
  label: "İş emri",
  initial: "open",
  states: [
    { key: "open", label: "Açık", tone: "info" },
    { key: "in_progress", label: "İşlemde", tone: "progress" },
    { key: "closed", label: "Kapandı", final: true },
    { key: "cancelled", label: "İptal", final: true, tone: "danger" },
  ],
  fields: { finding: "Tespit" },
  transitions: [
    { key: "start", label: "İşe başla", from: ["open"], to: "in_progress" },
    {
      key: "close",
      label: "Kapat",
      from: ["in_progress"],
      to: "closed",
      requiredFields: ["finding"],
    },
    {
      key: "reopen",
      label: "Yeniden aç",
      from: ["closed"],
      to: "in_progress",
      permissions: ["workorder.reopen"],
      reason: "required",
    },
    { key: "cancel", label: "İptal et", from: "any", to: "cancelled" },
  ],
});

// The program's permissions: the package's own and the owner package's, in access's registry.
const registry = mergePermissions(
  WORKFLOW_PERMISSIONS,
  definePermissions([
    {
      key: "workorder.reopen",
      label: "İş emrini yeniden açma",
      group: "İş emri",
    },
  ])
);

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateWorkflowSchema(db);
// In a program: the owner package's adapter and the check over @handijitcom/access's store.
const orders = createMemorySubjects();
const workflow = createWorkflowService(createDataContext(db), {
  workflows: [workOrder],
  subjects: { "workorder.work_order": orders },
  permissions: createPermissionTable({ ayse: ["workorder.reopen"] }),
  permissionRegistry: registry,
});

const id = newId();
orders.put({ id, state: null, version: 1, values: {} });
workflow.start("ayse", { subjectType: "workorder.work_order", subjectId: id });
workflow.transition("ayse", {
  subjectType: "workorder.work_order",
  subjectId: id,
  transition: "start",
});
// Blocked: “Tespit” alanı boş. Doldurup yeniden deneyin.
const status = workflow.status("ayse", {
  subjectType: "workorder.work_order",
  subjectId: id,
});
status.transitions.find((t) => t.key === "close")?.blockers;
orders.edit(id, { finding: "Kompresör arızalı" });
workflow.transition("ayse", {
  subjectType: "workorder.work_order",
  subjectId: id,
  transition: "close",
});
workflow.history("ayse", {
  subjectType: "workorder.work_order",
  subjectId: id,
});
// → start (open), start (open → in_progress), close (in_progress → closed)
```

For an engine's migration chain, `WORKFLOW_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `workflow`, layer `infrastructure`, its
tables and steps, nothing before it but `data` and `enginekit`.

## When to use it

- A record moves through named states and the moves have rules: work orders, files and cases,
  quality records, trips, reservations, shipments, tickets, project tasks.
- The user should see why a button is disabled, and the history must travel to a branch or an
  archive.
- A sector package or the user adapts the flow without forking the owner's code.

Not for: approval chains with approvers and secrets (`@handijitcom/domain-approval`; a transition may
require its approval through a requirement), document numbering and finalising
(`@handijitcom/domain-commercial-document`), reminders and tasks (`@handijitcom/domain-reminder`).

## Tables

The tables (prefix `workflow_`, ORTAK §2) are created by `migrateWorkflowSchema` and
declared in `WORKFLOW_TABLES`. The flows themselves are code; the file keeps the user's layer,
stage sets, status maps and the ledger.

| Table                 | Class  | What it keeps                                                                                        |
| --------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| `workflow_extension`  | main   | The user's layer over a flow, as JSON; one per flow among live rows                                  |
| `workflow_stage_set`  | main   | A user's stage set; code unique per flow; `revision` counts its saves                                |
| `workflow_stage`      | main   | A stage of a user's set: code, label, core state, order, expected minutes, attributes                |
| `workflow_status_map` | main   | A user's map of an external status code to a state (and stage); one per flow, source and folded code |
| `workflow_transition` | ledger | Every start, transition and stage move: who or what, why, when; never changed                        |
| `workflow_schema`     | aux.   | The tables' version (`migrateModule`)                                                                |

## API reference

### Pure (`@handijitcom/workflow`)

Loads anywhere: a page, a worker, Electron's main, the data process.

| Name                                                                                                                      | What it does                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compileWorkflow(definition, extensions?, options?)`                                                                      | The flow with its layers applied in order, checked and frozen; any problem throws `WorkflowError` (`INVALID_DEFINITION`) with every one in `fields`. |
| `extendWorkflow(workflow, extension, options?)`                                                                           | One more layer over a compiled flow; the problems' paths start at the extension.                                                                     |
| `checkWorkflow(definition, extensions?, options?)`                                                                        | The problems (`{ field, message }`), empty when it compiles; never throws.                                                                           |
| `analyzeWorkflow(workflow)`                                                                                               | `{ reachable, unreachable, deadEnds, trapped }`.                                                                                                     |
| `blockersOf(workflow, transition, facts, ports?)`                                                                         | Why a transition cannot be taken now: permissions, fields, requirements, guards.                                                                     |
| `stageBlockersOf(workflow, facts, ports?)`                                                                                | Why a user cannot move a subject between the stages of its state: the state's `stagePermissions` the user lacks.                                     |
| `availableTransitions(workflow, facts, ports?)`, `transitionsFrom`                                                        | The transitions that leave a state, with whether each can be taken.                                                                                  |
| `createFormulaGuards({ variables, functions?, today })`                                                                   | The guard evaluator over `@handijitcom/formula`: its static check and exact evaluation over each record type's declared values.                      |
| `WORKFLOW_PERMISSIONS`, `WORKFLOW_MANAGE_PERMISSION`                                                                      | The package's permission (`workflow.manage`) in `@handijitcom/access`'s registry, for the engine to merge.                                           |
| `workflowPermissionKeys(workflow)`                                                                                        | Every permission key a flow names (transitions and stage moves), each once: what the owner's registry declares.                                      |
| `stagesIn`, `defaultStage`, `findStage`                                                                                   | A stage set's stages of a state, its first one, one by key.                                                                                          |
| `mapExternalCode(workflow, source, code)`                                                                                 | Where the flow's layers send an external code (case- and Turkish-letter-insensitive).                                                                |
| `isBlank`, `isItemKey`, `isTypeKey`, `isSourceKey`, `isStageSetKey`                                                       | What counts as empty for a required field; the key forms.                                                                                            |
| `WorkflowError`, `isWorkflowError`, `isWorkflowErrorCode`, `reviveWorkflowError`                                          | The refusal class (`@handijitcom/data`'s `ServiceError`).                                                                                            |
| `WORKFLOW_TEXTS`, `withWorkflowTexts(overrides?)`                                                                         | The Turkish texts, and a program's words laid over them.                                                                                             |
| `WORKFLOW_METHODS`, `WORKFLOW_WRITE_METHODS`, `isWorkflowMethod`                                                          | The methods a page may call (reads first).                                                                                                           |
| `createWorkflowClient(invoke)`, `createWorkflowDispatcher(service, { readOnly? })`, `forActor`, `WORKFLOW_ERROR_REVIVERS` | The two halves of the service bridge over `@handijitcom/data`.                                                                                       |

`CompileOptions`: `texts`; `guards` (the evaluator whose `check` reads each guard, or `null`
when the program has none, so a guard is a problem); `requirements`, `actions` and
`permissions` (the host's keys, the last the registry's `keys`; given, any other key is a
problem). A permission key always has `@handijitcom/access`'s form (`isPermissionKey`).

### Data process (`@handijitcom/workflow/sqlite`)

| Name                                                                                         | What it does                                                                  |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `migrateWorkflowSchema(db, { transaction? })`, `workflowSchemaVersion(db)`                   | The tables to `WORKFLOW_SCHEMA_VERSION` in one transaction (`migrateModule`). |
| `WORKFLOW_SCHEMA_SQL`, `WORKFLOW_SCHEMA_STEPS`, `WORKFLOW_SCHEMA_VERSION`, `WORKFLOW_TABLES` | The DDL and the declarations the store, sync, archive and contract gate read. |
| `createWorkflowService(data, options)`                                                       | The service (`WorkflowEngine`) over the host's data context.                  |

`WorkflowServiceOptions`:

| Option               | Type                                 | What it is                                                                           |
| -------------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| `workflows`          | `readonly Workflow[]`                | The flows compiled with their code layers                                            |
| `subjects`           | `Record<recordType, SubjectAdapter>` | The owners' faces: `read(id)` and `write(change)` under the owner's lock             |
| `permissions`        | `PermissionCheck`                    | `has(userId, permission)`: over `@handijitcom/access`                                |
| `permissionRegistry` | `PermissionRegistry`                 | The program's merged `@handijitcom/access` registry; every key a flow names is in it |
| `guards?`            | `GuardEvaluator`                     | `createFormulaGuards(…)`; needed when a flow has a guard                             |
| `requirements?`      | `Record<key, RequirementCheck>`      | `true`, `false` or the sentence to show                                              |
| `actions?`           | `Record<key, TransitionAction>`      | Run after a step in the same transaction                                             |
| `onTransition?`      | `(event) => void`                    | The engine's event hook, after every step, in the same transaction                   |
| `managePermission?`  | `string`                             | Edits the user's layer, stage sets and status maps; default `workflow.manage`        |
| `texts?`             | `WorkflowTextOverrides`              | The program's words                                                                  |

The service's methods take the acting user first (the host's signed-in user, never an id a
page sent):

| Method                                                               | Answers                                                                                   |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `listWorkflows`, `getWorkflow({ workflow })`, `analyze`              | The flows; one with the user's layer and stage sets                                       |
| `status({ subjectType, subjectId })`                                 | State, stage, version, every transition with its blockers, the stages and `stageBlockers` |
| `history(ref)`, `listTransitions(filter?)`                           | A subject's ledger in order; the ledger newest first, filtered and paged                  |
| `transition({ ..., transition, version?, reason?, stage? })`         | `{ record, state, stage, version }`                                                       |
| `moveStage({ ..., stage, version?, reason?, transition? })`          | A stage move inside the state, or the transition into the stage's state                   |
| `getExtension`, `saveExtension`, `removeExtension`                   | The user's layer                                                                          |
| `listStageSets`, `saveStageSet`, `removeStageSet`                    | The code's sets (read-only) and the user's                                                |
| `listStatusMaps`, `saveStatusMap`, `removeStatusMap`, `mapExternal`  | The user's code maps; where a code leads and whose map says so                            |
| `start(actorId \| null, { ..., state?, stage?, reason?, details? })` | Data process only: the first row, in the owner's insert transaction                       |
| `applyExternal({ ..., source, code, at?, reason?, details? })`       | Data process only: an integration's status, applied as the system                         |

### Testing (`@handijitcom/workflow/testing`)

| Name                                | What it is                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `createGuardTable(table, options?)` | A guard evaluator over a table of functions by expression; `check` knows its keys |
| `createPermissionTable(grants?)`    | A permission check with `grant` and `revoke`; `*` holds every permission          |
| `createMemorySubjects(subjects?)`   | An owner's adapter in memory (not transactional)                                  |

## Guides

### Layers: the owner, a sector package, the user

```ts
const workOrder = compileWorkflow(WORK_ORDER, [
  {
    source: "paket.boya",
    states: [{ key: "drying", label: "Kurutmada" }],
    transitions: [
      {
        key: "to_drying",
        label: "Kurutmaya al",
        from: ["in_progress"],
        to: "drying",
      },
    ],
    // The core "complete" now also leaves the new state, and asks for a permission.
    transitionChanges: {
      complete: { from: ["drying"], permissions: ["workorder.complete"] },
    },
  },
]);
```

The user's layer is saved through the service (`saveExtension`, `managePermission` required);
it may add states and transitions, change labels and order, and tighten transitions. A state
that subjects, the user's stages or status maps still use cannot be taken out
(`BLOCKED`, `stateInUse`). A stored layer that no longer compiles (a program update removed a
requirement it named) is reported as `INVALID` (`invalidDefinition`) with its paths, never skipped.

### Guards through `@handijitcom/formula`

The package holds no expression language: a guard is a `@handijitcom/formula`
condition. The program declares, per record type, the subject's values a guard may read, typed
as formula variables under the names its owner's adapter gives them in `values`:

```ts
import { createFormulaGuards } from "@handijitcom/workflow";

const guards = createFormulaGuards({
  variables: {
    "workorder.work_order": {
      pending_approvals: { type: "number", scale: 0 },
      total: { type: "number", scale: 2, nullable: true }, // a Kurus: 1.500,00 TL is 150000
    },
  },
  today: companyToday, // the host's: the company's day as YYYY-MM-DD, for BUGÜN()
});

const where = {
  subjectType: "workorder.work_order",
  workflow: "workorder.work_order",
  fields: [],
};
guards.check?.("total >= 1000", where); // → []
guards.check?.("totl >= 1000", where);
// → ["“totl” adında bir değer yok. Bunu mu demek istediniz: total?"]
guards.evaluate("total >= 1000", {
  ...where,
  values: { total: 150_000 },
  state: "in_progress",
  stage: null,
  transition: "complete",
  actorId: "ayse",
}); // → true
```

`check` is formula's static check: it reads every guard a layer adds (a user's guard is refused
when it is saved, with formula's Turkish sentences under the guard's path) and every guard of
the code's flows when the service is made (a `TypeError`). `evaluate` compiles each guard once
per record type: `doğru` holds, `yanlış` and `boş` do not (`total >= 1000` with no amount does
not hold), and a failure the values cause (a division by zero) becomes the blocker's sentence
instead of an exception. A value of the wrong type for its declaration is the owner's mistake
and throws formula's `TypeError`. A value the adapter leaves out of `values` is `boş` when its
declaration is `nullable: true`; when it is not, that is the owner's mistake as well and throws a
`TypeError` naming the record type and the value. Both throws reach whoever asked, so
`status()` throws as well as a step: declare a value the owner may not have as nullable. Any other `GuardEvaluator` (`evaluate` answering `true`,
`false` or a sentence) fits the same port; the tests use `createGuardTable`.

### Permissions through `@handijitcom/access`

Every permission a flow names is a key of `@handijitcom/access`'s registry: the owner package
declares its keys (`workflowPermissionKeys` lists them), the engine merges them with
`WORKFLOW_PERMISSIONS` and its other packages' registries, and hands the result to the access
store and to the service as `permissionRegistry`. The service refuses a code flow that names an
undeclared key (a `TypeError`) and a user's layer that does (`INVALID`), so every key
can be granted in the role editor.

The check itself is access's verdict over the user's session, asked synchronously inside the
step's transaction:

```ts
import { authorize } from "@handijitcom/access";
import type { PermissionCheck } from "@handijitcom/workflow";

// access: createAccessStore(data, { permissions: registry }) of @handijitcom/access/sqlite
const permissions: PermissionCheck = {
  has: (userId, permission) => {
    const { enabled, user } = access.session(userId);
    return authorize(
      { access: "write", permissions: [permission] },
      {
        enabled,
        locked: false, // the screen's lock is the bridge's concern, before the call arrives
        permissions: user === null ? null : new Set(user.permissions),
      }
    ).ok;
  },
};
```

An administrator holds every permission, a passive or removed user none, and with users off
(`enabled` false) everything goes through, as everywhere in the program. `has` is asked for
every key a transition names, and for a stage move inside a state for the state's
`stagePermissions`, for a user only: the system (an integration's `applyExternal`, an owner's
`start(null, …)`) holds every permission. A state without `stagePermissions` lets any user who
may call the service move a subject along its stages. The manage permission (`workflow.manage`
unless the program names its own, declared in the registry) guards the user's layer, stage sets
and status maps.

### Requirements and actions

```ts
requirements: {
  "attachment.attached": ({ params, subjectId }) =>
    documents.has(subjectId, params.label) || `“${String(params.label)}” eki yok.`,
  "approval.approved": ({ subjectType, subjectId }) => approvals.isApproved(subjectType, subjectId),
},
actions: {
  "stok.release": ({ record, subject }) => stock.releaseFor(subject.id, record.id),
},
```

Requirements answer `true`, `false` (the flow's message, or a generic one) or the sentence to
show. Actions run after the ledger row and the owner's write, in the order the flow names them;
a throw undoes the step. Every key a flow names must be registered: a missing one is a
`TypeError` when the service is made, and a problem when a user saves a layer.

### The owner's adapter

```ts
subjects: {
  "workorder.work_order": {
    read: (id) => {
      const row = orders.get(id); // data's store of the owner's table
      return row === undefined
        ? null
        : {
            id,
            state: row.status,
            stage: row.stage,
            version: row.version,
            values: { finding: row.finding, pending_approvals: pendingApprovals(id) },
            workflow: row.workshop === 1 ? "workorder.workshop" : "workorder.work_order",
            stageSet: typeOf(row).stage_set,
          };
    },
    write: ({ id, version, state, stage }) => {
      orders.update(id, version, { status: state, stage }); // VERSION_CONFLICT if stale
    },
  },
},
```

The service reads the record back after `write`: an adapter that did not write the state, or
did not move the version on, is a `TypeError` (the record would part from its ledger). A
record type with more than one flow names each subject's in `workflow`.

### Stage sets

A subject names its stage set (its type's) in `stageSet`. Entering a state enters the state's
first stage; `transition` may name another; `moveStage` moves inside the state (a user needs the
state's `stagePermissions`; `status` answers `stageBlockers` for the board), or takes the one
transition into the stage's state under that transition's own rules (`INVALID`, `ambiguousTransition`, when
there are several and none is named). A user's set cannot drop or move a stage a subject is in, or be renamed while a subject
follows it (`BLOCKED`, `stageInUse`).

### External status codes

```ts
workflow.applyExternal({
  subjectType: "shipping.shipment",
  subjectId,
  source: "cargo.yurtici",
  code: "TESLİM EDİLDİ",
  at: "2026-11-12T14:05:00.000Z",
});
// → { applied: true, result } | { applied: false, why: "unmapped" | "unchanged" }
```

The user's map (`saveStatusMap`) wins over the flow's `externalCodes`. A code into the current
state with another stage is a stage move; into another state, the first transition there that
may be taken (button order). The row keeps the source, the code and the event's own instant.

### Across Electron IPC

```ts
// data process / main
const dispatch = createWorkflowDispatcher(workflow, {
  readOnly: () => !license.isWritable(),
});
serveServiceOverIpc({
  ipcMain,
  channel: "workflow",
  dispatch,
  allow: isOwnFrame,
  context: userOf,
});
// renderer
const client = createWorkflowClient(window.workflowInvoke);
const status = await client.status({ subjectType, subjectId });
```

`start` and `applyExternal` are not on the bridge: only the data process calls them. A
read-only program (a revoked, expired or released license) refuses the writes and answers the reads.

## Semantics

| Situation                                            | What happens                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `from: "any"`                                        | Every state that is not final and not the target, in every layer                     |
| A final state named in `from`                        | Left too (a reopening)                                                               |
| A transition change in a later layer                 | Adds guards, fields, requirements, permissions, actions; raises the reason           |
| `from` in a transition change                        | Widens: the transition leaves those states too, under all of its conditions          |
| A stage move inside a state                          | Needs the state's `stagePermissions` (a user's); none named: any user                |
| A permission key the registry does not declare       | Code flow: `TypeError` when the service is made; user's layer: `INVALID`             |
| A guard whose values fail (a division by zero)       | A blocker with formula's sentence; nothing written                                   |
| Disabling the definition's transition                | `INVALID` (`invalidDefinition`)                                                      |
| A required field                                     | Missing, `null`, blank text or an empty list is empty; `0` and `false` are values    |
| A blocked step                                       | `BLOCKED` with `details.blockers` and the empty fields in `fields`; nothing written  |
| A stale `version`                                    | `@handijitcom/data`'s `DataError` (`VERSION_CONFLICT`)                               |
| A subject in a state the flow no longer has          | `WRONG_STATUS` (`unknownState`)                                                      |
| A refusal                                            | A `WorkflowError` with a shared code and `details.reason` (`WORKFLOW_REFUSAL_CODES`) |
| Two computers move the same subject before they sync | Both rows stay, with the same `seq`, ordered by `createdAt`                          |
| `occurredAt`                                         | The external event's instant, else the moment the step was decided                   |
| An external code                                     | Compared after `uniqueKey` folding (`ışık` = `ISIK`)                                 |

## Migrating from @handijit/workflow

| 0.1.1                                                              | 1.0.0                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@handijit/workflow` (peers `@handijit/data`, `access`, `formula`) | `@handijitcom/workflow` (peers `@handijitcom/data` ^2.1, `access` ^1.0, `formula` ^1.0)                                                                                                                                                                                                                                                                                                                                             |
| 19 own codes (`INVALID_DEFINITION`, `NOT_FROM_STATE` …)            | Shared codes with `details.reason`: `INVALID` (`invalidDefinition`, `invalidInput`, `ambiguousTransition`, `reasonRequired`), `NOT_FOUND` (`notFound`, `unknownTransition`, `unknownStage`, `unknownStageSet`), `CONFLICT` (`keyTaken`), `WRONG_STATUS` (`notStarted`, `alreadyStarted`, `unknownState`, `notFromState`, `noTransition`, `sameStage`), `FORBIDDEN` (`forbidden`), `BLOCKED` (`blocked`, `stateInUse`, `stageInUse`) |
| `WORKFLOW_TEXTS.errors.NOT_FROM_STATE` …                           | `WORKFLOW_TEXTS.errors.notFromState` … (same sentences)                                                                                                                                                                                                                                                                                                                                                                             |
| `WORKFLOW_SCHEMA_V1_SQL`                                           | `WORKFLOW_SCHEMA_SQL`, `WORKFLOW_SCHEMA_STEPS`                                                                                                                                                                                                                                                                                                                                                                                      |
| Ledger `details` taken as given                                    | Refused as `INVALID` unless a JSON object (`isJsonObject`)                                                                                                                                                                                                                                                                                                                                                                          |
| A status map saved by another flow's map id moved it               | `NOT_FOUND`                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run contract` (`program-tools`)                               | Removed                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Bundle size

Unminified, measured by `npm run size`:

| File                | Raw      | Gzip     |
| ------------------- | -------- | -------- |
| `build/index.mjs`   | 65.61 kB | 15.97 kB |
| `build/sqlite.mjs`  | 62.32 kB | 13.57 kB |
| `build/testing.mjs` | 3.75 kB  | 1.28 kB  |

| Entry     | ESM                 | CJS                 | Types                                       |
| --------- | ------------------- | ------------------- | ------------------------------------------- |
| `.`       | `build/index.mjs`   | `build/index.cjs`   | `build/index.d.mts`, `build/index.d.ts`     |
| `sqlite`  | `build/sqlite.mjs`  | `build/sqlite.cjs`  | `build/sqlite.d.mts`, `build/sqlite.d.ts`   |
| `testing` | `build/testing.mjs` | `build/testing.cjs` | `build/testing.d.mts`, `build/testing.d.ts` |

## TypeScript

Every type is exported from the pure entry: `WorkflowDefinition`, `WorkflowExtension`,
`Workflow`, `TransitionRecord`, `SubjectAdapter`, `GuardEvaluator`, `PermissionCheck`,
`WorkflowService`, `WorkflowEngine`, `WorkflowClient` and the rest. `WorkflowClient` is the
service without the actor, answering with promises.

## FAQ and troubleshooting

- **Why a ledger and not the journal?** The journal is the audit trail of one computer and
  never syncs (data contract §9.2); the history is business data a branch and an archive need
  . Each ledger row is journaled too.
- **Why are the ports synchronous?** A step runs inside one SQLite transaction in the data
  process, often inside the owner's own write; formula and access answer synchronously there.
- **"…adapter did not write the state…"**: the owner's `write` must update the record's state
  and stage through its store, moving `version` on.
- **"…has a guard, so the service needs a guard evaluator"**: pass `guards`
  (`createFormulaGuards`), or remove the guard.
- **"…names the permission "…", which the permission registry does not declare"**: declare the
  key in the owner package's registry and merge it into `permissionRegistry`.
- **"…the guard "…" of "…" is refused: …"**: the guard reads a value the record type does not
  declare in `createFormulaGuards`'s `variables`, or does not give a boolean.

## Contributing

```sh
npm install
npm run verify   # lint, architecture, types, tests (100 % coverage), build, build checks, size, package lint, tarball smoke
```

Code, comments and documents are English; user texts are Turkish and live in
`lib/shared/texts/workflow.texts.ts`.

## Releasing

Release order: `@handijitcom/data`, `@handijitcom/formula` and `@handijitcom/access` (and their peers)
first, then this package. Bump `version`, add
the CHANGELOG section, merge to `master`; the publish workflow verifies the package again and
publishes it with provenance.

## License

[MIT](./LICENSE)
