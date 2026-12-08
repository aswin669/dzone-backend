import type {
  CouponFilter,
  CreateCouponData,
  ICouponRepository,
  UpdateCouponData,
} from '../../../domain/repositories/ICouponRepository';
import type {
  ICouponService,
  ValidateCouponInput,
} from '../../../domain/services/ICouponService';
import type {
  CouponEntity,
  CouponValidationResult,
} from '../../../domain/types/marketing';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';

export class CouponService implements ICouponService {
  constructor(private readonly couponRepo: ICouponRepository) {}

  async validateCoupon(
    input: ValidateCouponInput,
  ): Promise<CouponValidationResult> {
    const coupon = await this.couponRepo.findByCode(input.code);
    if (!coupon || !coupon.isActive) {
      throw new NotFoundError('Invalid or inactive coupon code');
    }

    if (coupon.store && input.store && coupon.store !== input.store) {
      throw new BadRequestError('Coupon is not valid for this store');
    }

    if (coupon.expiryDate < new Date()) {
      throw new BadRequestError('Coupon has expired');
    }

    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestError('Coupon usage limit reached');
    }

    if (input.subtotal < coupon.minOrder) {
      throw new BadRequestError(
        `Minimum order of ₹${coupon.minOrder} required for this coupon`,
      );
    }

    let discount =
      coupon.type === 'PERCENTAGE'
        ? Math.round((input.subtotal * coupon.value) / 100)
        : coupon.value;

    if (coupon.maxDiscount !== null) {
      discount = Math.min(discount, coupon.maxDiscount);
    }
    discount = Math.min(discount, input.subtotal);

    return {
      valid: true,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      discount,
    };
  }

  async listCoupons(filter: CouponFilter): Promise<CouponEntity[]> {
    return this.couponRepo.findMany(filter);
  }

  async createCoupon(input: CreateCouponData): Promise<CouponEntity> {
    const existing = await this.couponRepo.findByCode(input.code);
    if (existing) {
      throw new ConflictError(`Coupon code "${existing.code}" already exists`);
    }
    return this.couponRepo.create(input);
  }

  async updateCoupon(
    id: string,
    input: UpdateCouponData,
  ): Promise<CouponEntity> {
    const existing = await this.couponRepo.findById(id);
    if (!existing) throw new NotFoundError('Coupon not found');

    if (input.code) {
      const normalized = input.code.trim().toUpperCase();
      if (normalized !== existing.code) {
        const dup = await this.couponRepo.findByCode(normalized);
        if (dup && dup.id !== id) {
          throw new ConflictError(`Coupon code "${normalized}" already exists`);
        }
      }
    }

    return this.couponRepo.update(id, input);
  }

  async deleteCoupon(id: string): Promise<void> {
    const existing = await this.couponRepo.findById(id);
    if (!existing) throw new NotFoundError('Coupon not found');
    await this.couponRepo.delete(id);
  }
}
