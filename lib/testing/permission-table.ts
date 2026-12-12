import type { PermissionCheck } from "@handijitcom/workflow";

/** A permission check over a table of grants, changeable during a test. */
type PermissionTable = PermissionCheck & {
  grant: (userId: string, ...permissions: string[]) => void;
  revoke: (userId: string, ...permissions: string[]) => void;
};

/**
 * A stand-in for `@handijitcom/access`'s permission check in tests: each user's permission keys,
 * `*` for every one.
 */
const createPermissionTable = (
  grants: Readonly<Record<string, readonly string[]>> = {}
): PermissionTable => {
  const table = new Map<string, Set<string>>(
    Object.entries(grants).map(([user, keys]) => [user, new Set(keys)])
  );
  const keysOf = (userId: string): Set<string> => {
    let keys = table.get(userId);
    if (keys === undefined) {
      keys = new Set();
      table.set(userId, keys);
    }
    return keys;
  };
  return {
    has: (userId, permission) => {
      const keys = table.get(userId);
      return keys !== undefined && (keys.has("*") || keys.has(permission));
    },
    grant: (userId, ...permissions) => {
      for (const permission of permissions) keysOf(userId).add(permission);
    },
    revoke: (userId, ...permissions) => {
      for (const permission of permissions) keysOf(userId).delete(permission);
    },
  };
};

export type { PermissionTable };
export { createPermissionTable };
