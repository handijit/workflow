import { isPermissionKey } from "@handijitcom/access";
import { uniqueKey } from "@handijitcom/data";

import type {
  JsonObject,
  ReasonRule,
  Tone,
  WorkflowAction,
  WorkflowExternalTarget,
  WorkflowRequirement,
} from "../../types/workflow";
import {
  isFieldName,
  isHostKey,
  isJsonObject,
  isItemKey,
  isReasonRule,
  isRecord,
  isSourceKey,
  isStageSetKey,
  isTone,
  trimmed,
} from "../validate/keys";
import type {
  Checker,
  Draft,
  StageSetDraft,
  StateDraft,
  TransitionDraft,
} from "./draft";
import { EMPTY } from "./draft";

const LABEL_MAX = 120;
const DESCRIPTION_MAX = 500;
const MESSAGE_MAX = 300;
const GUARD_MAX = 2000;
const CODE_MAX = 64;

/** Reports every own key of `value` outside `allowed`. */
const onlyKeys = (
  check: Checker,
  path: string,
  value: Record<string, unknown>,
  allowed: readonly string[]
): void => {
  for (const name of Object.keys(value))
    if (!allowed.includes(name))
      check.issue(join(path, name), check.texts.issues.unknownField(name));
};

const join = (path: string, name: string): string =>
  path === "" ? name : `${path}.${name}`;
const at = (path: string, index: number): string => `${path}[${String(index)}]`;

/** A label: trimmed text of 1 to 120 characters, or null after reporting it. */
const label = (check: Checker, path: string, value: unknown): string | null => {
  const text = trimmed(value);
  if (text === null || text === "" || text.length > LABEL_MAX) {
    check.issue(path, check.texts.issues.label);
    return null;
  }
  return text;
};

/** Optional trimmed text of at most `max` characters; "" when left out. */
const optionalText = (
  check: Checker,
  path: string,
  value: unknown,
  max: number
): string => {
  if (value === undefined) return "";
  const text = trimmed(value);
  if (text === null || text.length > max) {
    check.issue(path, check.texts.issues.tooLong(max));
    return "";
  }
  return text;
};

const optionalOrder = (
  check: Checker,
  path: string,
  value: unknown
): number | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    check.issue(path, check.texts.issues.order);
    return undefined;
  }
  return value;
};

const optionalTone = (
  check: Checker,
  path: string,
  value: unknown
): Tone | undefined => {
  if (value === undefined) return undefined;
  if (!isTone(value)) {
    check.issue(path, check.texts.issues.tone);
    return undefined;
  }
  return value;
};

const optionalReason = (
  check: Checker,
  path: string,
  value: unknown
): ReasonRule | undefined => {
  if (value === undefined) return undefined;
  if (!isReasonRule(value)) {
    check.issue(path, check.texts.issues.reason);
    return undefined;
  }
  return value;
};

/** A list, or null after reporting it; an absent list is empty. */
const list = (
  check: Checker,
  path: string,
  value: unknown
): readonly unknown[] | null => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    check.issue(path, check.texts.issues.notList);
    return null;
  }
  return value;
};

/** An object, or null after reporting it; an absent object is empty. */
const object = (
  check: Checker,
  path: string,
  value: unknown
): Record<string, unknown> | null => {
  if (value === undefined) return {};
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  return value;
};

/** Distinct items that pass `isValid`; each other one is reported. */
const keyList = (
  check: Checker,
  path: string,
  value: unknown,
  isValid: (item: unknown) => item is string,
  message: string
): string[] => {
  const items = list(check, path, value) ?? [];
  const out: string[] = [];
  items.forEach((item, index) => {
    if (!isValid(item)) check.issue(at(path, index), message);
    else if (out.includes(item))
      check.issue(at(path, index), check.texts.issues.duplicate(item));
    else out.push(item);
  });
  return out;
};

/** A state key that names a state of the draft, or null after reporting it. */
const stateRef = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): string | null => {
  if (typeof value !== "string" || value === "") {
    check.issue(path, check.texts.issues.required);
    return null;
  }
  if (!draft.states.has(value)) {
    check.issue(path, check.texts.issues.unknownState(value));
    return null;
  }
  return value;
};

/**
 * Distinct permission keys in `@handijitcom/access`'s form, each one the program's registry
 * declares when the compile was given its keys; every other one is reported.
 */
const parsePermissions = (
  check: Checker,
  path: string,
  value: unknown
): string[] => {
  const known = check.options.permissions;
  const keys = keyList(
    check,
    path,
    value,
    isPermissionKey,
    check.texts.issues.permissionKey
  );
  if (known === undefined) return keys;
  return keys.filter((key) => {
    if (known.includes(key)) return true;
    check.issue(
      at(path, (value as readonly unknown[]).indexOf(key)),
      check.texts.issues.unknownPermission(key)
    );
    return false;
  });
};

