import { nowSecs } from "@recurla/shared";
import { db } from "@/lib/db";
import { newId } from "@/lib/ids";

export interface EmailInput {
  to: string | null | undefined;
  subject: string;
  text: string;
  merchantId?: string | null;
}

/**
 * Sends transactional e-mail. Uses Resend when RESEND_API_KEY is configured;
 * otherwise the message is only logged (email_logs table + server log) so the
 * flow stays fully testable without an external provider.
 */
export async function sendEmail(input: EmailInput): Promise<{ sent: boolean; provider: "resend" | "log" }> {
  const to = input.to?.trim();
  if (!to) return { sent: false, provider: "log" };
  const now = nowSecs();
  const apiKey = process.env.RESEND_API_KEY;
  let provider: "resend" | "log" = "log";
  let status = "logged";
  if (apiKey) {
    provider = "resend";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "Recurla <noreply@recurla.com>",
          to: [to],
          subject: input.subject,
          text: input.text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      status = res.ok ? "sent" : `failed_${res.status}`;
      if (!res.ok) console.error(`[email] resend failed: HTTP ${res.status}`);
    } catch (e) {
      status = "failed";
      console.error(`[email] resend error: ${e instanceof Error ? e.message : e}`);
    }
  } else {
    console.info(`[email:log] to=${to} subject=${JSON.stringify(input.subject)}`);
  }
  await db(
    `INSERT INTO email_logs (id, merchant_id, to_email, subject, body, provider, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId("eml"), input.merchantId ?? null, to, input.subject, input.text, provider, status, now],
  ).catch(() => {});
  return { sent: status === "sent" || status === "logged", provider };
}
