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
  assertCouponCustomerLimit,
  assertCouponMinOrder,
  assertCouponUsable,
  computeCouponDiscount,
  couponAppliesToStore,
} from '../../../utils/coupon';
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
    assertCouponUsable(coupon);

    if (input.store && !couponAppliesToStore(coupon, input.store)) {
      throw new BadRequestError('Coupon is not valid for this store');
    }

    if (input.userId && coupon.perCustomerLimit !== null) {
      assertCouponCustomerLimit(
        coupon,
        await this.couponRepo.countCustomerUses(coupon.id, { userId: input.userId, email: null }),
      );
    }

    assertCouponMinOrder(coupon, input.subtotal);
    const discount = computeCouponDiscount(coupon, input.subtotal);

    return {
      valid: true,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      discount,
    };
  }

  private assertPercentage(type: CouponEntity['type'], value: number): void {
    if (type === 'PERCENTAGE' && value > 100) {
      throw new BadRequestError('A percentage coupon cannot exceed 100%');
    }
  }

  async listCoupons(filter: CouponFilter): Promise<CouponEntity[]> {
    return this.couponRepo.findMany(filter);
  }

  async createCoupon(input: CreateCouponData): Promise<CouponEntity> {
    this.assertPercentage(input.type, input.value);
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
    this.assertPercentage(input.type ?? existing.type, input.value ?? existing.value);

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
