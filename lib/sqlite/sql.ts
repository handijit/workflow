import type {
  SqlConnection,
  SqlStatement,
  SqlValue,
} from "@handijitcom/data/sqlite";

/**
 * Typed reads over the host's connection, each statement prepared once. Writes go through
 * `@handijitcom/data`'s record store, never through these.
 */
type Sql = {
  get: <T>(sql: string, ...params: SqlValue[]) => T | undefined;
  all: <T>(sql: string, ...params: SqlValue[]) => T[];
};

/** The read helpers over `db`. */
const createSql = (db: SqlConnection): Sql => {
  const cache = new Map<string, SqlStatement>();
  const prepare = (text: string): SqlStatement => {
    let statement = cache.get(text);
    if (statement === undefined) {
      statement = db.prepare(text);
      cache.set(text, statement);
    }
    return statement;
  };
  return {
    get: <T>(text: string, ...params: SqlValue[]) =>
      prepare(text).get(...params) as T | undefined,
    all: <T>(text: string, ...params: SqlValue[]) =>
      prepare(text).all(...params) as T[],
  };
};

export type { Sql };
export { createSql };
