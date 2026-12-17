import {
  Prisma,
  RefundMethod as PrismaRefundMethod,
  RefundStatus as PrismaRefundStatus,
  type Refund,
} from '@prisma/client';

import type {
  CreateRefundData,
  IRefundRepository,
} from '../../domain/repositories/IRefundRepository';
import type {
  RefundEntity,
  RefundMethod,
  RefundRestockItem,
  RefundStatus,
} from '../../domain/types/order';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

export const REFUND_INCLUDE = {
  requestedBy: { select: { name: true } },
  processedBy: { select: { name: true } },
} as const;

type RefundRow = Refund & {
  requestedBy: { name: string } | null;
  processedBy: { name: string } | null;
};

export function mapRefund(row: RefundRow): RefundEntity {
  return {
    id: row.id,
    orderId: row.orderId,
    amount: Number(row.amount),
    reason: row.reason,
    status: row.status as RefundStatus,
    method: (row.method as RefundMethod | null) ?? null,
    restockItems: Array.isArray(row.restockItems)
      ? (row.restockItems as unknown as RefundRestockItem[])
      : [],
    restocked: row.restocked,
    gatewayRefundId: row.gatewayRefundId,
    gatewayStatus: row.gatewayStatus,
    gatewayStatusAt: row.gatewayStatusAt,
    reference: row.reference,
    note: row.note,
    requestedById: row.requestedById,
    requestedByName: row.requestedBy?.name ?? null,
    processedById: row.processedById,
    processedByName: row.processedBy?.name ?? null,
    createdAt: row.createdAt,
    processedAt: row.processedAt,
  };
}

export class RefundRepository implements IRefundRepository {
  async create(
    data: CreateRefundData,
    tx: PrismaTransactionClient,
  ): Promise<RefundEntity> {
    const row = await tx.refund.create({
      data: {
        orderId: data.orderId,
        amount: data.amount,
        reason: data.reason,
        restockItems: data.restockItems.length
          ? (data.restockItems as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        note: data.note ?? null,
        requestedById: data.requestedById,
      },
      include: REFUND_INCLUDE,
    });
    return mapRefund(row);
  }

  async findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<RefundEntity | null> {
    const row = await (tx ?? prisma).refund.findUnique({
      where: { id },
      include: REFUND_INCLUDE,
    });
    return row ? mapRefund(row) : null;
  }

  async findByOrder(
    orderId: string,
    tx?: PrismaTransactionClient,
  ): Promise<RefundEntity[]> {
    const rows = await (tx ?? prisma).refund.findMany({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
      include: REFUND_INCLUDE,
    });
    return rows.map(mapRefund);
  }

  async recordGatewayStatus(
    gatewayRefundId: string,
    status: string,
  ): Promise<{ refund: RefundEntity; changed: boolean } | null> {
    const existing = await prisma.refund.findUnique({ where: { gatewayRefundId } });
    if (!existing) return null;
    const changed = existing.gatewayStatus !== status;
    const row = await prisma.refund.update({
      where: { gatewayRefundId },
      data: changed ? { gatewayStatus: status, gatewayStatusAt: new Date() } : {},
      include: REFUND_INCLUDE,
    });
    return { refund: mapRefund(row), changed };
  }

  async findByGatewayRefundId(
    gatewayRefundId: string,
  ): Promise<RefundEntity | null> {
    const row = await prisma.refund.findUnique({
      where: { gatewayRefundId },
      include: REFUND_INCLUDE,
    });
    return row ? mapRefund(row) : null;
  }

  async transition(
    id: string,
    from: RefundStatus,
    to: RefundStatus,
    tx?: PrismaTransactionClient,
  ): Promise<boolean> {
    const { count } = await (tx ?? prisma).refund.updateMany({
      where: { id, status: from as PrismaRefundStatus },
      data: { status: to as PrismaRefundStatus },
    });
    return count === 1;
  }

  async markProcessed(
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
  ): Promise<RefundEntity> {
    const row = await tx.refund.update({
      where: { id },
      data: {
        status: PrismaRefundStatus.PROCESSED,
        method: data.method as PrismaRefundMethod,
        processedById: data.processedById,
        gatewayRefundId: data.gatewayRefundId ?? null,
        reference: data.reference ?? null,
        ...(data.note !== undefined ? { note: data.note } : {}),
        restocked: data.restocked,
        processedAt: new Date(),
      },
      include: REFUND_INCLUDE,
    });
    return mapRefund(row);
  }

  async markRejected(
    id: string,
    data: { processedById: string | null; note: string | null },
    tx?: PrismaTransactionClient,
  ): Promise<RefundEntity | null> {
    const client = tx ?? prisma;
    const { count } = await client.refund.updateMany({
      where: { id, status: PrismaRefundStatus.PENDING },
      data: {
        status: PrismaRefundStatus.REJECTED,
        processedById: data.processedById,
        note: data.note,
        processedAt: new Date(),
      },
    });
    if (count === 0) return null;
    return this.findById(id, tx);
  }

  async releaseClaim(id: string, note: string): Promise<void> {
    await prisma.refund.updateMany({
      where: { id, status: PrismaRefundStatus.PROCESSING },
      data: { status: PrismaRefundStatus.PENDING, note },
    });
  }
}
