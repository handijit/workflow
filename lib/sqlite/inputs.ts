import { isId, isInstant } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import {
  isItemKey,
  isSourceKey,
  isTypeKey,
  WorkflowError,
} from "@handijitcom/workflow";
import type { SubjectRef, WorkflowTexts } from "@handijitcom/workflow";

const REASON_MAX = 1000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads a page's input, collecting the problems; `done` throws them as `INVALID_INPUT`. */
type InputReader = {
  input: Record<string, unknown>;
  issue: (field: string, message: string) => void;
  /** Throws the collected problems, if any. */
  done: () => void;
  /** A required record type (`workorder.work_order`). */
  dotted: (field: string) => string;
  /** A required flow key (`workorder.workshop`). */
  workflow: (field: string) => string;
  /** A required state, transition or stage key. */
  key: (field: string) => string;
  /** An optional state, transition or stage key; null when left out or null. */
  optionalKey: (field: string) => string | null | undefined;
  /** A required record id (UUIDv7). */
  id: (field: string) => string;
  /** An optional id, for a save that may be an insert. */
  optionalId: (field: string) => string | undefined;
  /** An optional optimistic lock. */
  version: (field: string) => number | undefined;
  /** A required optimistic lock. */
  requiredVersion: (field: string) => number;
  /** Optional text, trimmed, at most `max` characters. */
  text: (field: string, max?: number) => string;
  /** An external source (`cargo.yurtici`). */
  source: (field: string) => string;
  /** An optional instant. */
  instant: (field: string) => string | undefined;
};

/** A reader over a page's input; a value that is not an object is refused at once. */
const readInput = (raw: unknown, texts: WorkflowTexts): InputReader => {
  const issues: FieldIssue[] = [];
  const fail = (): never => {
    throw new WorkflowError(texts.errors.invalidInput, "INVALID", {
      fields: issues,
      details: { reason: "invalidInput" },
    });
  };
  if (!isRecord(raw)) {
    issues.push({ field: "", message: texts.issues.notObject });
    return fail();
  }
  const input = raw;
  const issue = (field: string, message: string): void => {
    issues.push({ field, message });
  };
  const version = (field: string): number | undefined => {
    const value = input[field];
    if (value === undefined) return undefined;
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1)
      return value;
    issue(field, texts.issues.order);
    return undefined;
  };
  return {
    input,
    issue,
    done: () => {
      if (issues.length > 0) fail();
    },
    dotted: (field) => {
      const value = input[field];
      if (isTypeKey(value)) return value;
      issue(field, texts.issues.subjectType);
      return "";
    },
    workflow: (field) => {
      const value = input[field];
      if (isTypeKey(value)) return value;
      issue(field, texts.issues.workflowKey);
      return "";
    },
    key: (field) => {
      const value = input[field];
      if (isItemKey(value)) return value;
      issue(field, texts.issues.key);
      return "";
    },
    optionalKey: (field) => {
      const value = input[field];
      if (value === undefined || value === null) return value;
      if (isItemKey(value)) return value;
      issue(field, texts.issues.key);
      return undefined;
    },
    id: (field) => {
      const value = input[field];
      if (isId(value)) return value;
      issue(field, texts.issues.required);
      return "";
    },
    optionalId: (field) => {
      const value = input[field];
      if (value === undefined) return undefined;
      if (isId(value)) return value;
      issue(field, texts.issues.required);
      return undefined;
    },
    version,
    requiredVersion: (field) => {
      if (input[field] === undefined) {
        issue(field, texts.issues.required);
        return 0;
      }
      return version(field) ?? 0;
    },
    text: (field, max = REASON_MAX) => {
      const value = input[field];
      if (value === undefined || value === null) return "";
      if (typeof value === "string" && value.trim().length <= max)
        return value.trim();
      issue(field, texts.issues.tooLong(max));
      return "";
    },
    source: (field) => {
      const value = input[field];
      if (isSourceKey(value)) return value;
      issue(field, texts.issues.source);
      return "";
    },
    instant: (field) => {
      const value = input[field];
      if (value === undefined) return undefined;
      if (isInstant(value)) return value;
      issue(field, texts.issues.required);
      return undefined;
    },
  };
};

/** The subject an input names. */
const subjectRefOf = (reader: InputReader): SubjectRef => ({
  subjectType: reader.dotted("subjectType"),
  subjectId: reader.id("subjectId"),
});

export type { InputReader };
export { isRecord, readInput, subjectRefOf };