const STATE_KEYS = [
  "key",
  "label",
  "final",
  "tone",
  "order",
  "description",
  "stagePermissions",
];

/** A state a layer adds, or null after reporting its problems. */
const parseState = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  source: string
): StateDraft | null => {
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, path, value, STATE_KEYS);
  let key: string | null = null;
  if (!isItemKey(value.key))
    check.issue(join(path, "key"), check.texts.issues.key);
  else if (draft.states.has(value.key))
    check.issue(join(path, "key"), check.texts.issues.taken(value.key));
  else key = value.key;
  const name = label(check, join(path, "label"), value.label);
  if (value.final !== undefined && typeof value.final !== "boolean")
    check.issue(join(path, "final"), check.texts.issues.boolean);
  const tone = optionalTone(check, join(path, "tone"), value.tone);
  const order = optionalOrder(check, join(path, "order"), value.order);
  const description = optionalText(
    check,
    join(path, "description"),
    value.description,
    DESCRIPTION_MAX
  );
  const stagePermissions = parsePermissions(
    check,
    join(path, "stagePermissions"),
    value.stagePermissions
  );
  if (key === null || name === null) return null;
  const seq = draft.seq++;
  return {
    key,
    label: name,
    final: value.final === true,
    tone: tone ?? "neutral",
    order: order ?? seq,
    description,
    stagePermissions,
    source,
    seq,
  };
};

/** A guard expression, checked by the host's evaluator when it can. */
const parseGuard = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): string | null => {
  const text = trimmed(value);
  if (text === null || text === "" || text.length > GUARD_MAX) {
    check.issue(path, check.texts.issues.guard);
    return null;
  }
  const { guards } = check.options;
  if (guards === null) {
    check.issue(path, check.texts.issues.guardsUnavailable);
    return null;
  }
  const problems =
    guards?.check?.(text, {
      subjectType: draft.subjectType,
      workflow: draft.key,
      fields: Object.keys(draft.fields),
    }) ?? [];
  for (const problem of problems) check.issue(path, problem);
  return problems.length === 0 ? text : null;
};

const REQUIREMENT_KEYS = ["key", "params", "message"];

/** A requirement list; each item checked against the host's keys when they are given. */
const parseRequirements = (
  check: Checker,
  path: string,
  value: unknown
): WorkflowRequirement[] => {
  const known = check.options.requirements;
  const out: WorkflowRequirement[] = [];
  (list(check, path, value) ?? []).forEach((item, index) => {
    const itemPath = at(path, index);
    if (!isRecord(item)) {
      check.issue(itemPath, check.texts.issues.notObject);
      return;
    }
    onlyKeys(check, itemPath, item, REQUIREMENT_KEYS);
    let fine = true;
    if (!isHostKey(item.key)) {
      check.issue(join(itemPath, "key"), check.texts.issues.hostKey);
      fine = false;
    } else if (known !== undefined && !known.includes(item.key)) {
      check.issue(
        join(itemPath, "key"),
        check.texts.issues.unknownRequirement(item.key)
      );
      fine = false;
    }
    const params = parseParams(check, join(itemPath, "params"), item.params);
    const message = optionalText(
      check,
      join(itemPath, "message"),
      item.message,
      MESSAGE_MAX
    );
    if (fine && params !== null)
      out.push({
        key: item.key as string,
        params,
        message: message === "" ? null : message,
      });
  });
  return out;
};

const parseParams = (
  check: Checker,
  path: string,
  value: unknown
): JsonObject | null => {
  if (value === undefined) return EMPTY;
  if (!isJsonObject(value)) {
    check.issue(path, check.texts.issues.json);
    return null;
  }
  return value;
};

const ACTION_KEYS = ["key", "params"];

/** An action list: keys, or keys with params; checked against the host's keys when given. */
const parseActions = (
  check: Checker,
  path: string,
  value: unknown
): WorkflowAction[] => {
  const known = check.options.actions;
  const out: WorkflowAction[] = [];
  (list(check, path, value) ?? []).forEach((item, index) => {
    const itemPath = at(path, index);
    const ref = typeof item === "string" ? { key: item } : item;
    if (!isRecord(ref)) {
      check.issue(itemPath, check.texts.issues.notObject);
      return;
    }
    if (typeof item !== "string") onlyKeys(check, itemPath, ref, ACTION_KEYS);
    const keyPath = typeof item === "string" ? itemPath : join(itemPath, "key");
    let fine = true;
    if (!isHostKey(ref.key)) {
      check.issue(keyPath, check.texts.issues.hostKey);
      fine = false;
    } else if (known !== undefined && !known.includes(ref.key)) {
      check.issue(keyPath, check.texts.issues.unknownAction(ref.key));
      fine = false;
    }
    const params = parseParams(check, join(itemPath, "params"), ref.params);
    if (fine && params !== null) out.push({ key: ref.key as string, params });
  });
  return out;
};

