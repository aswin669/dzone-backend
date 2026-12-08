import type { AddressEntity, CustomerProfile } from '../types/account';

export interface UpdateProfileInput {
  name?: string;
  phone?: string | null;
  avatar?: string | null;
}

export interface CreateAddressInput {
  name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
  type?: string;
  isDefault?: boolean;
}

export type UpdateAddressInput = Partial<CreateAddressInput>;

export interface IAccountService {
  getMyProfile(userId: string): Promise<CustomerProfile>;
  updateMyProfile(
    userId: string,
    input: UpdateProfileInput,
  ): Promise<CustomerProfile>;
  listAddresses(userId: string): Promise<AddressEntity[]>;
  createAddress(
    userId: string,
    input: CreateAddressInput,
  ): Promise<AddressEntity>;
  updateAddress(
    userId: string,
    addressId: string,
    input: UpdateAddressInput,
  ): Promise<AddressEntity>;
  deleteAddress(userId: string, addressId: string): Promise<void>;
}
