/**
 * Cloudflare Turnstile check for the public application form. When no
 * secret is configured (local development, tests) every token passes.
 */
export class TurnstileVerifier {
  constructor(private readonly secret: string | null) {}

  isConfigured(): boolean {
    return Boolean(this.secret);
  }

  async verify(token: string | null | undefined, ip: string | null): Promise<boolean> {
    if (!this.secret) return true;
    if (!token) return false;
    try {
      const body = new URLSearchParams({ secret: this.secret, response: token });
      if (ip) body.set('remoteip', ip);
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json()) as { success?: boolean };
      return json.success === true;
    } catch {
      return false;
    }
  }
}
