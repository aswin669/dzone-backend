import type { IEmailService, SendMailInput } from '../domain/services/IEmailService';

const ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/** "D-Zone <shop@example.com>" or a plain address. */
export function parseSender(from: string): { email: string; name?: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+)>\s*$/.exec(from);
  if (!m) return { email: from.trim() };
  return m[1] ? { name: m[1], email: m[2] } : { email: m[2] };
}

/**
 * Sends over HTTPS instead of SMTP. Render's free plan blocks the SMTP ports
 * (25, 465, 587), so Gmail or any other SMTP server cannot be reached from there.
 */
export class BrevoEmailService implements IEmailService {
  constructor(private readonly config: { apiKey: string; from: string }) {}

  isConfigured(): boolean {
    return true;
  }

  async sendMail(input: SendMailInput): Promise<void> {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'api-key': this.config.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: parseSender(this.config.from),
        to: [{ email: input.to }],
        subject: input.subject,
        htmlContent: input.html,
        ...(input.text ? { textContent: input.text } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(`Brevo refused the email (${res.status}): ${body?.message ?? 'no reason given'}`);
    }
  }
}
