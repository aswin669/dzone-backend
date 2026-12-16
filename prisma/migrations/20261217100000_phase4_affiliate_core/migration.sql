-- CreateEnum
CREATE TYPE "InfluencerStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('INSTAGRAM', 'YOUTUBE', 'FACEBOOK', 'TIKTOK', 'X', 'WEBSITE', 'OTHER');

-- CreateEnum
CREATE TYPE "AffiliateSource" AS ENUM ('LINK', 'COUPON');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'REVERSED');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayoutMethod" AS ENUM ('UPI', 'BANK_TRANSFER', 'OTHER');

-- AlterTable
ALTER TABLE "coupons" ADD COLUMN     "influencerId" TEXT,
ADD COLUMN     "pausedByInfluencer" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "influencers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "avatar" TEXT,
    "city" TEXT,
    "country" TEXT,
    "niche" TEXT,
    "notes" TEXT,
    "referralCode" TEXT NOT NULL,
    "commissionRate" DECIMAL(5,2) NOT NULL,
    "cookieDays" INTEGER NOT NULL DEFAULT 30,
    "status" "InfluencerStatus" NOT NULL DEFAULT 'ACTIVE',
    "statusReason" TEXT,
    "statusChangedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "influencers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "influencer_social_profiles" (
    "id" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "url" TEXT NOT NULL,
    "handle" TEXT,
    "followers" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "influencer_social_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_clicks" (
    "id" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "store" "StoreType" NOT NULL,
    "landingPath" TEXT,
    "visitorId" TEXT NOT NULL,
    "ipHash" TEXT,
    "userAgent" TEXT,
    "referrer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_clicks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_commissions" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "store" "StoreType" NOT NULL,
    "source" "AffiliateSource" NOT NULL,
    "clickId" TEXT,
    "couponId" TEXT,
    "orderTotal" DECIMAL(12,2) NOT NULL,
    "baseAmount" DECIMAL(12,2) NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "refundedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "lockUntil" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedReason" TEXT,
    "payoutId" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "affiliate_commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_payouts" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PayoutMethod" NOT NULL,
    "transactionRef" TEXT,
    "notes" TEXT,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "affiliate_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "influencers_email_key" ON "influencers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "influencers_referralCode_key" ON "influencers"("referralCode");

-- CreateIndex
CREATE INDEX "influencers_status_idx" ON "influencers"("status");

-- CreateIndex
CREATE INDEX "influencer_social_profiles_influencerId_idx" ON "influencer_social_profiles"("influencerId");

-- CreateIndex
CREATE INDEX "affiliate_clicks_influencerId_createdAt_idx" ON "affiliate_clicks"("influencerId", "createdAt");

-- CreateIndex
CREATE INDEX "affiliate_clicks_visitorId_influencerId_createdAt_idx" ON "affiliate_clicks"("visitorId", "influencerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_commissions_orderId_key" ON "affiliate_commissions"("orderId");

-- CreateIndex
CREATE INDEX "affiliate_commissions_influencerId_status_idx" ON "affiliate_commissions"("influencerId", "status");

-- CreateIndex
CREATE INDEX "affiliate_commissions_status_lockUntil_idx" ON "affiliate_commissions"("status", "lockUntil");

-- CreateIndex
CREATE INDEX "affiliate_commissions_payoutId_idx" ON "affiliate_commissions"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_payouts_reference_key" ON "affiliate_payouts"("reference");

-- CreateIndex
CREATE INDEX "affiliate_payouts_influencerId_status_idx" ON "affiliate_payouts"("influencerId", "status");

-- CreateIndex
CREATE INDEX "coupons_influencerId_idx" ON "coupons"("influencerId");

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "influencers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencers" ADD CONSTRAINT "influencers_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_social_profiles" ADD CONSTRAINT "influencer_social_profiles_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "influencers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "affiliate_clicks_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "influencers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "influencers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_clickId_fkey" FOREIGN KEY ("clickId") REFERENCES "affiliate_clicks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "affiliate_payouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_payouts" ADD CONSTRAINT "affiliate_payouts_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "influencers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_payouts" ADD CONSTRAINT "affiliate_payouts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Integrity rules the schema language cannot express.
ALTER TABLE "influencers" ADD CONSTRAINT "influencers_rate_range" CHECK ("commissionRate" >= 0 AND "commissionRate" <= 100);
ALTER TABLE "influencers" ADD CONSTRAINT "influencers_cookie_days_range" CHECK ("cookieDays" BETWEEN 1 AND 365);
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_amount_nonneg" CHECK ("amount" >= 0 AND "baseAmount" >= 0);
ALTER TABLE "affiliate_payouts" ADD CONSTRAINT "affiliate_payouts_amount_nonneg" CHECK ("amount" >= 0);

-- Payout references: PAY-000001.
CREATE SEQUENCE IF NOT EXISTS payout_number_seq START 1;
