import crypto from 'crypto';

import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type {
  ClickListFilter,
  CommissionListFilter,
  CommissionState,
  DateRange,
  IAffiliateRepository,
  InfluencerListFilter,
  PayoutListFilter,
} from '../../../domain/repositories/IAffiliateRepository';
import type {
  AffiliateClickRow,
  AffiliateOverview,
  AffiliateReferralInput,
  CommissionEntity,
  InfluencerCoupon,
  InfluencerDetail,
  InfluencerEntity,
  InfluencerStatus,
  InfluencerWithStats,
  OrderAffiliateInfo,
  PayoutEntity,
  PayoutMethod,
  SocialProfile,
} from '../../../domain/types/affiliate';
import type { PaginatedResult, StoreSlug } from '../../../domain/types/catalog';
import type { CouponType } from '../../../domain/types/marketing';
import type { EmailOutbox } from '../../../services/email/EmailOutbox';
import { influencerSuspendedEmail } from '../../../services/email/templates';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';
import { type PrismaTransactionClient, runTransaction } from '../../../utils/transaction';

const round2 = (n: number) => Number(n.toFixed(2));
const DAY_MS = 24 * 60 * 60 * 1000;
/** Repeat visits by one visitor through one code inside this window reuse the click. */
const CLICK_DEDUPE_MS = 30 * 60 * 1000;
const PAYABLE_ORDER_PAYMENT = ['PAID', 'PARTIALLY_REFUNDED'];

export interface AffiliateConfig {
  /** Days after delivery before a commission can be approved (return window). */
  lockDays: number;
  /** Salt for hashing visitor IPs; never store raw IPs. */
  ipSalt: string;
}

export function affiliateConfigFromEnv(env: NodeJS.ProcessEnv): AffiliateConfig {
  const lockDays = Number(env.AFFILIATE_LOCK_DAYS ?? 7);
  return {
    lockDays: Number.isFinite(lockDays) && lockDays >= 0 ? lockDays : 7,
    ipSalt: env.AFFILIATE_IP_SALT ?? env.JWT_SECRET ?? 'dzone-affiliate',
  };
}

/** An order as checkout created it, for attribution. */
export interface AttributableOrder {
  id: string;
  store: StoreSlug;
  subtotal: number;
  discount: number;
  total: number;
  couponId: string | null;
}

export interface CreateInfluencerInput {
  name: string;
  email: string;
  phone?: string | null;
  avatar?: string | null;
  city?: string | null;
  country?: string | null;
  niche?: string | null;
  notes?: string | null;
  referralCode?: string | null;
  commissionRate: number;
  cookieDays: number;
  socialProfiles?: SocialProfile[];
}

export type UpdateInfluencerInput = Partial<Omit<CreateInfluencerInput, 'referralCode'>> & {
  referralCode?: string;
};

export interface CreateCouponInput {
  influencerId: string;
  code: string;
  store: StoreSlug | null;
  type: CouponType;
  value: number;
  minOrder?: number;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  expiryDate: Date;
}

export interface CreatePayoutInput {
  influencerId: string;
  commissionIds: string[];
  method: PayoutMethod;
  transactionRef?: string | null;
  notes?: string | null;
  markPaid: boolean;
}

export interface TrackClickInput {
  code: string;
  store: StoreSlug;
  visitorId: string;
  landingPath?: string | null;
  referrer?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

type Actor = { adminUserId: string | null };

/** Turns a name into a referral code: "Aarav Mehta" -> "DZ-AARAVMEHTA". */
export function referralCodeFromName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return `DZ-${slug || 'PARTNER'}`;
}

/**
 * The affiliate programme:
 * - clicks are recorded only for ACTIVE influencers;
 * - at checkout an influencer coupon wins, otherwise a referral click inside
 *   the influencer's cookie window; self-referral earns nothing;
 * - commission = rate x (subtotal - discount), shipping excluded, PENDING
 *   until the order is delivered and the return window passes, then APPROVED;
 * - cancelling reverses it, refunds reduce it pro-rata (reverse when full);
 * - payouts take only APPROVED commissions and mark them PAID.
 */
