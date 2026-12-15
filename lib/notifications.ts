import type { Sql, TransactionSql } from "postgres";
import { DestinationError } from "./destinations.ts";

export type NotificationKind = "pay_in_received" | "split_completed" | "transfer_failed" | "transfer_returned";
type NewNotification = { userId: string; kind: NotificationKind; title: string; body: string; dedupeKey: string; href?: string };

const MAX_EMAIL_ATTEMPTS = 5;
const LIST_SIZE = 20;

/** ₦1,234.50 from kobo, without floating point. */
export function naira(kobo: bigint | string) {
  const value = BigInt(kobo);
  const whole = (value < BigInt(0) ? -value : value) / BigInt(100);
  const cents = ((value < BigInt(0) ? -value : value) % BigInt(100)).toString().padStart(2, "0");
  return `${value < BigInt(0) ? "-" : ""}₦${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${cents === "00" ? "" : `.${cents}`}`;
}

/** Records a notification once per dedupe key. Call it inside the transaction that makes the event true. */
export async function notify(transaction: Sql | TransactionSql, input: NewNotification) {
  await transaction`
    INSERT INTO notifications (user_id, kind, title, body, href, dedupe_key, email_status)
    SELECT ${input.userId}, ${input.kind}, ${input.title}, ${input.body}, ${input.href ?? "/transactions"}, ${input.dedupeKey},
      CASE WHEN u.email_notifications THEN 'pending' ELSE 'skipped' END
    FROM users u WHERE u.id = ${input.userId}
    ON CONFLICT (dedupe_key) DO NOTHING
  `;
}

/** Announces a split once every transfer in it has an outcome. */
export async function notifySplitFinished(transaction: Sql | TransactionSql, runId: string) {
  // Two transfers of one run can settle at the same moment; taking the run in turn lets the later one see the earlier one's outcome.
  await transaction`SELECT 1 FROM split_runs WHERE id = ${runId} FOR UPDATE`;
  const [run] = await transaction<{ user_id: string; base: string; wallets: string; sent: string; sent_count: number; failed: number; pending: number; skipped: number }[]>`
    SELECT r.user_id, r.base_amount_kobo::text AS base,
      COALESCE(SUM(i.amount_kobo) FILTER (WHERE i.status = 'completed' AND i.wallet_id IS NOT NULL), 0)::text AS wallets,
      COALESCE(SUM(i.amount_kobo) FILTER (WHERE i.status = 'completed' AND i.beneficiary_id IS NOT NULL), 0)::text AS sent,
      COUNT(*) FILTER (WHERE i.status = 'completed' AND i.beneficiary_id IS NOT NULL)::int AS sent_count,
      COUNT(*) FILTER (WHERE i.status IN ('failed', 'reversed'))::int AS failed,
      COUNT(*) FILTER (WHERE i.status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE i.status = 'skipped')::int AS skipped
    FROM split_runs r LEFT JOIN split_run_items i ON i.run_id = r.id
    WHERE r.id = ${runId} GROUP BY r.id
  `;
  if (!run || run.pending > 0) return;
  const parts = [
    BigInt(run.wallets) > BigInt(0) ? `${naira(run.wallets)} moved to your wallets` : "",
    run.sent_count > 0 ? `${naira(run.sent)} sent to ${run.sent_count} ${run.sent_count === 1 ? "beneficiary" : "beneficiaries"}` : "",
    run.failed > 0 ? `${run.failed} ${run.failed === 1 ? "transfer" : "transfers"} did not go through and the money is back in your salary account` : "",
    run.skipped > 0 ? `${run.skipped} ${run.skipped === 1 ? "rule was" : "rules were"} skipped because there was not enough left` : "",
  ].filter(Boolean);
  await notify(transaction, {
    userId: run.user_id, kind: "split_completed", dedupeKey: `split:${runId}`,
    title: run.failed > 0 ? "Your salary split finished with problems" : "Your salary split is complete",
    body: `We split ${naira(run.base)}${parts.length ? `: ${parts.join(", ")}` : ""}.`,
  });
}

