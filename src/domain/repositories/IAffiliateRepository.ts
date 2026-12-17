import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AffiliateClickRow,
  AffiliateOverview,
  AffiliateSource,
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
  PayoutMethod,
  PayoutStatus,
  SocialProfile,
} from '../types/affiliate';
import type { CouponType } from '../types/marketing';
import type { PrismaTransactionClient } from '../../utils/transaction';

export interface DateRange {
  from?: Date;
  /** Exclusive upper bound. */
  to?: Date;
}

export interface InfluencerListFilter {
  search?: string;
  status?: InfluencerStatus;
  store?: StoreSlug;
  page: number;
  limit: number;
}

export interface InfluencerWriteData {
  name?: string;
  email?: string;
  phone?: string | null;
  avatar?: string | null;
  city?: string | null;
  country?: string | null;
  niche?: string | null;
  notes?: string | null;
  referralCode?: string;
  commissionRate?: number;
  cookieDays?: number;
  socialProfiles?: SocialProfile[];
}

export interface CreateInfluencerData extends InfluencerWriteData {
  name: string;
  email: string;
  referralCode: string;
  commissionRate: number;
  cookieDays: number;
  createdById: string | null;
}

export interface InfluencerCouponFilter {
  influencerId?: string;
  search?: string;
  store?: StoreSlug;
}

export interface CreateInfluencerCouponData {
  influencerId: string;
  code: string;
  store: StoreSlug | null;
  type: CouponType;
  value: number;
  minOrder: number;
  maxDiscount: number | null;
  usageLimit: number | null;
  expiryDate: Date;
  isActive: boolean;
}

export interface CreateClickData {
  influencerId: string;
  store: StoreSlug;
  landingPath: string | null;
  visitorId: string;
  ipHash: string | null;
  userAgent: string | null;
  referrer: string | null;
}

export interface ClickListFilter extends DateRange {
  influencerId?: string;
  store?: StoreSlug;
  converted?: boolean;
  page: number;
  limit: number;
}

export interface CreateCommissionData {
  orderId: string;
  influencerId: string;
  store: StoreSlug;
  source: AffiliateSource;
  clickId: string | null;
  couponId: string | null;
  orderTotal: number;
  baseAmount: number;
  rate: number;
  amount: number;
}

/** Minimal commission state for the lifecycle rules. */
export interface CommissionState {
  id: string;
  orderId: string;
  influencerId: string;
  status: CommissionStatus;
  orderTotal: number;
  baseAmount: number;
  rate: number;
  amount: number;
  refundedAmount: number;
  payoutId: string | null;
  payoutStatus: PayoutStatus | null;
}

export interface CommissionListFilter extends DateRange {
  influencerId?: string;
  status?: CommissionStatus;
  store?: StoreSlug;
  search?: string;
  page: number;
  limit: number;
}

export interface CommissionUpdate {
  status?: CommissionStatus;
  amount?: number;
  refundedAmount?: number;
  lockUntil?: Date | null;
  approvedAt?: Date | null;
  approvedById?: string | null;
  reversedAt?: Date | null;
  reversedReason?: string | null;
  payoutId?: string | null;
  paidAt?: Date | null;
}

export interface PayoutListFilter {
  influencerId?: string;
  status?: PayoutStatus;
  page: number;
  limit: number;
}

export interface CreatePayoutData {
  influencerId: string;
  amount: number;
  method: PayoutMethod;
  transactionRef: string | null;
  notes: string | null;
  status: PayoutStatus;
  paidAt: Date | null;
  createdById: string | null;
}

export interface CouponInfluencerLink {
  influencerId: string;
  status: InfluencerStatus;
}

export interface InfluencerFromApplicationData {
  applicationId: string;
  name: string;
  email: string;
  phone: string | null;
  avatar: string | null;
  city: string | null;
  country: string | null;
  niche: string | null;
  /** Wanted code; when taken or absent a free one is derived from `baseCode`. */
  referralCode: string | null;
  baseCode: string;
  commissionRate: number;
  cookieDays: number;
  socialProfiles: SocialProfile[];
  createdById: string | null;
  coupon?: {
    code: string;
    store: StoreSlug | null;
    type: CouponType;
    value: number;
    minOrder: number;
    maxDiscount: number | null;
    usageLimit: number | null;
    expiryDate: Date;
  } | null;
}

export interface InfluencerFromApplicationResult {
  influencerId: string;
  referralCode: string;
  /** False when an influencer with this email already existed and was linked. */
  created: boolean;
  couponId: string | null;
}

