import type { StoreSlug } from '../domain/types/catalog';
import type { CouponEntity } from '../domain/types/marketing';
import { BadRequestError, NotFoundError } from './errors';

/**
 * Coupon rules shared by the /api/coupons/validate preview and checkout, so
 * the price a customer is shown is the price they are charged.
 */
export function assertCouponUsable(
  coupon: CouponEntity | null,
  now: Date = new Date(),
): asserts coupon is CouponEntity {
  if (!coupon || !coupon.isActive) {
    throw new NotFoundError('Invalid or inactive coupon code');
  }
  if (coupon.expiryDate < now) {
    throw new BadRequestError('Coupon has expired');
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw new BadRequestError('Coupon usage limit reached');
  }
}

/** A coupon scoped to one storefront only applies to that storefront. */
export function couponAppliesToStore(
  coupon: CouponEntity,
  store: StoreSlug,
): boolean {
  return coupon.store === null || coupon.store === store;
}

export function assertCouponMinOrder(
  coupon: CouponEntity,
  subtotal: number,
): void {
  if (subtotal < coupon.minOrder) {
    throw new BadRequestError(
      `Minimum order of ₹${coupon.minOrder} required for this coupon`,
    );
  }
}

export function computeCouponDiscount(
  coupon: CouponEntity,
  subtotal: number,
): number {
  let discount =
    coupon.type === 'PERCENTAGE'
      ? Math.round((subtotal * coupon.value) / 100)
      : coupon.value;
  if (coupon.maxDiscount !== null) {
    discount = Math.min(discount, coupon.maxDiscount);
  }
  return Math.max(0, Math.min(discount, subtotal));
}

/**
 * Splits a discount across orders in proportion to their subtotals. Amounts
 * are rounded to paise and the last share absorbs rounding so the parts sum
 * exactly to `total`.
 */
export function allocateDiscount(
  total: number,
  subtotals: number[],
): number[] {
  const base = subtotals.reduce((sum, s) => sum + s, 0);
  if (base <= 0 || total <= 0) return subtotals.map(() => 0);

  const shares: number[] = [];
  let allocated = 0;
  subtotals.forEach((subtotal, i) => {
    if (i === subtotals.length - 1) {
      shares.push(Number((total - allocated).toFixed(2)));
      return;
    }
    const share = Number(((total * subtotal) / base).toFixed(2));
    shares.push(share);
    allocated = Number((allocated + share).toFixed(2));
  });
  return shares;
}

export function assertCouponCustomerLimit(coupon: CouponEntity, uses: number): void {
  if (coupon.perCustomerLimit !== null && uses >= coupon.perCustomerLimit) {
    throw new BadRequestError(
      coupon.perCustomerLimit === 1
        ? 'You have already used this coupon'
        : `You can use this coupon ${coupon.perCustomerLimit} times only`,
    );
  }
}