export class AffiliateService {
  constructor(
    private readonly repo: IAffiliateRepository,
    private readonly config: AffiliateConfig,
    private readonly auditRepo?: IAuditAndOperationsRepository,
    private readonly outbox?: EmailOutbox,
  ) {}

  // -------------------------------------------------------------------------
  // Storefront
  // -------------------------------------------------------------------------

  /** Returns null (no tracking) for unknown or non-active codes. */
  async trackClick(
    input: TrackClickInput,
  ): Promise<{ clickId: string; code: string; cookieDays: number } | null> {
    const influencer = await this.repo.findInfluencerByCode(input.code);
    if (!influencer || influencer.status !== 'ACTIVE') return null;

    const recent = await this.repo.findRecentClick(
      input.visitorId,
      influencer.id,
      new Date(Date.now() - CLICK_DEDUPE_MS),
    );
    const click =
      recent ??
      (await this.repo.createClick({
        influencerId: influencer.id,
        store: input.store,
        visitorId: input.visitorId,
        landingPath: input.landingPath?.slice(0, 500) ?? null,
        referrer: input.referrer?.slice(0, 500) ?? null,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
        ipHash: input.ip
          ? crypto.createHash('sha256').update(`${this.config.ipSalt}:${input.ip}`).digest('hex')
          : null,
      }));

    return { clickId: click.id, code: influencer.referralCode, cookieDays: influencer.cookieDays };
  }

  // -------------------------------------------------------------------------
  // Checkout and order lifecycle (called inside the order's transaction)
  // -------------------------------------------------------------------------

  /** An influencer's coupon stops working while the influencer is not ACTIVE. */
  async assertCouponUsable(couponId: string, tx: PrismaTransactionClient): Promise<void> {
    const link = await this.repo.findCouponInfluencer(couponId, tx);
    if (link && link.status !== 'ACTIVE') {
      throw new BadRequestError('Coupon is no longer active');
    }
  }

  async attributeOrders(
    orders: AttributableOrder[],
    ctx: { customerEmail: string; referral?: AffiliateReferralInput | null },
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const email = ctx.customerEmail.trim().toLowerCase();
    const linkTarget = await this.resolveReferral(ctx.referral ?? null, tx);

    for (const order of orders) {
      let influencer: InfluencerEntity | null = null;
      let source: 'COUPON' | 'LINK' = 'LINK';
      let clickId: string | null = null;

      if (order.couponId) {
        const link = await this.repo.findCouponInfluencer(order.couponId, tx);
        if (link && link.status === 'ACTIVE') {
          influencer = await this.repo.findInfluencerById(link.influencerId, tx);
          source = 'COUPON';
        }
      }
      if (!influencer && linkTarget) {
        influencer = linkTarget.influencer;
        clickId = linkTarget.clickId;
      }
      if (!influencer || influencer.email === email) continue;

      const baseAmount = round2(Math.max(0, order.subtotal - order.discount));
      await this.repo.createCommission(
        {
          orderId: order.id,
          influencerId: influencer.id,
          store: order.store,
          source,
          clickId,
          couponId: source === 'COUPON' ? order.couponId : null,
          orderTotal: order.total,
          baseAmount,
          rate: influencer.commissionRate,
          amount: round2((baseAmount * influencer.commissionRate) / 100),
        },
        tx,
      );
    }
  }

  /** A referral counts only with a real click for that code, inside its cookie window. */
  private async resolveReferral(
    referral: AffiliateReferralInput | null,
    tx: PrismaTransactionClient,
  ): Promise<{ influencer: InfluencerEntity; clickId: string } | null> {
    if (!referral?.code || !referral.clickId) return null;
    const influencer = await this.repo.findInfluencerByCode(referral.code, tx);
    if (!influencer || influencer.status !== 'ACTIVE') return null;
    const click = await this.repo.findClick(referral.clickId, tx);
    if (!click || click.influencerId !== influencer.id) return null;
    if (Date.now() - click.createdAt.getTime() > influencer.cookieDays * DAY_MS) return null;
    return { influencer, clickId: click.id };
  }

