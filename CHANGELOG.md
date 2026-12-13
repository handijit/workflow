# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-13

### Added

- `WORKFLOW_MODULE` from `/sqlite`: the module (`workflow`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/workflow` 0.1.1, unpublished
and used by no program, so the owner's decisions of 12 December 2026 are taken here instead of in
a later major: English names, the shared refusal codes and one schema step. The three entries are
the same (`@handijitcom/workflow`, `/sqlite`, `/testing`). An archive build (on its old peers) and
this one were run side by side on 4,000 random flows with their layers, evaluations, stage and
external code lookups and 60 random SQLite scenarios of 40 service calls each (13,653 calls,
refusals compared by their new code and reason); they differ nowhere but in the two fixes below.
[The README's migration table](./README.md#migrating-from-handijitworkflow) lists each change.

### Changed

- **Renamed** to `@handijitcom/workflow`; peers `@handijitcom/data` ^2.1, `@handijitcom/access`
  ^1.0 and `@handijitcom/formula` ^1.0.
- **Every refusal is a shared code** (ORTAK §10) with `details.reason` naming it: `INVALID`,
  `NOT_FOUND`, `CONFLICT`, `WRONG_STATUS`, `FORBIDDEN`, `BLOCKED` replace the package's 19 codes
  (`WORKFLOW_REFUSAL_CODES` maps each reason to its code; `WorkflowRefusal` is the reason type).
  `WORKFLOW_TEXTS.errors` is keyed by the reason (`notFromState` for `NOT_FROM_STATE` …). The
  sentences are the same.
- `WORKFLOW_SCHEMA_V1_SQL` → `WORKFLOW_SCHEMA_SQL`, with `WORKFLOW_SCHEMA_STEPS`: the tables in one
  step (`WORKFLOW_SCHEMA_VERSION` 1).
- The table declarations drop the old Turkish specification names (`specName`); the examples,
  fixtures and texts use English record types (`workorder.work_order`).

### Added

- `isJsonObject`: whether a value is a JSON object as the ledger keeps it.

### Fixed

- Ledger `details` (`start`, `applyExternal`) that are not a JSON object are refused as `INVALID`
  on `details`: a `Date` was stored as its text, and `NaN` or a cycle threw a bare `TypeError`.
- Saving a status code map by the id of another flow's map is refused as `NOT_FOUND`; it moved
  the map into the flow named.

### Removed

- The `contract` script (`program-tools verify contract`) and the test report file it read.

[Unreleased]: https://github.com/handijit/workflow/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/handijit/workflow/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/handijit/workflow/releases/tag/v1.0.0
