import type {
  CourierOption,
  IShippingProvider,
  ProviderOrderInput,
  TrackingScan,
  TrackingSnapshot,
} from '../domain/services/IShippingProvider';
import { AppError, ServiceUnavailableError } from '../utils/errors';

export interface ShiprocketConfig {
  email: string;
  password: string;
  /** Pickup location name exactly as set up in Shiprocket. */
  pickupLocation: string;
  pickupPincode: string;
  /** Token Shiprocket sends in x-api-key on tracking webhooks. */
  webhookToken: string | null;
  baseUrl?: string;
}

const TOKEN_TTL_MS = 8 * 24 * 60 * 60 * 1000; // tokens last 10 days; refresh early
/**
 * After a failed login, wait this long before trying again. Shiprocket blocks
 * the API user after repeated failures, and every checkout pincode check
 * would otherwise retry.
 */
const LOGIN_RETRY_MS = 15 * 60 * 1000;

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Shiprocket dates come as "2026-12-18 14:05:00" or "18 12 2026 14:05:00",
 * in India time.
 */
export function parseShiprocketDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const v = value.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(v);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}+05:30`);
  m = /^(\d{2}) (\d{2}) (\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?/.exec(v);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] ?? '00'}+05:30`);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const fmtOrderDate = (d: Date) => {
  // India time, "YYYY-MM-DD HH:mm".
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 16).replace('T', ' ');
};

const splitName = (full: string) => {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0] ?? full, last: parts.slice(1).join(' ') };
};

/**
 * Shiprocket over its REST API (no SDK). With no config every call throws
 * 503; the admin then records courier and AWB by hand as before.
 */
export class ShiprocketClient implements IShippingProvider {
  readonly name = 'SHIPROCKET' as const;
  private token: { value: string; expiresAt: number } | null = null;
  private loggingIn: Promise<string> | null = null;
  private loginFailure: { error: AppError; retryAt: number } | null = null;

  constructor(private readonly config: ShiprocketConfig | null) {}

  isConfigured(): boolean {
    return this.config !== null;
  }

  pickupPincode(): string | null {
    return this.config?.pickupPincode ?? null;
  }

  webhookToken(): string | null {
    return this.config?.webhookToken ?? null;
  }

  async serviceability(input: {
    deliveryPincode: string;
    weightKg: number;
    cod: boolean;
    declaredValue?: number;
  }): Promise<CourierOption[]> {
    const cfg = this.require();
    const qs = new URLSearchParams({
      pickup_postcode: cfg.pickupPincode,
      delivery_postcode: input.deliveryPincode,
      weight: String(Math.max(0.05, Number(input.weightKg.toFixed(3)))),
      cod: input.cod ? '1' : '0',
      ...(input.declaredValue ? { declared_value: String(Math.round(input.declaredValue)) } : {}),
    });
    const body = await this.request<{
      status?: number;
      data?: {
        available_courier_companies?: Array<Record<string, unknown>>;
        recommended_courier_company_id?: number;
        shiprocket_recommended_courier_id?: number;
      };
    }>('GET', `/courier/serviceability/?${qs.toString()}`, undefined, { notFoundIsEmpty: true });
    const list = body?.data?.available_courier_companies ?? [];
    const recommended =
      num(body?.data?.recommended_courier_company_id) ?? num(body?.data?.shiprocket_recommended_courier_id);
    return list
      .map((c) => ({
        courierId: num(c.courier_company_id) ?? 0,
        name: String(c.courier_name ?? 'Courier'),
        rate: num(c.rate) ?? num(c.freight_charge) ?? 0,
        codAvailable: Number(c.cod) === 1,
        etaDays: num(c.estimated_delivery_days),
        etd: typeof c.etd === 'string' ? c.etd : null,
        rating: num(c.rating),
        recommended: recommended !== null && num(c.courier_company_id) === recommended,
      }))
      .filter((c) => c.courierId > 0);
  }

