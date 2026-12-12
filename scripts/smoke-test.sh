#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers from npm, loads every entry
# by its published name as an ES module and as CommonJS, and runs real work through each: a flow
# with a sector's layer, a formula guard, and a migrated file where a work order is started,
# blocked, moved and moved along by a carrier's code. Run it after `npm run build`. Network access
# is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/access@^1.0.0" "@handijitcom/app-kit@^1.0.0" \
  "@handijitcom/data@^2.1.0" "@handijitcom/date@^1.0.0" "@handijitcom/decimal@^1.0.0" \
  "@handijitcom/formula@^1.0.0" "@handijitcom/tr@^1.1.0" "@handijitcom/tr-codes@^1.0.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { compileWorkflow, createFormulaGuards, isWorkflowError, WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import { createWorkflowService, migrateWorkflowSchema } from "@handijitcom/workflow/sqlite";
import { createMemorySubjects, createPermissionTable } from "@handijitcom/workflow/testing";

const ORDER = "workorder.work_order";
const flow = compileWorkflow(
  {
    key: "workorder.workshop", subjectType: ORDER, label: "İş emri", initial: "open",
    states: [{ key: "open", label: "Açık" }, { key: "work", label: "İşte" }, { key: "done", label: "Bitti", final: true }],
    transitions: [
      { key: "start", label: "Başla", from: ["open"], to: "work" },
      { key: "finish", label: "Bitir", from: ["work"], to: "done", guard: "total > 0" },
    ],
    externalCodes: { "lab.x": { "BİTTİ": "done" } },
  },
  [{ source: "paket.lastik", transitionChanges: { start: { requiredFields: ["plate"] } }, fields: { plate: "Plaka" } }]
);
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateWorkflowSchema(db);
const subjects = createMemorySubjects();
const service = createWorkflowService(createDataContext(db), {
  workflows: [flow],
  subjects: { [ORDER]: subjects },
  permissions: createPermissionTable({ ali: [] }),
  permissionRegistry: WORKFLOW_PERMISSIONS,
  guards: createFormulaGuards({ variables: { [ORDER]: { total: { type: "number", scale: 0 } } }, today: () => "2026-12-12" }),
});
const id = "0190a000-0000-7000-8000-000000000001";
subjects.put({ id, state: null, version: 1, values: { plate: "", total: 5 } });
const ref = { subjectType: ORDER, subjectId: id };
service.start("ali", ref);
let refused;
try {
  service.transition("ali", { ...ref, transition: "start" });
} catch (error) {
  refused = error;
}
if (!isWorkflowError(refused) || refused.code !== "BLOCKED") throw new Error("ESM: the required field did not block");
subjects.edit(id, { plate: "34 ABC 12", total: 5 });
service.transition("ali", { ...ref, transition: "start" });
const external = service.applyExternal({ ...ref, source: "lab.x", code: "bitti" });
if (!external.applied || external.result.state !== "done" || service.history("ali", ref).length !== 3)
  throw new Error("ESM: the SQLite entry is broken");
console.log("@handijitcom/workflow, /sqlite and /testing: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");
const { migrateDataTables } = require("@handijitcom/data/sqlite");
const { analyzeWorkflow, compileWorkflow, WORKFLOW_TEXTS } = require("@handijitcom/workflow");
const { migrateWorkflowSchema, workflowSchemaVersion } = require("@handijitcom/workflow/sqlite");
const { createGuardTable } = require("@handijitcom/workflow/testing");

const flow = compileWorkflow({
  key: "a.flow", subjectType: "a.item", label: "A", initial: "a",
  states: [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "z", label: "Z", final: true }],
  transitions: [{ key: "go", label: "Git", from: ["a"], to: "b" }],
});
if (analyzeWorkflow(flow).trapped.join() !== "a,b" || WORKFLOW_TEXTS.errors.blocked === "")
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateWorkflowSchema(db);
if (workflowSchemaVersion(db) !== 1 || createGuardTable({ x: () => true }).check("y", {}).length !== 1)
  throw new Error("CJS: the sqlite or testing entry is broken");
console.log("@handijitcom/workflow, /sqlite and /testing: CJS OK");
JS

node esm.mjs
node cjs.cjs