/** The `from` list of a transition, each state known and not `to`. */
const parseFrom = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  to: string | null
): string[] => {
  const items = list(check, path, value) ?? [];
  const out: string[] = [];
  items.forEach((item, index) => {
    const state = stateRef(check, at(path, index), item, draft);
    if (state === null) return;
    if (out.includes(state))
      check.issue(at(path, index), check.texts.issues.duplicate(state));
    else if (state === to)
      check.issue(at(path, index), check.texts.issues.fromIncludesTo);
    else out.push(state);
  });
  return out;
};

const TRANSITION_KEYS = [
  "key",
  "label",
  "from",
  "to",
  "guard",
  "guardMessage",
  "requiredFields",
  "requires",
  "permissions",
  "reason",
  "actions",
  "order",
  "tone",
];

/** A transition a layer adds, or null after reporting its problems. */
const parseTransition = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  source: string
): TransitionDraft | null => {
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, path, value, TRANSITION_KEYS);
  let key: string | null = null;
  if (!isItemKey(value.key))
    check.issue(join(path, "key"), check.texts.issues.key);
  else if (draft.transitions.has(value.key))
    check.issue(join(path, "key"), check.texts.issues.taken(value.key));
  else key = value.key;
  const name = label(check, join(path, "label"), value.label);
  const to = stateRef(check, join(path, "to"), value.to, draft);
  const fromAny = value.from === "any";
  const from = fromAny
    ? []
    : parseFrom(check, join(path, "from"), value.from, draft, to);
  if (!fromAny && Array.isArray(value.from) && value.from.length === 0)
    check.issue(join(path, "from"), check.texts.issues.fromEmpty);
  if (value.from === undefined)
    check.issue(join(path, "from"), check.texts.issues.required);
  const guard =
    value.guard === undefined
      ? undefined
      : parseGuard(check, join(path, "guard"), value.guard, draft);
  const guardMessage = optionalText(
    check,
    join(path, "guardMessage"),
    value.guardMessage,
    MESSAGE_MAX
  );
  const requiredFields = keyList(
    check,
    join(path, "requiredFields"),
    value.requiredFields,
    isFieldName,
    check.texts.issues.fieldName
  );
  const requires = parseRequirements(
    check,
    join(path, "requires"),
    value.requires
  );
  const permissions = parsePermissions(
    check,
    join(path, "permissions"),
    value.permissions
  );
  const reason = optionalReason(check, join(path, "reason"), value.reason);
  const actions = parseActions(check, join(path, "actions"), value.actions);
  const order = optionalOrder(check, join(path, "order"), value.order);
  const tone = optionalTone(check, join(path, "tone"), value.tone);
  if (key === null || name === null || to === null || guard === null)
    return null;
  const seq = draft.seq++;
  return {
    key,
    label: name,
    from,
    fromAny,
    to,
    guards:
      guard === undefined
        ? []
        : [
            {
              expression: guard,
              message: guardMessage === "" ? null : guardMessage,
              source,
            },
          ],
    requiredFields,
    requires,
    permissions,
    reason: reason ?? "none",
    actions,
    order: order ?? seq,
    tone: tone ?? null,
    source,
    seq,
  };
};

const STAGE_SET_KEYS = ["key", "label", "stages"];
const STAGE_KEYS = [
  "key",
  "label",
  "state",
  "order",
  "expectedMinutes",
  "attributes",
];

/** A stage set a layer adds (or the user keeps), or null after reporting its problems. */
const parseStageSet = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft,
  source: string
): StageSetDraft | null => {
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, path, value, STAGE_SET_KEYS);
  let key: string | null = null;
  if (!isStageSetKey(value.key))
    check.issue(join(path, "key"), check.texts.issues.stageSetKey);
  else if (draft.stageSets.has(value.key))
    check.issue(join(path, "key"), check.texts.issues.taken(value.key));
  else key = value.key;
  const name = label(check, join(path, "label"), value.label);
  const items = list(check, join(path, "stages"), value.stages);
  if (items !== null && items.length === 0)
    check.issue(join(path, "stages"), check.texts.issues.stagesEmpty);
  const stages: StageSetDraft["stages"] = [];
  let fine = items !== null;
  (items ?? []).forEach((item, index) => {
    const stage = parseStage(
      check,
      at(join(path, "stages"), index),
      item,
      draft
    );
    if (stage === null) fine = false;
    else if (stages.some((each) => each.key === stage.key)) {
      check.issue(
        join(at(join(path, "stages"), index), "key"),
        check.texts.issues.duplicate(stage.key)
      );
      fine = false;
    } else stages.push({ ...stage, seq: index });
  });
  if (key === null || name === null || !fine || stages.length === 0)
    return null;
  return { key, label: name, stages, source };
};

