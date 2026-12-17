import crypto from 'crypto';

import type {
  GatewayOrder,
  GatewayPayment,
  GatewayRefund,
  IPaymentGateway,
} from '../domain/services/IPaymentGateway';
import { AppError, ServiceUnavailableError } from '../utils/errors';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  /** Needed only for the webhook endpoint. */
  webhookSecret: string | null;
  baseUrl?: string;
}

function hmacHex(secret: string, payload: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqualHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Razorpay over its REST API (no SDK). With no config every call that needs
 * the gateway throws 503, so the rest of checkout keeps working.
 */
export class RazorpayGateway implements IPaymentGateway {
  readonly name = 'RAZORPAY' as const;

  constructor(private readonly config: RazorpayConfig | null) {}

  isConfigured(): boolean {
    return this.config !== null;
  }

  publicKey(): string | null {
    return this.config?.keyId ?? null;
  }

  async createOrder(input: {
    amount: number;
    currency: string;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<GatewayOrder> {
    const body = await this.request<{ id: string; amount: number; currency: string }>(
      'POST',
      '/v1/orders',
      {
        amount: input.amount,
        currency: input.currency,
        receipt: input.receipt.slice(0, 40),
        notes: input.notes ?? {},
      },
    );
    return { id: body.id, amount: body.amount, currency: body.currency };
  }

  verifyPaymentSignature(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    signature: string,
  ): boolean {
    const config = this.require();
    return safeEqualHex(
      hmacHex(config.keySecret, `${gatewayOrderId}|${gatewayPaymentId}`),
      signature,
    );
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    const secret = this.require().webhookSecret;
    if (!secret) {
      throw new ServiceUnavailableError('Payment webhook is not configured');
    }
    return safeEqualHex(hmacHex(secret, rawBody), signature);
  }

  async fetchOrderPayments(gatewayOrderId: string): Promise<GatewayPayment[]> {
    const body = await this.request<{
      items?: Array<{ id: string; status: string; amount: number }>;
    }>('GET', `/v1/orders/${encodeURIComponent(gatewayOrderId)}/payments`);
    return (body.items ?? []).map((p) => ({ id: p.id, status: p.status, amount: p.amount }));
  }

  async refund(input: {
    gatewayPaymentId: string;
    amount: number;
    notes?: Record<string, string>;
  }): Promise<GatewayRefund> {
    const body = await this.request<{ id: string; status: string }>(
      'POST',
      `/v1/payments/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      { amount: input.amount, speed: 'normal', notes: input.notes ?? {} },
    );
    return { id: body.id, status: body.status };
  }

  private require(): RazorpayConfig {
    if (!this.config) {
      throw new ServiceUnavailableError('Online payments are not configured');
    }
    return this.config;
  }

  private async request<T>(method: string, path: string, payload?: unknown): Promise<T> {
    const config = this.require();
    const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
    let res: Response;
    try {
      res = await fetch(`${config.baseUrl ?? 'https://api.razorpay.com'}${path}`, {
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new AppError('Payment gateway is unreachable', 502, 'GATEWAY_ERROR');
    }

    const json = (await res.json().catch(() => null)) as
      | (T & { error?: { description?: string } })
      | null;
    if (!res.ok || !json) {
      throw new AppError(
        json?.error?.description || `Payment gateway error (${res.status})`,
        502,
        'GATEWAY_ERROR',
      );
    }
    return json;
  }
}

export function razorpayConfigFromEnv(env: NodeJS.ProcessEnv): RazorpayConfig | null {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  return {
    keyId: env.RAZORPAY_KEY_ID,
    keySecret: env.RAZORPAY_KEY_SECRET,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || null,
  };
}