  async createOrder(input: ProviderOrderInput): Promise<{ providerOrderId: string; providerShipmentId: string }> {
    const cfg = this.require();
    const { first, last } = splitName(input.customerName);
    const body = await this.request<{ order_id?: number | string; shipment_id?: number | string; message?: string }>(
      'POST',
      '/orders/create/adhoc',
      {
        order_id: input.orderNumber,
        order_date: fmtOrderDate(input.orderDate),
        pickup_location: cfg.pickupLocation,
        billing_customer_name: first,
        billing_last_name: last,
        billing_address: input.address.line1,
        billing_address_2: input.address.line2 ?? '',
        billing_city: input.address.city,
        billing_pincode: input.address.pincode,
        billing_state: input.address.state,
        billing_country: input.address.country || 'India',
        billing_email: input.customerEmail,
        billing_phone: input.customerPhone.replace(/\D/g, '').slice(-10),
        shipping_is_billing: true,
        order_items: input.items.map((i) => ({
          name: i.name.slice(0, 200),
          sku: i.sku.slice(0, 50),
          units: i.units,
          selling_price: i.sellingPrice,
        })),
        ...(input.storeName
          ? { reseller_name: input.storeName.slice(0, 100), comment: `${input.storeName} order ${input.orderNumber}`.slice(0, 200) }
          : {}),
        payment_method: input.paymentMethod === 'COD' ? 'COD' : 'Prepaid',
        shipping_charges: input.shippingCharges,
        total_discount: input.totalDiscount,
        sub_total: input.subTotal,
        length: input.lengthCm,
        breadth: input.widthCm,
        height: input.heightCm,
        weight: Number(input.weightKg.toFixed(3)),
      },
    );
    if (!body.order_id || !body.shipment_id) {
      throw new AppError(body.message || 'Shiprocket did not create the order', 502, 'SHIPPING_ERROR');
    }
    return { providerOrderId: String(body.order_id), providerShipmentId: String(body.shipment_id) };
  }

  async assignAwb(providerShipmentId: string, courierId: number | null) {
    const body = await this.request<{
      awb_assign_status?: number;
      message?: string;
      response?: {
        data?: {
          awb_code?: string;
          courier_company_id?: number;
          courier_name?: string;
          freight_charges?: number | string;
          awb_assign_error?: string;
        };
      };
    }>('POST', '/courier/assign/awb', {
      shipment_id: Number(providerShipmentId),
      ...(courierId ? { courier_id: courierId } : {}),
    });
    const data = body.response?.data;
    if (body.awb_assign_status !== 1 || !data?.awb_code) {
      throw new AppError(
        data?.awb_assign_error || body.message || 'Shiprocket could not assign an AWB',
        502,
        'SHIPPING_ERROR',
      );
    }
    return {
      awb: data.awb_code,
      courierId: num(data.courier_company_id),
      courierName: data.courier_name ?? null,
      freightCharge: num(data.freight_charges),
    };
  }

  async schedulePickup(providerShipmentId: string): Promise<{ scheduledAt: Date | null }> {
    const body = await this.request<{
      pickup_status?: number;
      response?: { pickup_scheduled_date?: string };
      message?: string;
    }>('POST', '/courier/generate/pickup', { shipment_id: [Number(providerShipmentId)] });
    if (body.pickup_status !== 1) {
      throw new AppError(body.message || 'Shiprocket could not schedule a pickup', 502, 'SHIPPING_ERROR');
    }
    return { scheduledAt: parseShiprocketDate(body.response?.pickup_scheduled_date) };
  }

  async label(providerShipmentIds: string[]): Promise<string> {
    const body = await this.request<{ label_created?: number; label_url?: string; response?: string }>(
      'POST',
      '/courier/generate/label',
      { shipment_id: providerShipmentIds.map(Number) },
    );
    if (!body.label_url) throw new AppError(body.response || 'Label not ready yet', 502, 'SHIPPING_ERROR');
    return body.label_url;
  }

  async manifest(providerShipmentIds: string[]): Promise<string> {
    const body = await this.request<{ manifest_url?: string; message?: string }>(
      'POST',
      '/manifests/generate',
      { shipment_id: providerShipmentIds.map(Number) },
    );
    if (!body.manifest_url) throw new AppError(body.message || 'Manifest not ready yet', 502, 'SHIPPING_ERROR');
    return body.manifest_url;
  }

  async invoice(providerOrderIds: string[]): Promise<string> {
    const body = await this.request<{ invoice_url?: string; message?: string }>('POST', '/orders/print/invoice', {
      ids: providerOrderIds,
    });
    if (!body.invoice_url) throw new AppError(body.message || 'Invoice not ready yet', 502, 'SHIPPING_ERROR');
    return body.invoice_url;
  }

  async cancel(providerOrderIds: string[]): Promise<void> {
    await this.request('POST', '/orders/cancel', { ids: providerOrderIds.map(Number) });
  }

