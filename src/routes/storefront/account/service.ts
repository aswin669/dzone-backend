import type { IAddressRepository } from '../../../domain/repositories/IAddressRepository';
import type { IUserRepository } from '../../../domain/repositories/IUserRepository';
import type {
  CreateAddressInput,
  IAccountService,
  UpdateAddressInput,
  UpdateProfileInput,
} from '../../../domain/services/IAccountService';
import type {
  AddressEntity,
  CustomerProfile,
} from '../../../domain/types/account';
import { NotFoundError } from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';

export class AccountService implements IAccountService {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly addressRepo: IAddressRepository,
  ) {}

  async getMyProfile(userId: string): Promise<CustomerProfile> {
    const profile = await this.userRepo.findProfileById(userId);
    if (!profile) {
      throw new NotFoundError('User not found');
    }
    return profile;
  }

  async updateMyProfile(
    userId: string,
    input: UpdateProfileInput,
  ): Promise<CustomerProfile> {
    const existing = await this.userRepo.findById(userId);
    if (!existing) {
      throw new NotFoundError('User not found');
    }
    return this.userRepo.updateProfile(userId, input);
  }

  async listAddresses(userId: string): Promise<AddressEntity[]> {
    return this.addressRepo.findByUser(userId);
  }

  async createAddress(
    userId: string,
    input: CreateAddressInput,
  ): Promise<AddressEntity> {
    return runTransaction(async (tx) => {
      const existingCount = await this.addressRepo.countByUser(userId, tx);
      const makeDefault = Boolean(input.isDefault) || existingCount === 0;

      if (makeDefault) {
        await this.addressRepo.clearDefaultsForUser(userId, tx);
      }

      return this.addressRepo.create(
        {
          userId,
          name: input.name,
          phone: input.phone,
          line1: input.line1,
          line2: input.line2 ?? null,
          city: input.city,
          state: input.state,
          postalCode: input.postalCode,
          country: input.country ?? 'India',
          type: input.type ?? 'Home',
          isDefault: makeDefault,
        },
        tx,
      );
    });
  }

  async updateAddress(
    userId: string,
    addressId: string,
    input: UpdateAddressInput,
  ): Promise<AddressEntity> {
    return runTransaction(async (tx) => {
      const existing = await this.addressRepo.findByIdAndUser(
        addressId,
        userId,
        tx,
      );
      if (!existing) {
        throw new NotFoundError('Address not found');
      }

      if (input.isDefault === true) {
        await this.addressRepo.clearDefaultsForUser(userId, tx);
      }

      return this.addressRepo.update(addressId, input, tx);
    });
  }

  async deleteAddress(userId: string, addressId: string): Promise<void> {
    await runTransaction(async (tx) => {
      const existing = await this.addressRepo.findByIdAndUser(
        addressId,
        userId,
        tx,
      );
      if (!existing) {
        throw new NotFoundError('Address not found');
      }

      await this.addressRepo.delete(addressId, tx);

      if (existing.isDefault) {
        const next = await this.addressRepo.findLatestByUser(userId, tx);
        if (next) {
          await this.addressRepo.update(next.id, { isDefault: true }, tx);
        }
      }
    });
  }
}
