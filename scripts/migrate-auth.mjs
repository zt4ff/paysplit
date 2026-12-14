import postgres from "postgres";
import { readFile } from "node:fs/promises";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required in .env");
}

const migration = await readFile(new URL("../db/migrations/001_auth.sql", import.meta.url), "utf8");
const statements = migration.split(";").map((statement) => statement.trim()).filter(Boolean);
const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 10 });

try {
  for (const statement of statements) {
    await sql.unsafe(statement);
  }
  console.log("PaySplit auth tables are ready.");
} finally {
  await sql.end();
}
