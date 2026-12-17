import { Prisma } from '@prisma/client';

import type {
  ClickListFilter,
  CommissionListFilter,
  CommissionState,
  CommissionUpdate,
  CouponInfluencerLink,
  CreateClickData,
  CreateCommissionData,
  CreateInfluencerCouponData,
  CreateInfluencerData,
  CreatePayoutData,
  DateRange,
  IAffiliateRepository,
  InfluencerFromApplicationData,
  InfluencerFromApplicationResult,
  InfluencerCouponFilter,
  InfluencerListFilter,
  InfluencerWriteData,
  PayoutListFilter,
} from '../../domain/repositories/IAffiliateRepository';
import type {
  AffiliateClickRow,
  AffiliateOverview,
  CommissionEntity,
  CommissionStatus,
  InfluencerCoupon,
  InfluencerEntity,
  InfluencerMonthlyPoint,
  InfluencerStats,
  InfluencerStatus,
  InfluencerWithStats,
  OrderAffiliateInfo,
  PayoutEntity,
  PayoutStatus,
  SocialProfile,
} from '../../domain/types/affiliate';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import type { CouponType } from '../../domain/types/marketing';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

const num = (d: Prisma.Decimal | number | null | undefined): number =>
  d === null || d === undefined ? 0 : Number(d);