  async onOrderCancelled(orderId: string, reason: string, tx: PrismaTransactionClient): Promise<void> {
    const c = await this.repo.lockCommissionByOrder(orderId, tx);
    if (!c || (c.status !== 'PENDING' && c.status !== 'APPROVED')) return;
    await this.reverse(c, `Order cancelled: ${reason}`.slice(0, 300), tx);
  }

  async onOrderDelivered(orderId: string, deliveredAt: Date, tx: PrismaTransactionClient): Promise<void> {
    const c = await this.repo.lockCommissionByOrder(orderId, tx);
    if (!c || c.status !== 'PENDING') return;
    await this.repo.updateCommission(
      c.id,
      { lockUntil: new Date(deliveredAt.getTime() + this.config.lockDays * DAY_MS) },
      tx,
    );
  }

  /** Refunds reduce the commission in proportion; a full refund reverses it. */
  async onRefundProcessed(
    orderId: string,
    processedRefundTotal: number,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const c = await this.repo.lockCommissionByOrder(orderId, tx);
    if (!c || (c.status !== 'PENDING' && c.status !== 'APPROVED')) return;

    const refunded = round2(Math.min(processedRefundTotal, c.orderTotal));
    if (c.orderTotal <= 0 || refunded >= c.orderTotal) {
      await this.repo.updateCommission(c.id, { refundedAmount: refunded }, tx);
      await this.reverse(c, 'Order fully refunded', tx);
      return;
    }

    const amount = round2(
      ((c.baseAmount * c.rate) / 100) * (1 - refunded / c.orderTotal),
    );
    await this.repo.updateCommission(c.id, { amount, refundedAmount: refunded }, tx);
    if (c.payoutId && c.payoutStatus === 'PENDING') {
      const payout = await this.repo.lockPayout(c.payoutId, tx);
      if (payout) {
        await this.repo.updatePayout(
          payout.id,
          { amount: round2(payout.amount - c.amount + amount) },
          tx,
        );
      }
    }
  }

