import type { PaymentGatewayName } from '../types/order';

export interface GatewayOrder {
  id: string;
  /** Smallest currency unit (paise). */
  amount: number;
  currency: string;
}

export interface GatewayPayment {
  id: string;
  /** created, authorized, captured, refunded or failed. */
  status: string;
  /** Paise. */
  amount: number;
}

export interface GatewayRefund {
  id: string;
  status: string;
}

/**
 * An online payment provider. Amounts are always in the smallest currency
 * unit (paise for INR) at this boundary.
 */
export interface IPaymentGateway {
  readonly name: PaymentGatewayName;
  isConfigured(): boolean;
  /** Public key the storefront passes to the checkout widget. */
  publicKey(): string | null;
  createOrder(input: {
    amount: number;
    currency: string;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<GatewayOrder>;
  /** Signature the checkout widget returns after a successful payment. */
  verifyPaymentSignature(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    signature: string,
  ): boolean;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  /** Payment attempts on a gateway order, for reconciliation. */
  fetchOrderPayments(gatewayOrderId: string): Promise<GatewayPayment[]>;
  refund(input: {
    gatewayPaymentId: string;
    amount: number;
    notes?: Record<string, string>;
  }): Promise<GatewayRefund>;
}
