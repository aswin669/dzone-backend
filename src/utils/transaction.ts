import { PrismaClient } from '@prisma/client';

import { prisma } from '../infrastructure/prisma';

export type PrismaTransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

/**
 * Prisma's defaults (2 s to start, 5 s to finish) are too short when the
 * server and the database are in different regions: placing an order makes
 * a dozen or more round trips, and the transaction was being cut off.
 */
export const TX_OPTIONS = {
  maxWait: Number(process.env.DB_TX_MAX_WAIT_MS ?? 10_000),
  timeout: Number(process.env.DB_TX_TIMEOUT_MS ?? 30_000),
};

/**
 * Executes multi-step database writes inside a single Prisma transaction.
 */
export async function runTransaction<T>(
  fn: (tx: PrismaTransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => fn(tx), TX_OPTIONS);
}
