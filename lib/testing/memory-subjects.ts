import type {
  SubjectAdapter,
  SubjectStateChange,
  WorkflowSubject,
} from "@handijitcom/workflow";

/** The subjects of one record type in memory, with what the flow asked to write. */
type MemorySubjects = SubjectAdapter & {
  /** Adds or replaces a subject. */
  put: (subject: WorkflowSubject) => void;
  /** Changes a subject's values (a user's edit), moving its version on. */
  edit: (id: string, values: WorkflowSubject["values"]) => void;
  /** Removes a subject (a deleted record reads as none). */
  drop: (id: string) => void;
  /** Every change the flow wrote, in order. */
  readonly writes: readonly SubjectStateChange[];
};

/**
 * An owner's adapter in memory, for tests of a flow without the owner package: `write` refuses
 * a stale version as data's store would (a `TypeError` here, the test's concern) and moves the
 * version on. It is not transactional: a step undone by a later throw stays written here, so a
 * test of the undo uses a SQLite owner table.
 */
const createMemorySubjects = (
  subjects: readonly WorkflowSubject[] = []
): MemorySubjects => {
  const table = new Map<string, WorkflowSubject>(
    subjects.map((subject) => [subject.id, subject])
  );
  const writes: SubjectStateChange[] = [];
  const existing = (id: string): WorkflowSubject => {
    const subject = table.get(id);
    if (subject === undefined)
      throw new TypeError(`createMemorySubjects: no subject "${id}"`);
    return subject;
  };
  return {
    writes,
    read: (id) => table.get(id) ?? null,
    write: (change) => {
      const subject = existing(change.id);
      if (subject.version !== change.version)
        throw new TypeError(
          `createMemorySubjects: "${change.id}" is at version ${String(subject.version)}, not ${String(change.version)}`
        );
      writes.push(change);
      table.set(change.id, {
        ...subject,
        state: change.state,
        stage: change.stage,
        version: subject.version + 1,
      });
    },
    put: (subject) => {
      table.set(subject.id, subject);
    },
    edit: (id, values) => {
      const subject = existing(id);
      table.set(id, { ...subject, values, version: subject.version + 1 });
    },
    drop: (id) => {
      table.delete(id);
    },
  };
};

export type { MemorySubjects };
export { createMemorySubjects };