  async track(awb: string): Promise<TrackingSnapshot> {
    const body = await this.request<{
      tracking_data?: {
        shipment_track?: Array<{ current_status?: string; edd?: string }>;
        shipment_track_activities?: Array<Record<string, unknown>> | null;
        etd?: string;
      };
    }>('GET', `/courier/track/awb/${encodeURIComponent(awb)}`);
    const t = body.tracking_data;
    const scans: TrackingScan[] = (t?.shipment_track_activities ?? [])
      .map((a) => {
        const occurredAt = parseShiprocketDate(a.date);
        const rawStatus = String(a['sr-status-label'] ?? a.status ?? a.activity ?? '').trim();
        if (!occurredAt || !rawStatus) return null;
        return {
          rawStatus,
          occurredAt,
          location: typeof a.location === 'string' ? a.location : null,
          description: typeof a.activity === 'string' ? a.activity : null,
        };
      })
      .filter((x): x is TrackingScan => x !== null);
    return {
      currentStatus: t?.shipment_track?.[0]?.current_status ?? null,
      etd: parseShiprocketDate(t?.etd ?? t?.shipment_track?.[0]?.edd),
      scans,
    };
  }

  // ---------------------------------------------------------------------------

  private require(): ShiprocketConfig {
    if (!this.config) throw new ServiceUnavailableError('Shiprocket is not configured');
    return this.config;
  }

  private async login(force = false): Promise<string> {
    if (!force && this.token && this.token.expiresAt > Date.now()) return this.token.value;
    if (this.loginFailure && this.loginFailure.retryAt > Date.now()) throw this.loginFailure.error;
    if (!this.loggingIn) {
      const cfg = this.require();
      this.loggingIn = (async () => {
        const res = await this.raw('POST', '/auth/login', { email: cfg.email, password: cfg.password }, null);
        const json = (await res.json().catch(() => null)) as { token?: string; message?: string } | null;
        if (!res.ok || !json?.token) {
          const error = new AppError(
            `Shiprocket login failed${json?.message ? `: ${json.message}` : ''}. Check SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD (API user).`,
            502,
            'SHIPPING_ERROR',
          );
          // Only a refused login (4xx) is held; a Shiprocket outage may retry at once.
          if (res.status >= 400 && res.status < 500) {
            this.loginFailure = { error, retryAt: Date.now() + LOGIN_RETRY_MS };
            console.error(`${error.message} Not retrying for ${LOGIN_RETRY_MS / 60000} minutes.`);
          }
          throw error;
        }
        this.loginFailure = null;
        this.token = { value: json.token, expiresAt: Date.now() + TOKEN_TTL_MS };
        return json.token;
      })().finally(() => {
        this.loggingIn = null;
      });
    }
    return this.loggingIn;
  }

  private async raw(method: string, path: string, payload: unknown, token: string | null): Promise<Response> {
    const cfg = this.require();
    try {
      return await fetch(`${cfg.baseUrl ?? 'https://apiv2.shiprocket.in/v1/external'}${path}`, {
        method,
        headers: {
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new AppError('Shiprocket is unreachable', 502, 'SHIPPING_ERROR');
    }
  }

  private async request<T>(
    method: string,
    path: string,
    payload?: unknown,
    opts: { notFoundIsEmpty?: boolean } = {},
  ): Promise<T> {
    let res = await this.raw(method, path, payload, await this.login());
    if (res.status === 401) {
      res = await this.raw(method, path, payload, await this.login(true));
    }
    const json = (await res.json().catch(() => null)) as (T & { message?: string; errors?: unknown }) | null;
    if (opts.notFoundIsEmpty && (res.status === 404 || res.status === 422)) {
      return (json ?? {}) as T;
    }
    if (!res.ok || !json) {
      const detail =
        json?.message ||
        (json?.errors ? JSON.stringify(json.errors).slice(0, 300) : '') ||
        `Shiprocket error (${res.status})`;
      throw new AppError(detail, 502, 'SHIPPING_ERROR');
    }
    return json;
  }
}

export function shiprocketConfigFromEnv(env: NodeJS.ProcessEnv): ShiprocketConfig | null {
  if (!env.SHIPROCKET_EMAIL || !env.SHIPROCKET_PASSWORD || !env.SHIPROCKET_PICKUP_LOCATION || !env.SHIPROCKET_PICKUP_PINCODE) {
    return null;
  }
  return {
    email: env.SHIPROCKET_EMAIL,
    password: env.SHIPROCKET_PASSWORD,
    pickupLocation: env.SHIPROCKET_PICKUP_LOCATION,
    pickupPincode: env.SHIPROCKET_PICKUP_PINCODE,
    webhookToken: env.SHIPROCKET_WEBHOOK_TOKEN || null,
  };
}
