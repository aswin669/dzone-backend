import { Address } from '@prisma/client';

import type {
  CreateAddressData,
  IAddressRepository,
  UpdateAddressData,
} from '../../domain/repositories/IAddressRepository';
import type { AddressEntity } from '../../domain/types/account';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

function mapAddress(row: Address): AddressEntity {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    country: row.country,
    type: row.type,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class AddressRepository implements IAddressRepository {
  async findByUser(userId: string): Promise<AddressEntity[]> {
    const rows = await prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapAddress);
  }

  async findByIdAndUser(
    id: string,
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity | null> {
    const client = tx ?? prisma;
    const row = await client.address.findFirst({
      where: { id, userId },
    });
    return row ? mapAddress(row) : null;
  }

  async countByUser(
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<number> {
    const client = tx ?? prisma;
    return client.address.count({ where: { userId } });
  }

  async clearDefaultsForUser(
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.address.updateMany({
      where: { userId },
      data: { isDefault: false },
    });
  }

  async create(
    data: CreateAddressData,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity> {
    const client = tx ?? prisma;
    const row = await client.address.create({
      data: {
        userId: data.userId,
        name: data.name,
        phone: data.phone,
        line1: data.line1,
        line2: data.line2 ?? null,
        city: data.city,
        state: data.state,
        postalCode: data.postalCode,
        country: data.country ?? 'India',
        type: data.type ?? 'Home',
        isDefault: data.isDefault,
      },
    });
    return mapAddress(row);
  }

  async update(
    id: string,
    data: UpdateAddressData,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity> {
    const client = tx ?? prisma;
    const row = await client.address.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.line1 !== undefined ? { line1: data.line1 } : {}),
        ...(data.line2 !== undefined ? { line2: data.line2 } : {}),
        ...(data.city !== undefined ? { city: data.city } : {}),
        ...(data.state !== undefined ? { state: data.state } : {}),
        ...(data.postalCode !== undefined ? { postalCode: data.postalCode } : {}),
        ...(data.country !== undefined ? { country: data.country } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
      },
    });
    return mapAddress(row);
  }

  async delete(id: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.address.delete({ where: { id } });
  }

  async findLatestByUser(
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity | null> {
    const client = tx ?? prisma;
    const row = await client.address.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapAddress(row) : null;
  }
}