export interface IAffiliateRepository {
  /**
   * Inside the approval transaction: creates the influencer (or links and
   * reactivates the existing one with the same email), copies social
   * profiles and optionally creates their coupon.
   */
  upsertFromApplication(
    data: InfluencerFromApplicationData,
    tx: PrismaTransactionClient,
  ): Promise<InfluencerFromApplicationResult>;

  // Influencers
  listInfluencers(filter: InfluencerListFilter): Promise<PaginatedResult<InfluencerWithStats>>;
  findInfluencerById(id: string, tx?: PrismaTransactionClient): Promise<InfluencerEntity | null>;
  findInfluencerByCode(code: string, tx?: PrismaTransactionClient): Promise<InfluencerEntity | null>;
  findInfluencerByEmail(email: string): Promise<InfluencerEntity | null>;
  isReferralCodeTaken(code: string, exceptId?: string): Promise<boolean>;
  influencerStats(ids: string[], store?: StoreSlug): Promise<Map<string, InfluencerStats>>;
  influencerMonthly(id: string, months: number, store?: StoreSlug): Promise<InfluencerMonthlyPoint[]>;
  createInfluencer(data: CreateInfluencerData): Promise<InfluencerEntity>;
  updateInfluencer(id: string, data: InfluencerWriteData): Promise<InfluencerEntity>;
  setInfluencerStatus(
    id: string,
    status: InfluencerStatus,
    reason: string | null,
    tx: PrismaTransactionClient,
  ): Promise<InfluencerEntity>;
  /** Deactivates the influencer's active coupons, marking them as paused. */
  pauseCoupons(influencerId: string, tx: PrismaTransactionClient): Promise<number>;
  /** Reactivates only coupons paused by pauseCoupons. */
  resumeCoupons(influencerId: string, tx: PrismaTransactionClient): Promise<number>;

  // Coupons
  listInfluencerCoupons(filter: InfluencerCouponFilter): Promise<InfluencerCoupon[]>;
  findInfluencerCoupon(id: string): Promise<InfluencerCoupon | null>;
  createInfluencerCoupon(data: CreateInfluencerCouponData): Promise<InfluencerCoupon>;
  setCouponActive(id: string, isActive: boolean): Promise<InfluencerCoupon>;
  findCouponInfluencer(couponId: string, tx?: PrismaTransactionClient): Promise<CouponInfluencerLink | null>;

  // Clicks
  findRecentClick(
    visitorId: string,
    influencerId: string,
    since: Date,
  ): Promise<{ id: string } | null>;
  createClick(data: CreateClickData): Promise<{ id: string }>;
  findClick(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<{ id: string; influencerId: string; createdAt: Date } | null>;
  listClicks(filter: ClickListFilter): Promise<PaginatedResult<AffiliateClickRow>>;

  // Commissions
  createCommission(data: CreateCommissionData, tx: PrismaTransactionClient): Promise<void>;
  /** Locks the commission row of an order (FOR UPDATE). */
  lockCommissionByOrder(orderId: string, tx: PrismaTransactionClient): Promise<CommissionState | null>;
  lockCommission(id: string, tx: PrismaTransactionClient): Promise<CommissionState | null>;
  updateCommission(id: string, data: CommissionUpdate, tx: PrismaTransactionClient): Promise<void>;
  findCommission(id: string): Promise<CommissionEntity | null>;
  listCommissions(filter: CommissionListFilter): Promise<PaginatedResult<CommissionEntity>>;
  /** PENDING -> APPROVED for delivered, paid orders whose lock has passed. */
  approveDue(now: Date): Promise<number>;
  orderAffiliate(orderId: string): Promise<OrderAffiliateInfo | null>;

  // Payouts
  nextPayoutReference(tx: PrismaTransactionClient): Promise<string>;
  createPayout(data: CreatePayoutData, tx: PrismaTransactionClient): Promise<{ id: string }>;
  lockPayout(
    id: string,
    tx: PrismaTransactionClient,
  ): Promise<{ id: string; status: PayoutStatus; amount: number; influencerId: string } | null>;
  updatePayout(
    id: string,
    data: { status?: PayoutStatus; amount?: number; transactionRef?: string | null; paidAt?: Date | null; notes?: string | null },
    tx: PrismaTransactionClient,
  ): Promise<void>;
  /** Commissions in a payout (for marking paid or releasing). */
  payoutCommissionIds(payoutId: string, tx: PrismaTransactionClient): Promise<string[]>;
  findPayout(id: string, tx?: PrismaTransactionClient): Promise<PayoutEntity | null>;
  listPayouts(filter: PayoutListFilter): Promise<PaginatedResult<PayoutEntity>>;

  overview(range: DateRange & { store?: StoreSlug }): Promise<AffiliateOverview>;
}
