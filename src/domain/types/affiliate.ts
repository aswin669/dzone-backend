import type { StoreSlug } from './catalog';
import type { CouponType } from './marketing';

export type InfluencerStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type SocialPlatform =
  | 'INSTAGRAM'
  | 'YOUTUBE'
  | 'FACEBOOK'
  | 'TIKTOK'
  | 'X'
  | 'WEBSITE'
  | 'OTHER';
export type AffiliateSource = 'LINK' | 'COUPON';
export type CommissionStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'REVERSED';
export type PayoutStatus = 'PENDING' | 'PAID' | 'CANCELLED';
export type PayoutMethod = 'UPI' | 'BANK_TRANSFER' | 'OTHER';

export interface SocialProfile {
  id?: string;
  platform: SocialPlatform;
  url: string;
  handle: string | null;
  followers: number | null;
}

export interface InfluencerEntity {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatar: string | null;
  city: string | null;
  country: string | null;
  niche: string | null;
  notes: string | null;
  referralCode: string;
  commissionRate: number;
  cookieDays: number;
  status: InfluencerStatus;
  statusReason: string | null;
  statusChangedAt: Date | null;
  socialProfiles: SocialProfile[];
  createdAt: Date;
  updatedAt: Date;
}

export interface InfluencerStats {
  clicks: number;
  orders: number;
  /** Total of attributed orders that are not reversed. */
  revenue: number;
  pending: number;
  approved: number;
  paid: number;
}

export interface InfluencerWithStats extends InfluencerEntity {
  stats: InfluencerStats;
}

export interface InfluencerMonthlyPoint {
  month: string; // YYYY-MM
  clicks: number;
  orders: number;
  revenue: number;
  commission: number;
}

export interface InfluencerDetail extends InfluencerWithStats {
  monthly: InfluencerMonthlyPoint[];
  coupons: InfluencerCoupon[];
}

export interface InfluencerCoupon {
  id: string;
  code: string;
  store: StoreSlug | null;
  type: CouponType;
  value: number;
  minOrder: number;
  maxDiscount: number | null;
  usageLimit: number | null;
  usedCount: number;
  expiryDate: Date;
  isActive: boolean;
  pausedByInfluencer: boolean;
  influencerId: string;
  influencerName: string;
  createdAt: Date;
}

export interface AffiliateClickRow {
  id: string;
  influencerId: string;
  influencerName: string;
  referralCode: string;
  store: StoreSlug;
  landingPath: string | null;
  visitorId: string;
  referrer: string | null;
  createdAt: Date;
  /** Orders credited to this click. */
  orderNumbers: string[];
}

export interface CommissionEntity {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  influencerId: string;
  influencerName: string;
  referralCode: string;
  store: StoreSlug;
  source: AffiliateSource;
  clickId: string | null;
  couponCode: string | null;
  orderTotal: number;
  baseAmount: number;
  rate: number;
  refundedAmount: number;
  amount: number;
  status: CommissionStatus;
  lockUntil: Date | null;
  approvedAt: Date | null;
  reversedAt: Date | null;
  reversedReason: string | null;
  payoutId: string | null;
  payoutReference: string | null;
  paidAt: Date | null;
  createdAt: Date;
}

export interface PayoutEntity {
  id: string;
  reference: string;
  influencerId: string;
  influencerName: string;
  amount: number;
  method: PayoutMethod;
  transactionRef: string | null;
  notes: string | null;
  status: PayoutStatus;
  paidAt: Date | null;
  commissionIds: string[];
  createdAt: Date;
}

/** Attribution summary shown on the admin order detail. */
export interface OrderAffiliateInfo {
  commissionId: string;
  influencerId: string;
  influencerName: string;
  referralCode: string;
  source: AffiliateSource;
  couponCode: string | null;
  amount: number;
  status: CommissionStatus;
}

export interface AffiliateOverview {
  influencers: { active: number; inactive: number; suspended: number };
  clicks: number;
  orders: number;
  revenue: number;
  conversionRate: number;
  commissions: Record<CommissionStatus, number>;
  byStore: Array<{ store: StoreSlug; orders: number; revenue: number; commission: number }>;
  topInfluencers: Array<{
    influencerId: string;
    name: string;
    referralCode: string;
    orders: number;
    revenue: number;
    commission: number;
  }>;
}

/** What checkout sends when the shopper arrived through a referral link. */
export interface AffiliateReferralInput {
  code: string;
  clickId?: string | null;
}