const INFLUENCER_INCLUDE = {
  socialProfiles: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.InfluencerInclude;

type InfluencerRow = Prisma.InfluencerGetPayload<{ include: typeof INFLUENCER_INCLUDE }>;

function mapInfluencer(row: InfluencerRow): InfluencerEntity {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatar: row.avatar,
    city: row.city,
    country: row.country,
    niche: row.niche,
    notes: row.notes,
    referralCode: row.referralCode,
    commissionRate: num(row.commissionRate),
    cookieDays: row.cookieDays,
    status: row.status as InfluencerStatus,
    statusReason: row.statusReason,
    statusChangedAt: row.statusChangedAt,
    socialProfiles: row.socialProfiles.map((p) => ({
      id: p.id,
      platform: p.platform,
      url: p.url,
      handle: p.handle,
      followers: p.followers,
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const COUPON_INCLUDE = {
  influencer: { select: { name: true } },
} satisfies Prisma.CouponInclude;

type CouponRow = Prisma.CouponGetPayload<{ include: typeof COUPON_INCLUDE }>;

function mapCoupon(row: CouponRow): InfluencerCoupon {
  return {
    id: row.id,
    code: row.code,
    store: row.store ? fromPrismaStore(row.store) : null,
    type: row.type as CouponType,
    value: num(row.value),
    minOrder: num(row.minOrder),
    maxDiscount: row.maxDiscount === null ? null : num(row.maxDiscount),
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    expiryDate: row.expiryDate,
    isActive: row.isActive,
    pausedByInfluencer: row.pausedByInfluencer,
    influencerId: row.influencerId ?? '',
    influencerName: row.influencer?.name ?? '',
    createdAt: row.createdAt,
  };
}

const COMMISSION_INCLUDE = {
  order: { select: { orderNumber: true, orderStatus: true, paymentStatus: true } },
  influencer: { select: { name: true, referralCode: true } },
  coupon: { select: { code: true } },
  payout: { select: { reference: true } },
} satisfies Prisma.AffiliateCommissionInclude;

type CommissionRow = Prisma.AffiliateCommissionGetPayload<{
  include: typeof COMMISSION_INCLUDE;
}>;

function mapCommission(row: CommissionRow): CommissionEntity {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.order.orderNumber,
    orderStatus: row.order.orderStatus,
    paymentStatus: row.order.paymentStatus,
    influencerId: row.influencerId,
    influencerName: row.influencer.name,
    referralCode: row.influencer.referralCode,
    store: fromPrismaStore(row.store),
    source: row.source,
    clickId: row.clickId,
    couponCode: row.coupon?.code ?? null,
    orderTotal: num(row.orderTotal),
    baseAmount: num(row.baseAmount),
    rate: num(row.rate),
    refundedAmount: num(row.refundedAmount),
    amount: num(row.amount),
    status: row.status,
    lockUntil: row.lockUntil,
    approvedAt: row.approvedAt,
    reversedAt: row.reversedAt,
    reversedReason: row.reversedReason,
    payoutId: row.payoutId,
    payoutReference: row.payout?.reference ?? null,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
  };
}

const PAYOUT_INCLUDE = {
  influencer: { select: { name: true } },
  commissions: { select: { id: true } },
} satisfies Prisma.AffiliatePayoutInclude;

type PayoutRow = Prisma.AffiliatePayoutGetPayload<{ include: typeof PAYOUT_INCLUDE }>;

function mapPayout(row: PayoutRow): PayoutEntity {
  return {
    id: row.id,
    reference: row.reference,
    influencerId: row.influencerId,
    influencerName: row.influencer.name,
    amount: num(row.amount),
    method: row.method,
    transactionRef: row.transactionRef,
    notes: row.notes,
    status: row.status,
    paidAt: row.paidAt,
    commissionIds: row.commissions.map((c) => c.id),
    createdAt: row.createdAt,
  };
}

function paginate<T>(items: T[], total: number, page: number, limit: number): PaginatedResult<T> {
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

function createdAtRange(range: DateRange): Prisma.DateTimeFilter | undefined {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from ? { gte: range.from } : {}),
    ...(range.to ? { lt: range.to } : {}),
  };
}

function profileRows(profiles: SocialProfile[]) {
  return profiles.map((p) => ({
    platform: p.platform,
    url: p.url,
    handle: p.handle,
    followers: p.followers,
  }));
}

const emptyStats = (): InfluencerStats => ({
  clicks: 0,
  orders: 0,
  revenue: 0,
  pending: 0,
  approved: 0,
  paid: 0,
});

const round2 = (n: number) => Number(n.toFixed(2));

export class AffiliateRepository implements IAffiliateRepository {
  async upsertFromApplication(
    data: InfluencerFromApplicationData,
    tx: PrismaTransactionClient,
  ): Promise<InfluencerFromApplicationResult> {
    const email = data.email.trim().toLowerCase();
    const existing = await tx.influencer.findUnique({
      where: { email },
      include: { socialProfiles: { select: { url: true } } },
    });

    let influencerId: string;
    let referralCode: string;
    let created = false;

    if (existing) {
      // Same person re-approved (for example after a suspension): link the
      // application, reactivate, and keep their code so old links still work.
      influencerId = existing.id;
      referralCode = existing.referralCode;
      await tx.influencer.update({
        where: { id: existing.id },
        data: {
          applicationId: existing.applicationId ?? data.applicationId,
          commissionRate: data.commissionRate,
          cookieDays: data.cookieDays,
          status: 'ACTIVE',
          statusReason: null,
          statusChangedAt: existing.status === 'ACTIVE' ? existing.statusChangedAt : new Date(),
        },
      });
      if (existing.status !== 'ACTIVE') {
        await this.resumeCoupons(existing.id, tx);
      }
      const known = new Set(existing.socialProfiles.map((p) => p.url.toLowerCase()));
      const extra = data.socialProfiles.filter((p) => !known.has(p.url.toLowerCase()));
      if (extra.length) {
        await tx.influencerSocialProfile.createMany({
          data: profileRows(extra).map((p) => ({ ...p, influencerId: existing.id })),
        });
      }
    } else {
      referralCode = await this.freeReferralCode(data.referralCode, data.baseCode, tx);
      const row = await tx.influencer.create({
        data: {
          applicationId: data.applicationId,
          name: data.name,
          email,
          phone: data.phone,
          avatar: data.avatar,
          city: data.city,
          country: data.country,
          niche: data.niche,
          referralCode,
          commissionRate: data.commissionRate,
          cookieDays: data.cookieDays,
          createdById: data.createdById,
          socialProfiles: { create: profileRows(data.socialProfiles) },
        },
        select: { id: true },
      });
      influencerId = row.id;
      created = true;
    }

    let couponId: string | null = null;
    if (data.coupon) {
      const coupon = await tx.coupon.create({
        data: {
          code: data.coupon.code.trim().toUpperCase(),
          store: data.coupon.store ? toPrismaStore(data.coupon.store) : null,
          type: data.coupon.type,
          value: data.coupon.value,
          minOrder: data.coupon.minOrder,
          maxDiscount: data.coupon.maxDiscount,
          usageLimit: data.coupon.usageLimit,
          expiryDate: data.coupon.expiryDate,
          isActive: true,
          influencerId,
        },
        select: { id: true },
      });
      couponId = coupon.id;
    }

    return { influencerId, referralCode, created, couponId };
  }

  /** The wanted code if free (409-worthy conflicts are the caller's), else base, base2, base3... */
  private async freeReferralCode(
    wanted: string | null,
    base: string,
    tx: PrismaTransactionClient,
  ): Promise<string> {
    const taken = async (code: string) =>
      Boolean(await tx.influencer.findUnique({ where: { referralCode: code }, select: { id: true } }));
    if (wanted) {
      const code = wanted.trim().toUpperCase();
      if (await taken(code)) {
        throw Object.assign(new Error(`Referral code ${code} is already in use`), { code: 'REFERRAL_CODE_TAKEN' });
      }
      return code;
    }
    if (!(await taken(base))) return base;
    for (let i = 2; i < 100; i += 1) {
      if (!(await taken(`${base}${i}`))) return `${base}${i}`;
    }
    return `${base}${Date.now().toString(36).toUpperCase()}`;
  }

  // -------------------------------------------------------------------------
  // Influencers
  // -------------------------------------------------------------------------

  async listInfluencers(filter: InfluencerListFilter): Promise<PaginatedResult<InfluencerWithStats>> {
    const where: Prisma.InfluencerWhereInput = {};
    if (filter.status) where.status = filter.status;
    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { referralCode: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [rows, total] = await Promise.all([
      prisma.influencer.findMany({
        where,
        include: INFLUENCER_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.influencer.count({ where }),
    ]);

    const stats = await this.influencerStats(
      rows.map((r) => r.id),
      filter.store,
    );
    return paginate(
      rows.map((r) => ({ ...mapInfluencer(r), stats: stats.get(r.id) ?? emptyStats() })),
      total,
      filter.page,
      filter.limit,
    );
  }

  async findInfluencerById(id: string, tx?: PrismaTransactionClient): Promise<InfluencerEntity | null> {
    const row = await (tx ?? prisma).influencer.findUnique({
      where: { id },
      include: INFLUENCER_INCLUDE,
    });
    return row ? mapInfluencer(row) : null;
  }

  async findInfluencerByCode(code: string, tx?: PrismaTransactionClient): Promise<InfluencerEntity | null> {
    const row = await (tx ?? prisma).influencer.findUnique({
      where: { referralCode: code.trim().toUpperCase() },
      include: INFLUENCER_INCLUDE,
    });
    return row ? mapInfluencer(row) : null;
  }

  async findInfluencerByEmail(email: string): Promise<InfluencerEntity | null> {
    const row = await prisma.influencer.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: INFLUENCER_INCLUDE,
    });
    return row ? mapInfluencer(row) : null;
  }

  async isReferralCodeTaken(code: string, exceptId?: string): Promise<boolean> {
    const row = await prisma.influencer.findUnique({
      where: { referralCode: code },
      select: { id: true },
    });
    return Boolean(row && row.id !== exceptId);
  }

  async influencerStats(ids: string[], store?: StoreSlug): Promise<Map<string, InfluencerStats>> {
    const result = new Map<string, InfluencerStats>();
    if (ids.length === 0) return result;
    const storeWhere = store ? { store: toPrismaStore(store) } : {};

    const [clicks, commissions] = await Promise.all([
      prisma.affiliateClick.groupBy({
        by: ['influencerId'],
        where: { influencerId: { in: ids }, ...storeWhere },
        _count: { _all: true },
      }),
      prisma.affiliateCommission.groupBy({
        by: ['influencerId', 'status'],
        where: { influencerId: { in: ids }, ...storeWhere },
        _count: { _all: true },
        _sum: { amount: true, orderTotal: true, refundedAmount: true },
      }),
    ]);

    const get = (id: string) => {
      let s = result.get(id);
      if (!s) {
        s = emptyStats();
        result.set(id, s);
      }
      return s;
    };
    for (const c of clicks) get(c.influencerId).clicks = c._count._all;
    for (const c of commissions) {
      const s = get(c.influencerId);
      if (c.status === 'REVERSED') continue;
      s.orders += c._count._all;
      s.revenue = round2(s.revenue + num(c._sum.orderTotal) - num(c._sum.refundedAmount));
      const amount = num(c._sum.amount);
      if (c.status === 'PENDING') s.pending = round2(s.pending + amount);
      if (c.status === 'APPROVED') s.approved = round2(s.approved + amount);
      if (c.status === 'PAID') s.paid = round2(s.paid + amount);
    }
    return result;
  }

  async influencerMonthly(id: string, months: number, store?: StoreSlug): Promise<InfluencerMonthlyPoint[]> {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
    const storeSql = store ? Prisma.sql`AND "store" = ${store}::"StoreType"` : Prisma.empty;

    const [clicks, orders] = await Promise.all([
      prisma.$queryRaw<Array<{ m: string; clicks: number }>>`
        SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS m, COUNT(*)::int AS clicks
        FROM "affiliate_clicks"
        WHERE "influencerId" = ${id} AND "createdAt" >= ${start} ${storeSql}
        GROUP BY 1`,
      prisma.$queryRaw<Array<{ m: string; orders: number; revenue: number; commission: number }>>`
        SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS m,
               COUNT(*)::int AS orders,
               COALESCE(SUM("orderTotal" - "refundedAmount"), 0)::float AS revenue,
               COALESCE(SUM("amount"), 0)::float AS commission
        FROM "affiliate_commissions"
        WHERE "influencerId" = ${id} AND "createdAt" >= ${start}
          AND "status" <> 'REVERSED' ${storeSql}
        GROUP BY 1`,
    ]);

    const points: InfluencerMonthlyPoint[] = [];
    for (let i = 0; i < months; i += 1) {
      const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
      const m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const c = clicks.find((r) => r.m === m);
      const o = orders.find((r) => r.m === m);
      points.push({
        month: m,
        clicks: c?.clicks ?? 0,
        orders: o?.orders ?? 0,
        revenue: round2(o?.revenue ?? 0),
        commission: round2(o?.commission ?? 0),
      });
    }
    return points;
  }

  async createInfluencer(data: CreateInfluencerData): Promise<InfluencerEntity> {
    const row = await prisma.influencer.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        avatar: data.avatar ?? null,
        city: data.city ?? null,
        country: data.country ?? null,
        niche: data.niche ?? null,
        notes: data.notes ?? null,
        referralCode: data.referralCode,
        commissionRate: data.commissionRate,
        cookieDays: data.cookieDays,
        createdById: data.createdById,
        socialProfiles: { create: profileRows(data.socialProfiles ?? []) },
      },
      include: INFLUENCER_INCLUDE,
    });
    return mapInfluencer(row);
  }

  async updateInfluencer(id: string, data: InfluencerWriteData): Promise<InfluencerEntity> {
    const { socialProfiles, ...fields } = data;
    const row = await prisma.$transaction(async (tx) => {
      if (socialProfiles) {
        await tx.influencerSocialProfile.deleteMany({ where: { influencerId: id } });
        if (socialProfiles.length) {
          await tx.influencerSocialProfile.createMany({
            data: profileRows(socialProfiles).map((p) => ({ ...p, influencerId: id })),
          });
        }
      }
      return tx.influencer.update({
        where: { id },
        data: fields,
        include: INFLUENCER_INCLUDE,
      });
    });
    return mapInfluencer(row);
  }

  async setInfluencerStatus(
    id: string,
    status: InfluencerStatus,
    reason: string | null,
    tx: PrismaTransactionClient,
  ): Promise<InfluencerEntity> {
    const row = await tx.influencer.update({
      where: { id },
      data: { status, statusReason: reason, statusChangedAt: new Date() },
      include: INFLUENCER_INCLUDE,
    });
    return mapInfluencer(row);
  }

  async pauseCoupons(influencerId: string, tx: PrismaTransactionClient): Promise<number> {
    const r = await tx.coupon.updateMany({
      where: { influencerId, isActive: true },
      data: { isActive: false, pausedByInfluencer: true },
    });
    return r.count;
  }

  async resumeCoupons(influencerId: string, tx: PrismaTransactionClient): Promise<number> {
    const r = await tx.coupon.updateMany({
      where: { influencerId, pausedByInfluencer: true },
      data: { isActive: true, pausedByInfluencer: false },
    });
    return r.count;
  }

  // -------------------------------------------------------------------------
  // Coupons
  // -------------------------------------------------------------------------

  async listInfluencerCoupons(filter: InfluencerCouponFilter): Promise<InfluencerCoupon[]> {
    const where: Prisma.CouponWhereInput = {
      influencerId: filter.influencerId ?? { not: null },
    };
    if (filter.store) {
      where.OR = [{ store: toPrismaStore(filter.store) }, { store: null }];
    }
    const q = filter.search?.trim();
    if (q) where.code = { contains: q, mode: 'insensitive' };
    const rows = await prisma.coupon.findMany({
      where,
      include: COUPON_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapCoupon);
  }

  async findInfluencerCoupon(id: string): Promise<InfluencerCoupon | null> {
    const row = await prisma.coupon.findFirst({
      where: { id, influencerId: { not: null } },
      include: COUPON_INCLUDE,
    });
    return row ? mapCoupon(row) : null;
  }

  async createInfluencerCoupon(data: CreateInfluencerCouponData): Promise<InfluencerCoupon> {
    const row = await prisma.coupon.create({
      data: {
        code: data.code,
        store: data.store ? toPrismaStore(data.store) : null,
        type: data.type,
        value: data.value,
        minOrder: data.minOrder,
        maxDiscount: data.maxDiscount,
        usageLimit: data.usageLimit,
        expiryDate: data.expiryDate,
        isActive: data.isActive,
        influencerId: data.influencerId,
      },
      include: COUPON_INCLUDE,
    });
    return mapCoupon(row);
  }

  async setCouponActive(id: string, isActive: boolean): Promise<InfluencerCoupon> {
    const row = await prisma.coupon.update({
      where: { id },
      data: { isActive, pausedByInfluencer: false },
      include: COUPON_INCLUDE,
    });
    return mapCoupon(row);
  }

  async findCouponInfluencer(
    couponId: string,
    tx?: PrismaTransactionClient,
  ): Promise<CouponInfluencerLink | null> {
    const row = await (tx ?? prisma).coupon.findUnique({
      where: { id: couponId },
      select: { influencer: { select: { id: true, status: true } } },
    });
    return row?.influencer
      ? { influencerId: row.influencer.id, status: row.influencer.status }
      : null;
  }

  // -------------------------------------------------------------------------
  // Clicks
  // -------------------------------------------------------------------------

  async findRecentClick(visitorId: string, influencerId: string, since: Date) {
    return prisma.affiliateClick.findFirst({
      where: { visitorId, influencerId, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  }

  async createClick(data: CreateClickData): Promise<{ id: string }> {
    return prisma.affiliateClick.create({
      data: { ...data, store: toPrismaStore(data.store) },
      select: { id: true },
    });
  }

  async findClick(id: string, tx?: PrismaTransactionClient) {
    return (tx ?? prisma).affiliateClick.findUnique({
      where: { id },
      select: { id: true, influencerId: true, createdAt: true },
    });
  }

  async listClicks(filter: ClickListFilter): Promise<PaginatedResult<AffiliateClickRow>> {
    const where: Prisma.AffiliateClickWhereInput = {};
    if (filter.influencerId) where.influencerId = filter.influencerId;
    if (filter.store) where.store = toPrismaStore(filter.store);
    const createdAt = createdAtRange(filter);
    if (createdAt) where.createdAt = createdAt;
    if (filter.converted === true) where.commissions = { some: {} };
    if (filter.converted === false) where.commissions = { none: {} };

    const [rows, total] = await Promise.all([
      prisma.affiliateClick.findMany({
        where,
        include: {
          influencer: { select: { name: true, referralCode: true } },
          commissions: { select: { order: { select: { orderNumber: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.affiliateClick.count({ where }),
    ]);

    return paginate(
      rows.map((r) => ({
        id: r.id,
        influencerId: r.influencerId,
        influencerName: r.influencer.name,
        referralCode: r.influencer.referralCode,
        store: fromPrismaStore(r.store),
        landingPath: r.landingPath,
        visitorId: r.visitorId,
        referrer: r.referrer,
        createdAt: r.createdAt,
        orderNumbers: r.commissions.map((c) => c.order.orderNumber),
      })),
      total,
      filter.page,
      filter.limit,
    );
  }

  // -------------------------------------------------------------------------
  // Commissions
  // -------------------------------------------------------------------------

  async createCommission(data: CreateCommissionData, tx: PrismaTransactionClient): Promise<void> {
    await tx.affiliateCommission.create({
      data: { ...data, store: toPrismaStore(data.store) },
    });
  }

  private async loadState(id: string, tx: PrismaTransactionClient): Promise<CommissionState | null> {
    const row = await tx.affiliateCommission.findUnique({
      where: { id },
      include: { payout: { select: { status: true } } },
    });
    if (!row) return null;
    return {
      id: row.id,
      orderId: row.orderId,
      influencerId: row.influencerId,
      status: row.status,
      orderTotal: num(row.orderTotal),
      baseAmount: num(row.baseAmount),
      rate: num(row.rate),
      amount: num(row.amount),
      refundedAmount: num(row.refundedAmount),
      payoutId: row.payoutId,
      payoutStatus: (row.payout?.status as PayoutStatus | undefined) ?? null,
    };
  }

  async lockCommissionByOrder(orderId: string, tx: PrismaTransactionClient): Promise<CommissionState | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "affiliate_commissions" WHERE "orderId" = ${orderId} FOR UPDATE`;
    return rows[0] ? this.loadState(rows[0].id, tx) : null;
  }

  async lockCommission(id: string, tx: PrismaTransactionClient): Promise<CommissionState | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "affiliate_commissions" WHERE "id" = ${id} FOR UPDATE`;
    return rows[0] ? this.loadState(rows[0].id, tx) : null;
  }

  async updateCommission(id: string, data: CommissionUpdate, tx: PrismaTransactionClient): Promise<void> {
    await tx.affiliateCommission.update({ where: { id }, data });
  }

  async findCommission(id: string): Promise<CommissionEntity | null> {
    const row = await prisma.affiliateCommission.findUnique({
      where: { id },
      include: COMMISSION_INCLUDE,
    });
    return row ? mapCommission(row) : null;
  }

  async listCommissions(filter: CommissionListFilter): Promise<PaginatedResult<CommissionEntity>> {
    const where: Prisma.AffiliateCommissionWhereInput = {};
    if (filter.influencerId) where.influencerId = filter.influencerId;
    if (filter.status) where.status = filter.status;
    if (filter.store) where.store = toPrismaStore(filter.store);
    const createdAt = createdAtRange(filter);
    if (createdAt) where.createdAt = createdAt;
    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { order: { orderNumber: { contains: q, mode: 'insensitive' } } },
        { influencer: { name: { contains: q, mode: 'insensitive' } } },
        { influencer: { referralCode: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [rows, total] = await Promise.all([
      prisma.affiliateCommission.findMany({
        where,
        include: COMMISSION_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.affiliateCommission.count({ where }),
    ]);
    return paginate(rows.map(mapCommission), total, filter.page, filter.limit);
  }

  async approveDue(now: Date): Promise<number> {
    const r = await prisma.affiliateCommission.updateMany({
      where: {
        status: 'PENDING',
        lockUntil: { lte: now },
        order: {
          is: {
            orderStatus: 'DELIVERED',
            paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] },
          },
        },
      },
      data: { status: 'APPROVED', approvedAt: now },
    });
    return r.count;
  }

  async orderAffiliate(orderId: string): Promise<OrderAffiliateInfo | null> {
    const row = await prisma.affiliateCommission.findUnique({
      where: { orderId },
      include: COMMISSION_INCLUDE,
    });
    if (!row) return null;
    return {
      commissionId: row.id,
      influencerId: row.influencerId,
      influencerName: row.influencer.name,
      referralCode: row.influencer.referralCode,
      source: row.source,
      couponCode: row.coupon?.code ?? null,
      amount: num(row.amount),
      status: row.status,
    };
  }

  // -------------------------------------------------------------------------
  // Payouts
  // -------------------------------------------------------------------------

  async nextPayoutReference(tx: PrismaTransactionClient): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT nextval('payout_number_seq') AS n`;
    return `PAY-${String(rows[0].n).padStart(6, '0')}`;
  }

  async createPayout(data: CreatePayoutData, tx: PrismaTransactionClient): Promise<{ id: string }> {
    const reference = await this.nextPayoutReference(tx);
    return tx.affiliatePayout.create({
      data: { ...data, reference },
      select: { id: true },
    });
  }

  async lockPayout(id: string, tx: PrismaTransactionClient) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "affiliate_payouts" WHERE "id" = ${id} FOR UPDATE`;
    if (!rows[0]) return null;
    const row = await tx.affiliatePayout.findUniqueOrThrow({
      where: { id },
      select: { id: true, status: true, amount: true, influencerId: true },
    });
    return { ...row, amount: num(row.amount) };
  }

  async updatePayout(
    id: string,
    data: { status?: PayoutStatus; amount?: number; transactionRef?: string | null; paidAt?: Date | null; notes?: string | null },
    tx: PrismaTransactionClient,
  ): Promise<void> {
    await tx.affiliatePayout.update({ where: { id }, data });
  }

  async payoutCommissionIds(payoutId: string, tx: PrismaTransactionClient): Promise<string[]> {
    const rows = await tx.affiliateCommission.findMany({
      where: { payoutId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async findPayout(id: string, tx?: PrismaTransactionClient): Promise<PayoutEntity | null> {
    const row = await (tx ?? prisma).affiliatePayout.findUnique({
      where: { id },
      include: PAYOUT_INCLUDE,
    });
    return row ? mapPayout(row) : null;
  }

  async listPayouts(filter: PayoutListFilter): Promise<PaginatedResult<PayoutEntity>> {
    const where: Prisma.AffiliatePayoutWhereInput = {};
    if (filter.influencerId) where.influencerId = filter.influencerId;
    if (filter.status) where.status = filter.status;
    const [rows, total] = await Promise.all([
      prisma.affiliatePayout.findMany({
        where,
        include: PAYOUT_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.affiliatePayout.count({ where }),
    ]);
    return paginate(rows.map(mapPayout), total, filter.page, filter.limit);
  }

  // -------------------------------------------------------------------------
  // Overview
  // -------------------------------------------------------------------------

  async overview(range: DateRange & { store?: StoreSlug }): Promise<AffiliateOverview> {
    const createdAt = createdAtRange(range);
    const storeWhere = range.store ? { store: toPrismaStore(range.store) } : {};
    const commissionWhere: Prisma.AffiliateCommissionWhereInput = {
      ...storeWhere,
      ...(createdAt ? { createdAt } : {}),
    };

    const [statusCounts, clicks, byStatus, byStore, top] = await Promise.all([
      prisma.influencer.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.affiliateClick.count({
        where: { ...storeWhere, ...(createdAt ? { createdAt } : {}) },
      }),
      prisma.affiliateCommission.groupBy({
        by: ['status'],
        where: commissionWhere,
        _count: { _all: true },
        _sum: { amount: true, orderTotal: true, refundedAmount: true },
      }),
      prisma.affiliateCommission.groupBy({
        by: ['store'],
        where: { ...commissionWhere, status: { not: 'REVERSED' } },
        _count: { _all: true },
        _sum: { amount: true, orderTotal: true, refundedAmount: true },
      }),
      prisma.affiliateCommission.groupBy({
        by: ['influencerId'],
        where: { ...commissionWhere, status: { not: 'REVERSED' } },
        _count: { _all: true },
        _sum: { amount: true, orderTotal: true, refundedAmount: true },
        orderBy: { _sum: { orderTotal: 'desc' } },
        take: 5,
      }),
    ]);

    const influencerCounts = { active: 0, inactive: 0, suspended: 0 };
    for (const s of statusCounts) {
      influencerCounts[s.status.toLowerCase() as keyof typeof influencerCounts] = s._count._all;
    }

    const commissions: Record<CommissionStatus, number> = {
      PENDING: 0,
      APPROVED: 0,
      PAID: 0,
      REVERSED: 0,
    };
    let orders = 0;
    let revenue = 0;
    for (const s of byStatus) {
      commissions[s.status] = round2(num(s._sum.amount));
      if (s.status !== 'REVERSED') {
        orders += s._count._all;
        revenue += num(s._sum.orderTotal) - num(s._sum.refundedAmount);
      }
    }

    const names = await prisma.influencer.findMany({
      where: { id: { in: top.map((t) => t.influencerId) } },
      select: { id: true, name: true, referralCode: true },
    });

    return {
      influencers: influencerCounts,
      clicks,
      orders,
      revenue: round2(revenue),
      conversionRate: clicks > 0 ? round2((orders / clicks) * 100) : 0,
      commissions,
      byStore: byStore.map((s) => ({
        store: fromPrismaStore(s.store),
        orders: s._count._all,
        revenue: round2(num(s._sum.orderTotal) - num(s._sum.refundedAmount)),
        commission: round2(num(s._sum.amount)),
      })),
      topInfluencers: top.map((t) => {
        const n = names.find((x) => x.id === t.influencerId);
        return {
          influencerId: t.influencerId,
          name: n?.name ?? '',
          referralCode: n?.referralCode ?? '',
          orders: t._count._all,
          revenue: round2(num(t._sum.orderTotal) - num(t._sum.refundedAmount)),
          commission: round2(num(t._sum.amount)),
        };
      }),
    };
  }
}
