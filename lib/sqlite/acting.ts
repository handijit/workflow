import { createJournal } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

/** The host's data context with the journal naming the service's actor. */
type Acting = {
  /** The context the module's stores write through. */
  context: DataContext;
  /**
   * Runs `work` in one transaction (the host's, nested when one is open) with `actorId` as the
   * journal's actor: the user the call is for, whom the host's context may not know; null for
   * the system.
   */
  as: <T>(actorId: string | null, work: () => T) => T;
};

/**
 * Wraps the host's context so the journal names the user each call is for (data contract
 * §9.2's `actor_user_id`): the service takes the acting user with every call, and a host's
 * context names one signed-in user at most. Every write of the service runs inside `as`. The
 * work is synchronous SQLite, so no other call can run between setting the actor and writing.
 */
const createActing = (data: DataContext): Acting => {
  let current: string | null = null;
  const actor = (): string | null => current;
  const context: DataContext = {
    ...data,
    actor,
    journal: createJournal(data.db, {
      now: data.now,
      nodeId: data.nodeId,
      actor,
    }),
  };
  return {
    context,
    as: (actorId, work) => {
      const outer = current;
      current = actorId;
      try {
        return data.transaction(work);
      } finally {
        current = outer;
      }
    },
  };
};

export type { Acting };
export { createActing };
