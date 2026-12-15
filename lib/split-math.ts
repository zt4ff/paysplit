export type SplitRuleInput = {
  id: string;
  destination: "wallet" | "beneficiary";
  method: "fixed_amount" | "percentage";
  amountKobo: bigint | null;
  percentBps: number | null;
};
export type SplitAllocation = { ruleId: string; amountKobo: bigint; skipped: null | "insufficient_funds" | "below_minimum" | "nothing_to_allocate" };

/** The payment provider refuses bank transfers under ₦1. */
export const MINIMUM_TRANSFER_KOBO = BigInt(100);

/**
 * Works out what each rule gets from one pay-in, in whole kobo. Rules must
 * already be in priority order.
 *
 * - A percentage is a share of the whole pay-in, rounded down to the kobo.
 * - When percentages are the only rules and add up to exactly 100%, the kobo
 *   lost to rounding go one each to the rules with the largest remainders, so
 *   the whole pay-in is allocated.
 * - A fixed amount is paid in full or not at all; a percentage rule takes
 *   what is left if less than its share remains.
 * - Nothing is ever allocated beyond the pay-in; what no rule claims stays in
 *   the salary account.
 */
export function planSplit(baseKobo: bigint, rules: SplitRuleInput[]): SplitAllocation[] {
  const zero = BigInt(0);
  const whole = BigInt(10000);
  if (baseKobo <= zero) throw new RangeError("The amount to split must be positive.");

  const wanted = new Map<string, bigint>();
  const percentageRules = rules.filter((rule) => rule.method === "percentage");
  for (const rule of rules) {
    wanted.set(rule.id, rule.method === "fixed_amount" ? rule.amountKobo ?? zero : (baseKobo * BigInt(rule.percentBps ?? 0)) / whole);
  }
  const totalBps = percentageRules.reduce((sum, rule) => sum + (rule.percentBps ?? 0), 0);
  if (percentageRules.length === rules.length && totalBps === 10000) {
    let spare = baseKobo - percentageRules.reduce((sum, rule) => sum + wanted.get(rule.id)!, zero);
    const byRemainder = percentageRules
      .map((rule, index) => ({ rule, index, remainder: (baseKobo * BigInt(rule.percentBps ?? 0)) % whole }))
      .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
    for (const { rule } of byRemainder) {
      if (spare === zero) break;
      wanted.set(rule.id, wanted.get(rule.id)! + BigInt(1));
      spare -= BigInt(1);
    }
  }

  let remaining = baseKobo;
  return rules.map((rule) => {
    let amount = wanted.get(rule.id)!;
    if (rule.method === "fixed_amount" && amount > remaining) return { ruleId: rule.id, amountKobo: zero, skipped: "insufficient_funds" as const };
    if (amount > remaining) amount = remaining;
    if (amount <= zero) return { ruleId: rule.id, amountKobo: zero, skipped: "nothing_to_allocate" as const };
    if (rule.destination === "beneficiary" && amount < MINIMUM_TRANSFER_KOBO) return { ruleId: rule.id, amountKobo: zero, skipped: "below_minimum" as const };
    remaining -= amount;
    return { ruleId: rule.id, amountKobo: amount, skipped: null };
  });
}
