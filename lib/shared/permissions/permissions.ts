import { definePermissions } from "@handijitcom/access";
import type { PermissionRegistry } from "@handijitcom/access";

import type { Workflow } from "../../types/workflow";
import { WORKFLOW_TEXTS } from "../texts/workflow.texts";

/** The permission that edits the user's layer, stage sets and status maps. */
const WORKFLOW_MANAGE_PERMISSION = "workflow.manage";

/**
 * The package's own permissions in `@handijitcom/access`'s registry, for an engine to merge with
 * its packages' ones (`mergePermissions`) and hand to the access store and the flow service.
 */
const WORKFLOW_PERMISSIONS: PermissionRegistry =
  /* @__PURE__ */ definePermissions([
    {
      key: WORKFLOW_MANAGE_PERMISSION,
      label: WORKFLOW_TEXTS.permissions.manage,
      group: WORKFLOW_TEXTS.permissions.group,
    },
  ]);

/**
 * Every permission key a compiled flow names, each once, in order: its transitions' and its
 * states' stage moves. The owner package declares these in its registry; the service refuses a
 * flow that names a key the program's registry does not declare.
 */
const workflowPermissionKeys = (workflow: Workflow): string[] => [
  ...new Set([
    ...workflow.transitions.flatMap((transition) => transition.permissions),
    ...workflow.states.flatMap((state) => state.stagePermissions),
  ]),
];

export {
  WORKFLOW_MANAGE_PERMISSION,
  WORKFLOW_PERMISSIONS,
  workflowPermissionKeys,
};
