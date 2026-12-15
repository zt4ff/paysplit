import { NextResponse } from "next/server";
import { syncSetupAccounts } from "@/lib/accounts";
import { sql } from "@/lib/db";
import { nairaToKobo, percentToBasisPoints } from "@/lib/money";
import { isSetupStep, nextSetupStep, SETUP_BANKS, SETUP_CATEGORIES, SETUP_STEPS, type SetupStep } from "@/lib/setup-config";
import { readSetupRow, recordSetupEvent, setupFormData, setupUnauthorized, signedInSetupUser, type SetupRow } from "@/lib/setup-server";

function jsonObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isDatabaseConnectionError(error: unknown): boolean {
  if (error === null || typeof error !== "object") return false;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  return ["CONNECTION_CLOSED", "CONNECTION_DESTROYED", "CONNECTION_ENDED", "CONNECT_TIMEOUT", "QUERY_TIMEOUT", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"].includes(code);
}

function converts(convert: (value: number) => unknown, value: number) {
  try {
    convert(value);
    return true;
  } catch {
    return false;
  }
}

function validateStep(step: SetupStep, value: unknown, existingData: Record<string, unknown>): { data?: Record<string, unknown>; accountNumber?: string; error?: string } {
  const data = jsonObject(value);
  if (!data) return { error: "Enter the required setup details." };

  if (step === "income") {
    const employer = typeof data.employer === "string" ? data.employer.trim() : "";
    const salaryAmount = data.salaryAmount;
    const payday = Number(data.payday);
    if (employer.length < 2 || employer.length > 120) return { error: "Enter your employer name." };
    if (typeof salaryAmount !== "number" || !Number.isFinite(salaryAmount)) return { error: "Enter a monthly salary as a number." };
    if (!Number.isInteger(payday) || payday < 1 || payday > 31) return { error: "Choose a valid payday." };
    return { data: { income: { employer, salaryAmount, payday } } };
  }

  if (step === "wallets") {
    const wallet = jsonObject(data.wallet);
    const walletName = typeof wallet?.walletName === "string" ? wallet.walletName.trim() : "";
    const category = wallet?.category;
    const accentColor = wallet?.accentColor;
    const noTargetAmount = wallet?.noTargetAmount === true;
    const targetAmount = wallet?.budgetTargetAmount;
    if (walletName.length < 2 || walletName.length > 80) return { error: "Enter a wallet name." };
    if (typeof category !== "string" || !(SETUP_CATEGORIES as readonly string[]).includes(category)) return { error: "Choose a wallet category." };
    if (typeof accentColor !== "string" || !["Green", "Blue", "Purple", "Orange"].includes(accentColor)) return { error: "Choose an accent color." };
    if (noTargetAmount && targetAmount !== 0) return { error: "No targeted amount must be saved as zero." };
    if (!noTargetAmount && (typeof targetAmount !== "number" || !Number.isFinite(targetAmount) || targetAmount <= 0 || !converts(nairaToKobo, targetAmount))) return { error: "Enter a valid budget target or choose no targeted amount." };
    return { data: { wallet: { walletName, category, budgetTargetAmount: targetAmount, noTargetAmount, accentColor } } };
  }

  if (step === "recipients") {
    const recipient = jsonObject(data.recipient);
    const bankName = typeof recipient?.bankName === "string" ? recipient.bankName : "";
    const category = recipient?.category;
    const narration = typeof recipient?.narration === "string" ? recipient.narration.trim() : "";
    const accountNumber = typeof recipient?.accountNumber === "string" ? recipient.accountNumber.trim() : "";
    if (!(SETUP_BANKS as readonly string[]).includes(bankName)) return { error: "Choose a supported bank." };
    if (typeof category !== "string" || !(SETUP_CATEGORIES as readonly string[]).includes(category)) return { error: "Choose a recipient category." };
    if (narration.length > 100) return { error: "Keep the payment narration under 100 characters." };

    if (/^\d{10}$/.test(accountNumber)) {
      return { accountNumber, data: { recipient: {
        bankName,
        maskedAccountNumber: `••••••${accountNumber.slice(-4)}`,
        accountName: "Ali Dabbs",
        category,
        narration,
      } } };
    }

    const previous = jsonObject(existingData.recipient);
    if (!accountNumber && previous?.bankName === bankName && previous?.category === category && typeof previous.accountName === "string" && typeof previous.maskedAccountNumber === "string") {
      return { data: { recipient: { bankName, maskedAccountNumber: previous.maskedAccountNumber, accountName: previous.accountName, category, narration } } };
    }
    return { error: "Enter a valid 10-digit account number." };
  }

  const rules = jsonObject(data.rules);
  const ruleName = typeof rules?.ruleName === "string" ? rules.ruleName.trim() : "";
  const priority = Number(rules?.priority);
  const destinationType = rules?.destinationType;
  const destinationName = typeof rules?.destinationName === "string" ? rules.destinationName.trim() : "";
  const allocationMethod = rules?.allocationMethod;
  const allocationValue = rules?.allocationValue;
  if (ruleName.length < 2 || ruleName.length > 80) return { error: "Enter a split rule name." };
  if (!Number.isInteger(priority) || priority < 1 || priority > 1000) return { error: "Choose a valid rule priority." };
  if (destinationType !== "wallet" && destinationType !== "beneficiary") return { error: "Choose a destination type." };
  if (allocationMethod !== "fixed_amount" && allocationMethod !== "percentage") return { error: "Choose an allocation method." };
  if (typeof allocationValue !== "number" || !Number.isFinite(allocationValue)) return { error: "Enter a valid allocation value." };
  if (allocationMethod === "percentage" && (allocationValue < 0 || allocationValue > 100)) return { error: "Percentage allocation must be between 0 and 100%." };
  if (allocationMethod === "fixed_amount" && allocationValue <= 0) return { error: "Enter a positive fixed allocation amount." };
  if (!converts(allocationMethod === "percentage" ? percentToBasisPoints : nairaToKobo, allocationValue)) return { error: "Enter an allocation value with at most two decimal places." };

  const wallet = jsonObject(existingData.wallet);
  const savedRecipient = jsonObject(existingData.recipient);
  const allowedDestination = destinationType === "wallet"
    ? wallet?.walletName
    : savedRecipient?.accountName;
  if (typeof allowedDestination !== "string" || destinationName !== allowedDestination) return { error: "Select a saved wallet or verified beneficiary." };
  return { data: { rules: { ruleName, priority, destinationType, destinationName, allocationMethod, allocationValue } } };
}

export async function GET() {
  try {
    const user = await signedInSetupUser();
    if (!user) return setupUnauthorized();
    const setup = await readSetupRow(user.id);
    return NextResponse.json({
      user: { firstName: user.first_name, lastName: user.last_name },
      setup: setup ? {
        formData: setupFormData(setup.form_data),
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
    if ((action === "finish" && step !== "rules") || ((action === "skip" || action === "save") && step === "rules")) {
      return NextResponse.json({ error: "Use the final action to complete split rules." }, { status: 400 });
    }

    const eventAction = action === "finish" ? "completed" : action === "skip" ? "skipped" : action === "open" ? "reopened" : "saved";
    const setupRow = await sql.begin(async (transaction) => {
      await transaction`INSERT INTO setup_checklist (user_id) VALUES (${user.id}) ON CONFLICT (user_id) DO NOTHING`;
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
        await recordSetupEvent(transaction, user.id, step, eventAction);
        return updated;
      }

      if (step !== current.current_step) throw new Error("Open the selected setup step before changing it.");
      if (action === "skip" && step === "rules") throw new Error("The final split rule must be completed.");
      const existingData = setupFormData(current.form_data);
      const validated = validateStep(step, body.data, existingData);
      if (action !== "skip" && validated.error) throw new Error(validated.error);
      if (action === "finish" && SETUP_STEPS.slice(0, -1).some((prior) => !current.completed_steps.includes(prior))) {
        throw new Error("Complete each setup section before completing salary rules.");
      }

      const formData = action === "skip" ? existingData : { ...existingData, ...validated.data };
      const completedSteps = action === "skip"
        ? current.completed_steps.filter((item) => item !== step)
        : Array.from(new Set([...current.completed_steps, step]));
      const skippedSteps = action === "skip"
        ? Array.from(new Set([...current.skipped_steps, step]))
        : current.skipped_steps.filter((item) => item !== step);
      const nextStep = action === "finish" ? step : nextSetupStep(step);
      const status = action === "finish" && skippedSteps.length === 0 && completedSteps.length === SETUP_STEPS.length ? "completed" : "incomplete";
      if (action === "finish" && status !== "completed") throw new Error("Complete all setup sections before launching the dashboard.");

      const [updated] = await transaction<SetupRow[]>`
        UPDATE setup_checklist
        SET form_data = ${JSON.stringify(formData)}::text::jsonb,
            completed_steps = ${completedSteps},
            skipped_steps = ${skippedSteps},
            current_step = ${nextStep},
            setup_status = ${status},
            updated_at = NOW()
        WHERE user_id = ${user.id}
        RETURNING user_id, form_data, completed_steps, skipped_steps, current_step, setup_status, updated_at
      `;
      await recordSetupEvent(transaction, user.id, step, eventAction);
      if (action !== "skip") await syncSetupAccounts(transaction, user.id, formData, validated.accountNumber);
      return updated;
    });

    return NextResponse.json({
      setup: {
        formData: setupFormData(setupRow.form_data),
        completedSteps: setupRow.completed_steps,
        skippedSteps: setupRow.skipped_steps,
        currentStep: setupRow.current_step,
        status: setupRow.setup_status,
        updatedAt: setupRow.updated_at,
      },
    });
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return NextResponse.json({ error: "The database connection was interrupted. Reload your setup progress before trying again." }, { status: 503 });
    }
    const message = error instanceof Error ? error.message : "We could not save your setup progress.";
    const isConflict = message.startsWith("Open the selected") || message.startsWith("Complete the earlier") || message.startsWith("A completed setup");
    const isValidation = ["Enter", "Choose", "Each", "Pocket", "Beneficiary", "Combined", "Confirm", "Complete", "Select", "A percentage", "Percentage", "No targeted", "The final", "Use the final"].some((prefix) => message.startsWith(prefix));
    return NextResponse.json({ error: message }, { status: isConflict ? 409 : isValidation ? 400 : 500 });
  }
}
