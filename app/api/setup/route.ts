import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { isSetupStep, nextSetupStep, SETUP_STEPS, type SetupStep } from "@/lib/setup-config";
import { readSetupRow, recordSetupEvent, setupUnauthorized, signedInSetupUser, type SetupRow } from "@/lib/setup-server";

function jsonObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function validateStep(step: SetupStep, value: unknown): { data?: Record<string, unknown>; error?: string } {
  const data = jsonObject(value);
  if (!data) return { error: "Enter the required setup details." };

  if (step === "income") {
    const employer = typeof data.employer === "string" ? data.employer.trim() : "";
    const salary = data.salaryAmount;
    const payday = Number(data.payday);
    if (employer.length < 2 || employer.length > 120) return { error: "Enter your employer name." };
    if (typeof salary !== "number" || !Number.isFinite(salary)) return { error: "Enter a monthly salary as a number." };
    if (!Number.isInteger(payday) || payday < 1 || payday > 31) return { error: "Choose a valid payday." };
    return { data: { employer, salaryAmount: salary, payday } };
  }

  if (step === "wallets") {
    if (!Array.isArray(data.wallets) || data.wallets.length < 1 || data.wallets.length > 10) return { error: "Choose at least one valid savings pocket." };
    const wallets = data.wallets.map((item) => {
      const entry = jsonObject(item);
      return entry && typeof entry.name === "string" && typeof entry.allocation === "number"
        ? { name: entry.name.trim(), allocation: entry.allocation }
        : null;
    });
    if (wallets.some((wallet) => !wallet || wallet.name.length < 2 || wallet.name.length > 40 || !Number.isFinite(wallet.allocation) || wallet.allocation < 1 || wallet.allocation > 100)) {
      return { error: "Each selected pocket needs a name and an allocation from 1% to 100%." };
    }
    const normalized = wallets as { name: string; allocation: number }[];
    if (normalized.reduce((sum, wallet) => sum + wallet.allocation, 0) > 100) return { error: "Pocket allocations cannot exceed 100% of your salary." };
    return { data: { wallets: normalized } };
  }

  if (step === "recipients") {
    if (!Array.isArray(data.recipients) || data.recipients.length < 1 || data.recipients.length > 10) return { error: "Add at least one beneficiary, up to 10." };
    const recipients = data.recipients.map((item) => {
      const entry = jsonObject(item);
      return entry && typeof entry.name === "string" && typeof entry.destination === "string" && typeof entry.allocation === "number"
        ? { name: entry.name.trim(), destination: entry.destination.trim(), allocation: entry.allocation }
        : null;
    });
    if (recipients.some((recipient) => !recipient || recipient.name.length < 2 || recipient.name.length > 80 || recipient.destination.length < 2 || recipient.destination.length > 80 || !Number.isFinite(recipient.allocation) || recipient.allocation < 1 || recipient.allocation > 100)) {
      return { error: "Each beneficiary needs a name, destination label, and allocation from 1% to 100%." };
    }
    const normalized = recipients as { name: string; destination: string; allocation: number }[];
    if (normalized.reduce((sum, recipient) => sum + recipient.allocation, 0) > 100) return { error: "Beneficiary allocations cannot exceed 100% of your salary." };
    return { data: { recipients: normalized } };
  }

  if (step === "rules") {
    const timing = data.timing;
    const remainder = data.remainder;
    if (timing !== "payday" && timing !== "next_business_day") return { error: "Choose when your salary should be split." };
    if (remainder !== "salary_account" && remainder !== "savings_pocket") return { error: "Choose where unallocated salary should go." };
    return { data: { timing, remainder, emailNotifications: data.emailNotifications === true } };
  }

  if (data.confirmed !== true) return { error: "Confirm these settings before activating your salary split." };
  return { data: { confirmed: true } };
}

