export const SETUP_STEPS = ["income", "wallets", "recipients", "rules"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const SETUP_STEP_LABELS: Record<SetupStep, string> = {
  income: "Salary Info",
  wallets: "Savings Vault",
  recipients: "Beneficiary",
  rules: "Split Strategy",
};

export const SETUP_CATEGORIES = ["Emergency", "Savings", "Investment", "Travel", "Education", "Other"] as const;
export const SETUP_BANKS = ["Access Bank", "First Bank", "GTBank", "UBA", "Zenith Bank"] as const;
/** CBN bank codes, as the payment provider expects them. */
export const BANK_CODES: Record<string, string> = { "Access Bank": "044", "First Bank": "011", GTBank: "058", UBA: "033", "Zenith Bank": "057" };
export const SETUP_ACCENT_COLORS = ["Green", "Blue", "Purple", "Orange"] as const;

export function isSetupStep(value: unknown): value is SetupStep {
  return typeof value === "string" && (SETUP_STEPS as readonly string[]).includes(value);
}

export function nextSetupStep(step: SetupStep): SetupStep {
  return SETUP_STEPS[Math.min(SETUP_STEPS.indexOf(step) + 1, SETUP_STEPS.length - 1)];
}

export function previousSetupStep(step: SetupStep): SetupStep {
  return SETUP_STEPS[Math.max(SETUP_STEPS.indexOf(step) - 1, 0)];
}
