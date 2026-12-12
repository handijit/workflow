import type { JsonValue } from "@handijitcom/data";

import type { JsonObject, ReasonRule, Tone } from "../../types/workflow";

/** A state, transition or stage key: what records and ledger rows keep. */
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
/**
 * A flow key or a record type, `<short name>.<name>` (data contract §3.2's `party.account`),
 * at most 64 characters: what the ledger's polymorphic `subject_type` keeps.
 */
const DOTTED = /^(?=.{3,64}$)[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+$/;
/** An extension's source or an external source: `user`, `paket.lastik`, `cargo.yurtici`. */
const SOURCE = /^(?=.{1,64}$)[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
/**
 * A stage set key: a record type names it. Looser than a state key, since a sync collision
 * renames a key to `<key>-<node>` (data contract §11.5, data's `collisionKey`).
 */
const STAGE_SET_KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** A subject's field name, as the owner's values name it. */
const FIELD = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/;
/**
 * A requirement or action key of the host: no white space. Permission keys follow
 * `@handijitcom/access`'s own form (`isPermissionKey`).
 */
const HOST_KEY = /^\S{1,128}$/;

const TONES: ReadonlySet<string> = new Set<Tone>([
  "neutral",
  "info",
  "progress",
  "success",
  "warning",
  "danger",
]);
const REASONS: readonly ReasonRule[] = ["none", "optional", "required"];

const isItemKey = (value: unknown): value is string =>
  typeof value === "string" && KEY.test(value);
const isTypeKey = (value: unknown): value is string =>
  typeof value === "string" && DOTTED.test(value);
const isSourceKey = (value: unknown): value is string =>
  typeof value === "string" && SOURCE.test(value);
const isStageSetKey = (value: unknown): value is string =>
  typeof value === "string" && STAGE_SET_KEY.test(value);
const isFieldName = (value: unknown): value is string =>
  typeof value === "string" && FIELD.test(value);
const isHostKey = (value: unknown): value is string =>
  typeof value === "string" && HOST_KEY.test(value);
const isTone = (value: unknown): value is Tone =>
  typeof value === "string" && TONES.has(value);
const isReasonRule = (value: unknown): value is ReasonRule =>
  typeof value === "string" && (REASONS as readonly string[]).includes(value);
/** How strict a reason rule is: `none` < `optional` < `required`. */
const reasonRank = (rule: ReasonRule): number => REASONS.indexOf(rule);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/** Whether a value is JSON as the ledger keeps it: no `NaN`, no class instances, no cycles. */
const isJsonValue = (
  value: unknown,
  seen: Set<unknown> = new Set()
): boolean => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  const fine = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, seen))
    : isRecord(value) &&
      Object.values(value).every((item) => isJsonValue(item, seen));
  seen.delete(value);
  return fine;
};

/** Whether a value is a JSON object (an action's params, a stage's attributes). */
const isJsonObject = (value: unknown): value is JsonObject =>
  isRecord(value) && isJsonValue(value);

/** Text with its ends trimmed, or null when it is not text. */
const trimmed = (value: unknown): string | null =>
  typeof value === "string" ? value.trim() : null;

/** Whether a value counts as empty for a required field: nothing, blank text, an empty list. */
const isBlank = (value: JsonValue | undefined): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

export {
  isBlank,
  isTypeKey,
  isFieldName,
  isHostKey,
  isJsonObject,
  isJsonValue,
  isItemKey,
  isReasonRule,
  isRecord,
  isSourceKey,
  isStageSetKey,
  isTone,
  reasonRank,
  trimmed,
};
