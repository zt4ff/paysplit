import postgres from "postgres";

const globalForPostgres = globalThis as typeof globalThis & {
  paysplitSql?: ReturnType<typeof postgres>;
};

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

export const sql =
  globalForPostgres.paysplitSql ??
  postgres(process.env.DATABASE_URL, {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPostgres.paysplitSql = sql;
}
