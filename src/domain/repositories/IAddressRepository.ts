import type { PrismaTransactionClient } from '../../utils/transaction';
import type { AddressEntity } from '../types/account';

export interface CreateAddressData {
  userId: string;
  name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
  type?: string;
  isDefault: boolean;
}

export interface UpdateAddressData {
  name?: string;
  phone?: string;
  line1?: string;
  line2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  type?: string;
  isDefault?: boolean;
}

export interface IAddressRepository {
  findByUser(userId: string): Promise<AddressEntity[]>;
  findByIdAndUser(
    id: string,
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity | null>;
  countByUser(userId: string, tx?: PrismaTransactionClient): Promise<number>;
  clearDefaultsForUser(
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  create(
    data: CreateAddressData,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity>;
  update(
    id: string,
    data: UpdateAddressData,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity>;
  delete(id: string, tx?: PrismaTransactionClient): Promise<void>;
  findLatestByUser(
    userId: string,
    tx?: PrismaTransactionClient,
  ): Promise<AddressEntity | null>;
}
