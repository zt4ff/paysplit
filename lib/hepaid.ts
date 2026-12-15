import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const DEFAULT_BASE_URL = "https://hepaid-be-dev-14573850302.europe-west1.run.app/v1";

export type HepaidBankAccount = { bankCode: string; bankName: string; accountNumber: string; accountName: string };
export type HepaidWallet = {
  id: string;
  reference: string;
  status: string;
  currency: string;
  fundingAccount: { accountName: string; accounts: HepaidBankAccount[] } | null;
  balance: { available: number; inTransit: number };
  failureReason: string | null;
};
export type HepaidMovement = {
  id: string;
  type: string;
  amount: number;
  fee: number;
  reference: string;
  createdAt: string;
  sender: { accountName: string | null; accountNumber: string | null; bankCode: string | null } | null;
};

export class HepaidError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "HepaidError";
    this.code = code;
    this.status = status;
  }
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const key = process.env.HEPAID_SECRET_KEY;
  if (!key) throw new HepaidError("not_configured", "HEPAID_SECRET_KEY is not set.", 500);
  const response = await fetch(`${process.env.HEPAID_BASE_URL || DEFAULT_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === "POST" ? { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey ?? randomUUID() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const envelope = (await response.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code?: string; message?: string } } | null;
  if (!response.ok || !envelope?.success) {
    throw new HepaidError(envelope?.error?.code ?? "unknown", envelope?.error?.message ?? `HePaid answered ${response.status}.`, response.status);
  }
  return envelope.data as T;
}

export function getWallet(reference: string) {
  return request<HepaidWallet>("GET", `/wallets/${encodeURIComponent(reference)}`);
}

/** The identity number is passed through to the gateway; neither HePaid nor PaySplit stores it. */
export async function createWallet(input: { reference: string; customer: { email: string; name: string; externalId: string }; identity: { type: "Bvn" | "Nin"; number: string } }) {
  try {
    return await request<HepaidWallet>("POST", "/wallets", { ...input, currency: "NGN" });
  } catch (error) {
    // A lost response followed by a retry: the wallet is already there.
    if (error instanceof HepaidError && error.code === "duplicate_reference") return getWallet(input.reference);
    throw error;
  }
}

export async function listWalletMovements(reference: string, page: number, pageSize = 100) {
  return request<{ items: HepaidMovement[]; totalCount: number }>("GET", `/wallets/${encodeURIComponent(reference)}/transactions?page=${page}&pageSize=${pageSize}`);
}

export type HepaidTransfer = { id: string; reference: string; status: "Pending" | "Processing" | "Succeeded" | "Failed" | "Reversed"; amount: number; fee: number; failureReason: string | null };

export async function resolveBankAccount(bankCode: string, accountNumber: string) {
  const query = new URLSearchParams({ currency: "NGN", bankCode, accountNumber });
  return request<{ accountName: string }>("GET", `/banks/resolve?${query}`);
}

/**
 * Withdraws from the customer's wallet to a bank account. The reference doubles
 * as the idempotency key, so sending the same transfer again never pays twice.
 */
export function createTransfer(input: { reference: string; amountKobo: bigint; sourceWallet: string; narration: string; recipient: { bankCode: string; accountNumber: string; accountName: string } }) {
  return request<HepaidTransfer>(
    "POST",
    "/transfers",
    { reference: input.reference, amount: Number(input.amountKobo), currency: "NGN", recipient: input.recipient, narration: input.narration, sourceWallet: input.sourceWallet },
    input.reference,
  );
}

export function getTransfer(reference: string) {
  return request<HepaidTransfer>("GET", `/transfers/${encodeURIComponent(reference)}`);
}

/** Checks `HePaid-Signature: t=<unix seconds>,v1=<hex hmac of "{t}.{raw body}">`. */
export function verifyWebhookSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300) {
  const parts = new Map((header ?? "").split(",").map((part) => part.trim().split("=", 2) as [string, string]));
  const timestamp = parts.get("t") ?? "";
  const signature = parts.get("v1") ?? "";
  if (!/^\d+$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
