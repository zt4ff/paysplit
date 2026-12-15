import "server-only";
import type { TransactionSql } from "postgres";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { SetupStep } from "@/lib/setup-config";

export type SetupRow = {
  user_id: string;
  form_data: Record<string, unknown> | string;
  completed_steps: SetupStep[];
  skipped_steps: SetupStep[];
  current_step: SetupStep;
  setup_status: "incomplete" | "completed";
  updated_at: Date;
};

export async function signedInSetupUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return sessionUser(token);
}

export function setupUnauthorized() {
  return NextResponse.json({ error: "Sign in to continue setup." }, { status: 401 });
}

export async function readSetupRow(userId: string) {
  const [row] = await sql<SetupRow[]>`
    SELECT user_id, form_data, completed_steps, skipped_steps, current_step, setup_status, updated_at
    FROM setup_checklist WHERE user_id = ${userId} LIMIT 1
  `;
  return row ?? null;
}

export function setupFormData(value: SetupRow["form_data"]): Record<string, unknown> {
  if (typeof value !== "string") return value;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}

export async function recordSetupEvent(transaction: TransactionSql, userId: string, step: SetupStep, action: "saved" | "skipped" | "completed" | "reopened") {
  await transaction`INSERT INTO setup_events (user_id, step, action) VALUES (${userId}, ${step}, ${action})`;
}