const parseStage = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): {
  key: string;
  label: string;
  state: string;
  order: number;
  expectedMinutes: number | null;
  attributes: JsonObject;
} | null => {
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, path, value, STAGE_KEYS);
  const key = isItemKey(value.key) ? value.key : null;
  if (key === null) check.issue(join(path, "key"), check.texts.issues.key);
  const name = label(check, join(path, "label"), value.label);
  const state = stateRef(check, join(path, "state"), value.state, draft);
  const order = optionalOrder(check, join(path, "order"), value.order);
  const minutes = value.expectedMinutes;
  const minutesFine =
    minutes === undefined ||
    minutes === null ||
    (typeof minutes === "number" &&
      Number.isSafeInteger(minutes) &&
      minutes >= 0);
  if (!minutesFine)
    check.issue(join(path, "expectedMinutes"), check.texts.issues.minutes);
  const attributes = parseParams(
    check,
    join(path, "attributes"),
    value.attributes
  );
  if (
    key === null ||
    name === null ||
    state === null ||
    !minutesFine ||
    attributes === null
  )
    return null;
  return {
    key,
    label: name,
    state,
    order: order ?? 0,
    expectedMinutes: typeof minutes === "number" ? minutes : null,
    attributes,
  };
};

const TARGET_KEYS = ["state", "stage"];

/** External codes a layer maps, laid over the draft's. */
const parseExternalCodes = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): void => {
  const sources = object(check, path, value) ?? {};
  for (const [source, codes] of Object.entries(sources)) {
    const sourcePath = join(path, source);
    if (!isSourceKey(source)) {
      check.issue(sourcePath, check.texts.issues.source);
      continue;
    }
    const entries = object(check, sourcePath, codes) ?? {};
    const seen = new Set<string>();
    const mapped = new Map<string, WorkflowExternalTarget>();
    for (const [code, target] of Object.entries(entries)) {
      const codePath = join(sourcePath, code);
      const text = code.trim();
      if (text === "" || text.length > CODE_MAX || text !== code) {
        check.issue(codePath, check.texts.issues.externalCode);
        continue;
      }
      const folded = uniqueKey(code);
      if (seen.has(folded)) {
        check.issue(codePath, check.texts.issues.duplicate(code));
        continue;
      }
      seen.add(folded);
      const parsed = parseTarget(check, codePath, target, draft);
      if (parsed !== null) mapped.set(code, parsed);
    }
    const into = draft.externalCodes.get(source) ?? new Map();
    for (const [code, target] of mapped) {
      // A code an earlier layer mapped is mapped again, whatever its letter case.
      const folded = uniqueKey(code);
      for (const existing of [...into.keys()])
        if (uniqueKey(existing) === folded) into.delete(existing);
      into.set(code, target);
    }
    draft.externalCodes.set(source, into);
  }
};

const parseTarget = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): WorkflowExternalTarget | null => {
  if (typeof value === "string") {
    const state = stateRef(check, path, value, draft);
    return state === null ? null : { state, stage: null };
  }
  if (!isRecord(value)) {
    check.issue(path, check.texts.issues.notObject);
    return null;
  }
  onlyKeys(check, path, value, TARGET_KEYS);
  const state = stateRef(check, join(path, "state"), value.state, draft);
  if (state === null) return null;
  const stage = value.stage ?? null;
  if (stage === null) return { state, stage: null };
  const known =
    typeof stage === "string" &&
    [...draft.stageSets.values()].some((set) =>
      set.stages.some((each) => each.key === stage && each.state === state)
    );
  if (!known) {
    check.issue(
      join(path, "stage"),
      check.texts.issues.unknownStage(String(stage))
    );
    return null;
  }
  return { state, stage: stage as string };
};

/** Field names and their labels a layer adds. */
const parseFields = (
  check: Checker,
  path: string,
  value: unknown,
  draft: Draft
): void => {
  const fields = object(check, path, value) ?? {};
  for (const [field, text] of Object.entries(fields)) {
    if (!isFieldName(field)) {
      check.issue(join(path, field), check.texts.issues.fieldName);
      continue;
    }
    const name = label(check, join(path, field), text);
    if (name !== null) draft.fields[field] = name;
  }
};

export {
  at,
  join,
  keyList,
  label,
  list,
  object,
  onlyKeys,
  optionalOrder,
  optionalReason,
  optionalText,
  optionalTone,
  parseActions,
  parseExternalCodes,
  parseFields,
  parseFrom,
  parseGuard,
  parsePermissions,
  parseRequirements,
  parseStageSet,
  parseState,
  parseTransition,
  MESSAGE_MAX,
  DESCRIPTION_MAX,
};
