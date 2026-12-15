import { createHash } from "node:crypto";
import postgres from "postgres";

const globalForPostgres = globalThis as typeof globalThis & {
  paysplitDatabase?: { key: string; sql: ReturnType<typeof postgres> };
};

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const databaseUrl = new URL(process.env.DATABASE_URL);

// Prisma Postgres reserves the direct host for migrations and recommends the
// pooled host for application traffic. The two URLs share credentials.
if (databaseUrl.hostname.toLowerCase() === "db.prisma.io") {
  databaseUrl.hostname = "pooled.db.prisma.io";
}

// postgres gives the last host query parameter precedence over the URL authority.
const hostOverride = databaseUrl.searchParams.getAll("host").at(-1);
const hosts = (hostOverride || databaseUrl.hostname).split(",");
const isPrismaPostgres = hosts.some((host) => /^(pooled\.)?db\.prisma\.io(?::\d+)?$/i.test(host));
if (hostOverride && hosts.some((host) => /^db\.prisma\.io(?::\d+)?$/i.test(host))) {
  databaseUrl.searchParams.set("host", hosts.map((host) => host.replace(/^db\.prisma\.io(?=:|$)/i, "pooled.db.prisma.io")).join(","));
}

const connectionString = databaseUrl.toString();
const options = {
  max: 5,
  idle_timeout: 20,
  connect_timeout: 10,
  query_timeout: 20,
  ...(isPrismaPostgres ? { prepare: false } : {}),
};
const key = createHash("sha256").update(JSON.stringify([connectionString, options])).digest("hex");
const cached = globalForPostgres.paysplitDatabase;

export const sql = cached?.key === key ? cached.sql : postgres(connectionString, options);

if (process.env.NODE_ENV !== "production") {
  globalForPostgres.paysplitDatabase = { key, sql };
}
