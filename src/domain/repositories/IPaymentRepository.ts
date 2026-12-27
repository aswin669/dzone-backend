import type { PrismaTransactionClient } from '../../utils/transaction';
import type { PaymentEntity, PaymentGatewayName } from '../types/order';

export interface IPaymentRepository {
  /**
   * Stores a gateway order, unless a simultaneous request already stored one
   * for this checkout and amount; then that one is returned.
   */
  createOrReuse(data: {
    checkoutId: string;
    gateway: PaymentGatewayName;
    gatewayOrderId: string;
    amount: number;
    currency: string;
  }): Promise<PaymentEntity>;
  /** An unpaid gateway order for this checkout and amount that can be reused. */
  findOpen(
    checkoutId: string,
    amount: number,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null>;
  findPaidByCheckout(
    checkoutId: string,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null>;
  findByGatewayOrderId(
    gatewayOrderId: string,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null>;
  /** CREATED -> PAID exactly once. Returns false if it was already paid. */
  markPaid(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    tx: PrismaTransactionClient,
  ): Promise<boolean>;
  recordFailure(gatewayOrderId: string, reason: string): Promise<void>;
  /** Unpaid gateway orders created in [from, to), oldest first. */
  findUnpaidCreatedBetween(from: Date, to: Date, limit: number): Promise<PaymentEntity[]>;
  findUnpaidByCheckout(checkoutId: string): Promise<PaymentEntity[]>;
  /** For each checkout, why its latest unpaid payment attempt failed (only those that failed). */
  lastFailureByCheckout(checkoutIds: string[]): Promise<Map<string, string>>;
}