export async function listNotifications(sql: Sql, userId: string) {
  const rows = await sql<{ id: string; kind: string; title: string; body: string; href: string; read_at: Date | null; created_at: Date; unread: number }[]>`
    SELECT id, kind, title, body, href, read_at, created_at,
      (SELECT COUNT(*)::int FROM notifications WHERE user_id = ${userId} AND read_at IS NULL) AS unread
    FROM notifications WHERE user_id = ${userId} ORDER BY created_at DESC, id LIMIT ${LIST_SIZE}
  `;
  const [preference] = await sql<{ email_notifications: boolean }[]>`SELECT email_notifications FROM users WHERE id = ${userId}`;
  return {
    notifications: rows.map((row) => ({ id: row.id, kind: row.kind, title: row.title, body: row.body, href: row.href, read: row.read_at !== null, date: row.created_at })),
    unread: rows[0]?.unread ?? 0,
    emailNotifications: preference?.email_notifications ?? true,
  };
}

export async function markAllRead(sql: Sql, userId: string) {
  const result = await sql`UPDATE notifications SET read_at = NOW() WHERE user_id = ${userId} AND read_at IS NULL`;
  return { marked: result.count };
}

export async function setEmailNotifications(sql: Sql, userId: string, body: Record<string, unknown>) {
  if (typeof body.emailNotifications !== "boolean") throw new DestinationError("Choose whether to receive emails.");
  await sql`UPDATE users SET email_notifications = ${body.emailNotifications}, updated_at = NOW() WHERE id = ${userId}`;
  return { emailNotifications: body.emailNotifications };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

export function notificationEmail(notification: { title: string; body: string; href: string }, firstName: string, baseUrl: string) {
  const link = `${baseUrl.replace(/\/$/, "")}${notification.href}`;
  return {
    subject: `PaySplit: ${notification.title}`,
    text: `Hi ${firstName},\n\n${notification.body}\n\nSee the details: ${link}\n\nYou can switch these emails off in Profile & Settings.`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f7fa;font-family:Arial,sans-serif;color:#15202b"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#fff;border-radius:16px;padding:32px"><tr><td><div style="font-size:21px;font-weight:700;color:#33a7f5">PaySplit</div><h1 style="font-size:22px;margin:24px 0 8px">${escapeHtml(notification.title)}</h1><p style="font-size:14px;line-height:1.6;color:#526171">Hi ${escapeHtml(firstName)},</p><p style="font-size:14px;line-height:1.6;color:#526171">${escapeHtml(notification.body)}</p><p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#33a7f5;color:#fff;font-size:14px;text-decoration:none">See the details</a></p><p style="font-size:12px;line-height:1.6;color:#74808d">You can switch these emails off in Profile &amp; Settings.</p></td></tr></table></td></tr></table></body></html>`,
  };
}

export type EmailSender = (message: { to: string; subject: string; text: string; html: string }) => Promise<unknown>;

/**
 * Sends the emails that are waiting. Each row is claimed before it is sent, so
 * two workers never send the same one; a failed send goes back in the queue and
 * is given up on after five attempts. A claim older than ten minutes is treated
 * as a crashed worker and retried.
 */
export async function deliverEmails(sql: Sql, send: EmailSender, baseUrl: string, userId?: string) {
  const claimed = await sql<{ id: string; title: string; body: string; href: string; email: string; first_name: string; email_attempts: number }[]>`
    UPDATE notifications n SET email_status = 'sending', email_claimed_at = NOW(), email_attempts = n.email_attempts + 1
    FROM users u
    WHERE u.id = n.user_id AND n.id IN (
      SELECT id FROM notifications
      WHERE (email_status = 'pending' OR (email_status = 'sending' AND email_claimed_at < NOW() - INTERVAL '10 minutes'))
        ${userId ? sql`AND user_id = ${userId}` : sql``}
      ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED
    )
    RETURNING n.id, n.title, n.body, n.href, u.email, u.first_name, n.email_attempts
  `;
  let sent = 0;
  for (const row of claimed) {
    try {
      await send({ to: row.email, ...notificationEmail(row, row.first_name, baseUrl) });
      await sql`UPDATE notifications SET email_status = 'sent', email_sent_at = NOW() WHERE id = ${row.id}`;
      sent += 1;
    } catch {
      await sql`UPDATE notifications SET email_status = ${row.email_attempts >= MAX_EMAIL_ATTEMPTS ? "failed" : "pending"} WHERE id = ${row.id}`;
    }
  }
  return { sent, failed: claimed.length - sent };
}