export async function GET() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    const setup = await readSetupRow(user.id);
    return NextResponse.json({
      user: { firstName: user.first_name, lastName: user.last_name },
      setup: setup ? {
        formData: setup.form_data,
        completedSteps: setup.completed_steps,
        skippedSteps: setup.skipped_steps,
        currentStep: setup.current_step,
        status: setup.setup_status,
        updatedAt: setup.updated_at,
      } : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "We could not load your setup progress." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    const body = jsonObject(await request.json());
    if (!body || !isSetupStep(body.step)) return NextResponse.json({ error: "That setup step is not valid." }, { status: 400 });
    const step = body.step;
    const action = body.action;
    if (action !== "save" && action !== "skip" && action !== "finish" && action !== "open") {
      return NextResponse.json({ error: "That setup action is not valid." }, { status: 400 });
    }
    if ((action === "finish" && step !== "review") || (action === "skip" && step === "review")) {
      return NextResponse.json({ error: "That action is not available for this step." }, { status: 400 });
    }

    const setupRow = await sql.begin(async (transaction) => {
      await transaction`
        INSERT INTO setup_checklist (user_id) VALUES (${user.id})
        ON CONFLICT (user_id) DO NOTHING
      `;
      const [current] = await transaction<SetupRow[]>`
        SELECT user_id, form_data, completed_steps, skipped_steps, current_step, setup_status, updated_at
        FROM setup_checklist WHERE user_id = ${user.id} FOR UPDATE
      `;
      if (!current) throw new Error("Setup progress could not be initialized.");

      if (action === "open") {
        if (current.setup_status === "completed") throw new Error("A completed setup cannot be reopened from the checklist.");
        const targetIndex = SETUP_STEPS.indexOf(step);
        const reachableThrough = SETUP_STEPS.indexOf(current.current_step);
        if (targetIndex > reachableThrough && !current.completed_steps.includes(step) && !current.skipped_steps.includes(step)) {
          throw new Error("Complete the earlier steps before opening this step.");
        }
        const [updated] = await transaction<SetupRow[]>`
          UPDATE setup_checklist SET current_step = ${step}, updated_at = NOW()
          WHERE user_id = ${user.id}
          RETURNING user_id, form_data, completed_steps, skipped_steps, current_step, setup_status, updated_at
        `;
        return updated;
      }

      if (step !== current.current_step) throw new Error("Open the selected setup step before changing it.");

      const validated = validateStep(step, body.data);
      if (action !== "skip" && validated.error) throw new Error(validated.error);
      if (action === "finish" && SETUP_STEPS.slice(0, -1).some((prior) => !current.completed_steps.includes(prior))) {
        throw new Error("Complete each setup section before activating your salary split.");
      }

      const formData = action === "skip" ? current.form_data : { ...current.form_data, [step]: validated.data };
      const allocationTotal = ["wallets", "recipients"].reduce((total, key) => {
        const section = jsonObject(formData[key]);
        const entries = section?.[key] as { allocation?: unknown }[] | undefined;
        return total + (Array.isArray(entries) ? entries.reduce((sum, entry) => sum + (typeof entry.allocation === "number" ? entry.allocation : 0), 0) : 0);
      }, 0);
      if (allocationTotal > 100) throw new Error("Combined wallet and beneficiary allocations cannot exceed 100% of your salary.");
      const completedSteps = action === "finish" || action === "save"
        ? Array.from(new Set([...current.completed_steps, step]))
        : current.completed_steps.filter((item) => item !== step);
      const skippedSteps = action === "skip"
        ? Array.from(new Set([...current.skipped_steps, step]))
        : current.skipped_steps.filter((item) => item !== step);
      const nextStep = action === "finish" ? step : nextSetupStep(step);
      const status = action === "finish" && skippedSteps.length === 0 ? "completed" : "incomplete";
      const [updated] = await transaction<SetupRow[]>`
        UPDATE setup_checklist
        SET form_data = ${JSON.stringify(formData)}::jsonb,
            completed_steps = ${completedSteps},
            skipped_steps = ${skippedSteps},
            current_step = ${nextStep},
            setup_status = ${status},
            updated_at = NOW()
        WHERE user_id = ${user.id}
        RETURNING user_id, form_data, completed_steps, skipped_steps, current_step, setup_status, updated_at
      `;
      return updated;
    });

    const eventAction = action === "finish" ? "completed" : action === "skip" ? "skipped" : action === "open" ? "reopened" : "saved";
    await recordSetupEvent(user.id, step, eventAction);
    return NextResponse.json({
      setup: {
        formData: setupRow.form_data,
        completedSteps: setupRow.completed_steps,
        skippedSteps: setupRow.skipped_steps,
        currentStep: setupRow.current_step,
        status: setupRow.setup_status,
        updatedAt: setupRow.updated_at,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "We could not save your setup progress.";
    const isConflict = message.startsWith("Open the selected") || message.startsWith("Complete the earlier") || message.startsWith("A completed setup");
    const isValidation = ["Enter", "Choose", "Each", "Pocket", "Beneficiary", "Combined", "Confirm", "Complete"].some((prefix) => message.startsWith(prefix));
    return NextResponse.json({ error: message }, { status: isConflict ? 409 : isValidation ? 400 : 500 });
  }
}
