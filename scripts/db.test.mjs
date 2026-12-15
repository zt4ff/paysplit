import assert from "node:assert/strict";
import test from "node:test";

test("setup runtime reloads use the pool resolved from current database settings", async () => {
  process.env.NODE_ENV = "development";
  process.env.DATABASE_URL = "postgres://example.invalid/paysplit";
  const { sql: original } = await import("../lib/db.ts?original");

  process.env.DIRECT_URL = "postgres://db.prisma.io/paysplit";
  process.env.DATABASE_URL = "postgres://db.prisma.io/paysplit?sslmode=require";
  const { sql: mapped } = await import("../lib/db.ts?mapped");
  assert.notEqual(mapped, original);
  assert.deepEqual(mapped.options.host, ["pooled.db.prisma.io"]);
  assert.equal(mapped.options.prepare, false);
  assert.equal(mapped.options.ssl, "require");
  assert.equal(mapped.options.query_timeout, 20);

  process.env.DATABASE_URL = "postgres://pooled.db.prisma.io/paysplit?sslmode=require";
  const { sql: pooled } = await import("../lib/db.ts?pooled");
  assert.equal(pooled, mapped);

  process.env.DATABASE_URL = "postgres://pooled.db.prisma.io/other?sslmode=require";
  const { sql: changedDatabase } = await import("../lib/db.ts?changed");
  assert.notEqual(changedDatabase, mapped);
});

test("runtime maps a Prisma direct host supplied as a driver host override", async () => {
  process.env.DATABASE_URL = "postgres://example.invalid/paysplit?host=ignored.invalid&host=DB.PRISMA.IO:5433&sslmode=require";
  const { sql } = await import("../lib/db.ts?host-override");
  assert.deepEqual(sql.options.host, ["pooled.db.prisma.io"]);
  assert.deepEqual(sql.options.port, [5433]);
  assert.equal(sql.options.prepare, false);
});
