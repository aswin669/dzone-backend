import { PrismaClient } from '@prisma/client';

import { prisma } from '../infrastructure/prisma';

export type PrismaTransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

/**
 * Executes multi-step database writes inside a single Prisma transaction.
 */
export async function runTransaction<T>(
  fn: (tx: PrismaTransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => fn(tx));
}
