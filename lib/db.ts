import postgres from "postgres";

const globalForPostgres = globalThis as typeof globalThis & {
  paysplitSql?: ReturnType<typeof postgres>;
};

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const databaseUrl = new URL(process.env.DATABASE_URL);
const isPrismaPostgres = databaseUrl.hostname === "db.prisma.io" || databaseUrl.hostname === "pooled.db.prisma.io";

// Prisma Postgres reserves the direct host for migrations and recommends the
// pooled host for application traffic. The two URLs share credentials.
if (databaseUrl.hostname === "db.prisma.io") {
  databaseUrl.hostname = "pooled.db.prisma.io";
}

export const sql =
  globalForPostgres.paysplitSql ??
  postgres(databaseUrl.toString(), {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    query_timeout: 20,
    ...(isPrismaPostgres ? { prepare: false } : {}),
  });

if (process.env.NODE_ENV !== "production") {
  globalForPostgres.paysplitSql = sql;
}