  private async reverse(c: CommissionState, reason: string, tx: PrismaTransactionClient): Promise<void> {
    await this.repo.updateCommission(
      c.id,
      {
        status: 'REVERSED',
        reversedAt: new Date(),
        reversedReason: reason,
        payoutId: c.payoutStatus === 'PENDING' ? null : c.payoutId,
      },
      tx,
    );
    if (c.payoutId && c.payoutStatus === 'PENDING') {
      const payout = await this.repo.lockPayout(c.payoutId, tx);
      if (payout) {
        const remaining = await this.repo.payoutCommissionIds(payout.id, tx);
        await this.repo.updatePayout(
          payout.id,
          remaining.length === 0
            ? { amount: 0, status: 'CANCELLED', notes: 'Cancelled: every commission in it was reversed' }
            : { amount: round2(Math.max(0, payout.amount - c.amount)) },
          tx,
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // Admin: influencers
  // -------------------------------------------------------------------------

  listInfluencers(filter: InfluencerListFilter): Promise<PaginatedResult<InfluencerWithStats>> {
    return this.repo.listInfluencers(filter);
  }

  async getInfluencer(id: string, store?: StoreSlug): Promise<InfluencerDetail> {
    const influencer = await this.repo.findInfluencerById(id);
    if (!influencer) throw new NotFoundError('Influencer not found');
    const [stats, monthly, coupons] = await Promise.all([
      this.repo.influencerStats([id], store),
      this.repo.influencerMonthly(id, 6, store),
      this.repo.listInfluencerCoupons({ influencerId: id }),
    ]);
    return {
      ...influencer,
      stats: stats.get(id) ?? { clicks: 0, orders: 0, revenue: 0, pending: 0, approved: 0, paid: 0 },
      monthly,
      coupons,
    };
  }

  async createInfluencer(input: CreateInfluencerInput, actor: Actor): Promise<InfluencerEntity> {
    const email = input.email.trim().toLowerCase();
    if (await this.repo.findInfluencerByEmail(email)) {
      throw new ConflictError('An influencer with this email already exists');
    }

    let referralCode: string;
    if (input.referralCode) {
      referralCode = input.referralCode.trim().toUpperCase();
      if (await this.repo.isReferralCodeTaken(referralCode)) {
        throw new ConflictError(`Referral code ${referralCode} is already in use`);
      }
    } else {
      referralCode = await this.freeCode(referralCodeFromName(input.name));
    }

    const created = await this.repo.createInfluencer({
      ...input,
      email,
      referralCode,
      createdById: actor.adminUserId,
    });
    await this.audit(actor, 'INFLUENCER_CREATE', created.id, { referralCode });
    return created;
  }

  async updateInfluencer(id: string, input: UpdateInfluencerInput, actor: Actor): Promise<InfluencerEntity> {
    const existing = await this.repo.findInfluencerById(id);
    if (!existing) throw new NotFoundError('Influencer not found');

    const data: UpdateInfluencerInput = { ...input };
    if (input.email !== undefined) {
      data.email = input.email.trim().toLowerCase();
      const other = await this.repo.findInfluencerByEmail(data.email);
      if (other && other.id !== id) {
        throw new ConflictError('An influencer with this email already exists');
      }
    }
    if (input.referralCode !== undefined) {
      data.referralCode = input.referralCode.trim().toUpperCase();
      if (await this.repo.isReferralCodeTaken(data.referralCode, id)) {
        throw new ConflictError(`Referral code ${data.referralCode} is already in use`);
      }
    }
    const updated = await this.repo.updateInfluencer(id, data);
    await this.audit(actor, 'INFLUENCER_UPDATE', id, {
      fields: Object.keys(input),
      ...(data.referralCode && data.referralCode !== existing.referralCode
        ? { referralCode: { from: existing.referralCode, to: data.referralCode } }
        : {}),
    });
    return updated;
  }

  /** Any status other than ACTIVE stops tracking and pauses the influencer's coupons. */
  async setStatus(
    id: string,
    status: InfluencerStatus,
    reason: string | null,
    actor: Actor,
  ): Promise<InfluencerEntity> {
    const existing = await this.repo.findInfluencerById(id);
    if (!existing) throw new NotFoundError('Influencer not found');
    if (existing.status === status) {
      throw new ConflictError(`Influencer is already ${status.toLowerCase()}`);
    }

    const updated = await runTransaction(async (tx) => {
      const row = await this.repo.setInfluencerStatus(id, status, reason, tx);
      if (status === 'ACTIVE') await this.repo.resumeCoupons(id, tx);
      else await this.repo.pauseCoupons(id, tx);
      return row;
    });
    await this.audit(actor, 'INFLUENCER_STATUS', id, { from: existing.status, to: status, reason });
    if (status === 'SUSPENDED' && this.outbox) {
      void this.outbox
        .send({
          to: existing.email,
          template: 'influencer_suspended',
          email: influencerSuspendedEmail({ name: existing.name, reason: reason ?? '' }),
          refType: 'influencer',
          refId: id,
        })
        .catch(() => {});
    }
    return updated;
  }

  private async freeCode(base: string): Promise<string> {
    if (!(await this.repo.isReferralCodeTaken(base))) return base;
    for (let i = 2; i < 100; i += 1) {
      const candidate = `${base}${i}`;
      if (!(await this.repo.isReferralCodeTaken(candidate))) return candidate;
    }
    return `${base}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  // -------------------------------------------------------------------------
  // Admin: coupons and clicks
  // -------------------------------------------------------------------------

  listCoupons(filter: { influencerId?: string; search?: string; store?: StoreSlug }): Promise<InfluencerCoupon[]> {
    return this.repo.listInfluencerCoupons(filter);
  }

  async createCoupon(input: CreateCouponInput, actor: Actor): Promise<InfluencerCoupon> {
    const influencer = await this.repo.findInfluencerById(input.influencerId);
    if (!influencer) throw new NotFoundError('Influencer not found');
    if (input.type === 'PERCENTAGE' && input.value > 100) {
      throw new BadRequestError('A percentage coupon cannot exceed 100%');
    }
    try {
      const coupon = await this.repo.createInfluencerCoupon({
        influencerId: influencer.id,
        code: input.code.trim().toUpperCase(),
        store: input.store,
        type: input.type,
        value: input.value,
        minOrder: input.minOrder ?? 0,
        maxDiscount: input.maxDiscount ?? null,
        usageLimit: input.usageLimit ?? null,
        expiryDate: input.expiryDate,
        isActive: influencer.status === 'ACTIVE',
      });
      await this.audit(actor, 'INFLUENCER_COUPON_CREATE', coupon.id, {
        influencerId: influencer.id,
        code: coupon.code,
      });
      return coupon;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw new ConflictError('A coupon with this code already exists');
      }
      throw err;
    }
  }

  async setCouponActive(id: string, isActive: boolean, actor: Actor): Promise<InfluencerCoupon> {
    const coupon = await this.repo.findInfluencerCoupon(id);
    if (!coupon) throw new NotFoundError('Coupon not found');
    if (isActive) {
      const influencer = await this.repo.findInfluencerById(coupon.influencerId);
      if (influencer && influencer.status !== 'ACTIVE') {
        throw new ConflictError(
          `Reactivate ${influencer.name} first; their coupons stay off while they are ${influencer.status.toLowerCase()}`,
        );
      }
    }
    const updated = await this.repo.setCouponActive(id, isActive);
    await this.audit(actor, 'INFLUENCER_COUPON_TOGGLE', id, { isActive });
    return updated;
  }

  listClicks(filter: ClickListFilter): Promise<PaginatedResult<AffiliateClickRow>> {
    return this.repo.listClicks(filter);
  }

  // -------------------------------------------------------------------------
  // Admin: commissions
  // -------------------------------------------------------------------------

  listCommissions(filter: CommissionListFilter): Promise<PaginatedResult<CommissionEntity>> {
    return this.repo.listCommissions(filter);
  }

  /** Manual approval skips the return window but still needs a paid, live order. */
  async approveCommission(id: string, actor: Actor): Promise<CommissionEntity> {
    const current = await this.repo.findCommission(id);
    if (!current) throw new NotFoundError('Commission not found');
    if (current.orderStatus === 'CANCELLED' || !PAYABLE_ORDER_PAYMENT.includes(current.paymentStatus)) {
      throw new ConflictError('Only commissions on paid, uncancelled orders can be approved');
    }
    await runTransaction(async (tx) => {
      const c = await this.repo.lockCommission(id, tx);
      if (!c || c.status !== 'PENDING') {
        throw new ConflictError(`Commission is ${c?.status.toLowerCase() ?? 'missing'}, not pending`);
      }
      await this.repo.updateCommission(
        id,
        { status: 'APPROVED', approvedAt: new Date(), approvedById: actor.adminUserId },
        tx,
      );
    });
    await this.audit(actor, 'COMMISSION_APPROVE', id, { orderNumber: current.orderNumber });
    return (await this.repo.findCommission(id))!;
  }

  async reverseCommission(id: string, reason: string, actor: Actor): Promise<CommissionEntity> {
    await runTransaction(async (tx) => {
      const c = await this.repo.lockCommission(id, tx);
      if (!c) throw new NotFoundError('Commission not found');
      if (c.status !== 'PENDING' && c.status !== 'APPROVED') {
        throw new ConflictError(`A ${c.status.toLowerCase()} commission cannot be reversed`);
      }
      await this.reverse(c, reason, tx);
    });
    await this.audit(actor, 'COMMISSION_REVERSE', id, { reason });
    return (await this.repo.findCommission(id))!;
  }

  /** The scheduled job; safe to run on several instances at once. */
  approveDue(now: Date = new Date()): Promise<number> {
    return this.repo.approveDue(now);
  }

  // -------------------------------------------------------------------------
  // Admin: payouts
  // -------------------------------------------------------------------------

  listPayouts(filter: PayoutListFilter): Promise<PaginatedResult<PayoutEntity>> {
    return this.repo.listPayouts(filter);
  }

  async createPayout(input: CreatePayoutInput, actor: Actor): Promise<PayoutEntity> {
    const ids = Array.from(new Set(input.commissionIds));
    if (ids.length === 0) throw new BadRequestError('Select at least one commission');
    if (input.markPaid && !input.transactionRef?.trim()) {
      throw new BadRequestError('A transaction reference is required to record a paid payout');
    }
    const influencer = await this.repo.findInfluencerById(input.influencerId);
    if (!influencer) throw new NotFoundError('Influencer not found');

    const payoutId = await runTransaction(async (tx) => {
      let amount = 0;
      // Lock in id order so concurrent payouts cannot deadlock.
      for (const id of [...ids].sort()) {
        const c = await this.repo.lockCommission(id, tx);
        if (!c || c.influencerId !== influencer.id) {
          throw new BadRequestError(`Commission ${id} does not belong to ${influencer.name}`);
        }
        if (c.status !== 'APPROVED' || c.payoutId) {
          throw new ConflictError(
            c.payoutId
              ? `Commission ${id} is already in a payout`
              : `Commission ${id} is ${c.status.toLowerCase()}; only approved commissions can be paid`,
          );
        }
        amount += c.amount;
      }

      const now = new Date();
      const payout = await this.repo.createPayout(
        {
          influencerId: influencer.id,
          amount: round2(amount),
          method: input.method,
          transactionRef: input.transactionRef?.trim() || null,
          notes: input.notes?.trim() || null,
          status: input.markPaid ? 'PAID' : 'PENDING',
          paidAt: input.markPaid ? now : null,
          createdById: actor.adminUserId,
        },
        tx,
      );
      for (const id of ids) {
        await this.repo.updateCommission(
          id,
          input.markPaid
            ? { payoutId: payout.id, status: 'PAID', paidAt: now }
            : { payoutId: payout.id },
          tx,
        );
      }
      return payout.id;
    });

    const payout = (await this.repo.findPayout(payoutId))!;
    await this.audit(actor, 'PAYOUT_CREATE', payoutId, {
      reference: payout.reference,
      amount: payout.amount,
      status: payout.status,
    });
    return payout;
  }

  async markPayoutPaid(id: string, transactionRef: string, actor: Actor): Promise<PayoutEntity> {
    await runTransaction(async (tx) => {
      const payout = await this.repo.lockPayout(id, tx);
      if (!payout) throw new NotFoundError('Payout not found');
      if (payout.status !== 'PENDING') {
        throw new ConflictError(`Payout is already ${payout.status.toLowerCase()}`);
      }
      const now = new Date();
      await this.repo.updatePayout(id, { status: 'PAID', paidAt: now, transactionRef: transactionRef.trim() }, tx);
      for (const cid of await this.repo.payoutCommissionIds(id, tx)) {
        await this.repo.updateCommission(cid, { status: 'PAID', paidAt: now }, tx);
      }
    });
    await this.audit(actor, 'PAYOUT_PAID', id, { transactionRef });
    return (await this.repo.findPayout(id))!;
  }

  async cancelPayout(id: string, actor: Actor): Promise<PayoutEntity> {
    await runTransaction(async (tx) => {
      const payout = await this.repo.lockPayout(id, tx);
      if (!payout) throw new NotFoundError('Payout not found');
      if (payout.status !== 'PENDING') {
        throw new ConflictError(`Payout is already ${payout.status.toLowerCase()}`);
      }
      for (const cid of await this.repo.payoutCommissionIds(id, tx)) {
        await this.repo.updateCommission(cid, { payoutId: null }, tx);
      }
      await this.repo.updatePayout(id, { status: 'CANCELLED' }, tx);
    });
    await this.audit(actor, 'PAYOUT_CANCEL', id, {});
    return (await this.repo.findPayout(id))!;
  }

  // -------------------------------------------------------------------------
  // Reporting
  // -------------------------------------------------------------------------

  overview(range: DateRange & { store?: StoreSlug }): Promise<AffiliateOverview> {
    return this.repo.overview(range);
  }

  orderAffiliate(orderId: string): Promise<OrderAffiliateInfo | null> {
    return this.repo.orderAffiliate(orderId);
  }

  private async audit(actor: Actor, action: string, resourceId: string, details: Record<string, unknown>) {
    if (!this.auditRepo) return;
    await this.auditRepo
      .recordAuditLog({
        adminUserId: actor.adminUserId,
        action,
        resource: 'affiliate',
        resourceId,
        details,
      })
      .catch(() => {});
  }
}
