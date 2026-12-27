import {
  PaymentAttemptStatus as PrismaPaymentAttemptStatus,
  PaymentGateway as PrismaPaymentGateway,
  type Payment,
} from '@prisma/client';

import type { IPaymentRepository } from '../../domain/repositories/IPaymentRepository';
import type {
  PaymentAttemptStatus,
  PaymentEntity,
  PaymentGatewayName,
} from '../../domain/types/order';
import {
  type PrismaTransactionClient,
  runTransaction,
} from '../../utils/transaction';
import { prisma } from '../prisma';

export function mapPayment(row: Payment): PaymentEntity {
  return {
    id: row.id,
    checkoutId: row.checkoutId,
    gateway: row.gateway as PaymentGatewayName,
    gatewayOrderId: row.gatewayOrderId,
    gatewayPaymentId: row.gatewayPaymentId,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status as PaymentAttemptStatus,
    failureReason: row.failureReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PaymentRepository implements IPaymentRepository {
  async createOrReuse(data: {
    checkoutId: string;
    gateway: PaymentGatewayName;
    gatewayOrderId: string;
    amount: number;
    currency: string;
  }): Promise<PaymentEntity> {
    return runTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${data.checkoutId}))`;
      const open = await this.findOpen(data.checkoutId, data.amount, tx);
      if (open) return open;
      const row = await tx.payment.create({
        data: {
          checkoutId: data.checkoutId,
          gateway: data.gateway as PrismaPaymentGateway,
          gatewayOrderId: data.gatewayOrderId,
          amount: data.amount,
          currency: data.currency,
        },
      });
      return mapPayment(row);
    });
  }

  async findOpen(
    checkoutId: string,
    amount: number,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null> {
    const row = await (tx ?? prisma).payment.findFirst({
      where: {
        checkoutId,
        amount,
        status: PrismaPaymentAttemptStatus.CREATED,
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapPayment(row) : null;
  }

  async findPaidByCheckout(
    checkoutId: string,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null> {
    const row = await (tx ?? prisma).payment.findFirst({
      where: { checkoutId, status: PrismaPaymentAttemptStatus.PAID },
      orderBy: { updatedAt: 'desc' },
    });
    return row ? mapPayment(row) : null;
  }

  async findByGatewayOrderId(
    gatewayOrderId: string,
    tx?: PrismaTransactionClient,
  ): Promise<PaymentEntity | null> {
    const row = await (tx ?? prisma).payment.findUnique({
      where: { gatewayOrderId },
    });
    return row ? mapPayment(row) : null;
  }

  async markPaid(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    tx: PrismaTransactionClient,
  ): Promise<boolean> {
    const { count } = await tx.payment.updateMany({
      where: { gatewayOrderId, status: PrismaPaymentAttemptStatus.CREATED },
      data: {
        status: PrismaPaymentAttemptStatus.PAID,
        gatewayPaymentId,
        failureReason: null,
      },
    });
    return count === 1;
  }

  async findUnpaidCreatedBetween(from: Date, to: Date, limit: number): Promise<PaymentEntity[]> {
    const rows = await prisma.payment.findMany({
      where: {
        status: PrismaPaymentAttemptStatus.CREATED,
        createdAt: { gte: from, lt: to },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(mapPayment);
  }

  async findUnpaidByCheckout(checkoutId: string): Promise<PaymentEntity[]> {
    const rows = await prisma.payment.findMany({
      where: { checkoutId, status: PrismaPaymentAttemptStatus.CREATED },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapPayment);
  }

  async lastFailureByCheckout(checkoutIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!checkoutIds.length) return out;
    const rows = await prisma.payment.findMany({
      where: { checkoutId: { in: checkoutIds }, status: PrismaPaymentAttemptStatus.CREATED, failureReason: { not: null } },
      orderBy: { updatedAt: 'desc' },
      select: { checkoutId: true, failureReason: true },
    });
    for (const r of rows) {
      if (r.failureReason && !out.has(r.checkoutId)) out.set(r.checkoutId, r.failureReason);
    }
    return out;
  }

  async recordFailure(gatewayOrderId: string, reason: string): Promise<void> {
    await prisma.payment.updateMany({
      where: { gatewayOrderId, status: PrismaPaymentAttemptStatus.CREATED },
      data: { failureReason: reason.slice(0, 500) },
    });
  }
}
