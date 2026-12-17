import type { PrismaTransactionClient } from '../../utils/transaction';
import type {
  RefundEntity,
  RefundMethod,
  RefundRestockItem,
  RefundStatus,
} from '../types/order';

export interface CreateRefundData {
  orderId: string;
  amount: number;
  reason: string;
  restockItems: RefundRestockItem[];
  note?: string | null;
  requestedById: string | null;
}

export interface IRefundRepository {
  create(data: CreateRefundData, tx: PrismaTransactionClient): Promise<RefundEntity>;
  findById(id: string, tx?: PrismaTransactionClient): Promise<RefundEntity | null>;
  findByOrder(orderId: string, tx?: PrismaTransactionClient): Promise<RefundEntity[]>;
  findByGatewayRefundId(gatewayRefundId: string): Promise<RefundEntity | null>;
  /** Stores what a refund webhook reported; `changed` is false for a repeat. */
  recordGatewayStatus(
    gatewayRefundId: string,
    status: string,
  ): Promise<{ refund: RefundEntity; changed: boolean } | null>;
  /**
   * Moves a refund from one status to another only if it is still in `from`.
   * Returns false when another request changed it first.
   */
  transition(
    id: string,
    from: RefundStatus,
    to: RefundStatus,
    tx?: PrismaTransactionClient,
  ): Promise<boolean>;
  markProcessed(
    id: string,
    data: {
      method: RefundMethod;
      processedById: string | null;
      gatewayRefundId?: string | null;
      reference?: string | null;
      note?: string | null;
      restocked: boolean;
    },
    tx: PrismaTransactionClient,
  ): Promise<RefundEntity>;
  markRejected(
    id: string,
    data: { processedById: string | null; note: string | null },
    tx?: PrismaTransactionClient,
  ): Promise<RefundEntity | null>;
  /** Puts a PROCESSING refund back to PENDING after a failed gateway call. */
  releaseClaim(id: string, note: string): Promise<void>;
}
