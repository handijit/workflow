// Stand-ins for a program's or a package's tests of a flow: a guard table, owner subjects in
// memory, a permission table. The list below IS the entry's public contract; this file holds no
// logic.
export { createGuardTable } from "./testing/guard-table";
export type {
  GuardFunction,
  GuardTable,
  GuardTableOptions,
} from "./testing/guard-table";
export { createMemorySubjects } from "./testing/memory-subjects";
export type { MemorySubjects } from "./testing/memory-subjects";
export { createPermissionTable } from "./testing/permission-table";
export type { PermissionTable } from "./testing/permission-table";
