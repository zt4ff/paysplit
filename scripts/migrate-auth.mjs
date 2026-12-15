import postgres from "postgres";
import { readFile, readdir } from "node:fs/promises";

const migrationsConnectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!migrationsConnectionString) {
  throw new Error("DIRECT_URL or DATABASE_URL is required in .env");
}

const migrationsUrl = new URL("../db/migrations/", import.meta.url);
const migrations = (await readdir(migrationsUrl)).filter((name) => name.endsWith(".sql")).sort();
const sql = postgres(migrationsConnectionString, { max: 1, connect_timeout: 10 });

try {
  for (const file of migrations) {
    const migration = await readFile(new URL(file, migrationsUrl), "utf8");
    // Split on semicolons, but keep $$-quoted function bodies and -- comments intact.
    const statements = (migration.match(/(?:\$\$[\s\S]*?\$\$|--[^\n]*|[^;$-]|[$-])+/g) ?? []).map((statement) => statement.trim()).filter(Boolean);
    await sql.begin(async (transaction) => {
      for (const statement of statements) {
        await transaction.unsafe(statement);
      }
    });
  }
  console.log(`Applied ${migrations.length} PaySplit database migrations.`);
} finally {
  await sql.end();
}
