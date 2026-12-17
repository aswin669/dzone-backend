-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApplicationActor" AS ENUM ('APPLICANT', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ApplicationUploadKind" AS ENUM ('PHOTO', 'MEDIA_KIT');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "influencers" ADD COLUMN     "applicationId" TEXT;

-- CreateTable
CREATE TABLE "influencer_applications" (
    "id" TEXT NOT NULL,
    "applicationNumber" TEXT NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "phoneNormalized" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "profilePhotoUrl" TEXT,
    "contentCategories" TEXT[],
    "audienceCountry" TEXT NOT NULL,
    "audienceAgeGroup" TEXT NOT NULL,
    "totalFollowers" INTEGER NOT NULL,
    "introduction" TEXT NOT NULL,
    "whyCollaborate" TEXT NOT NULL,
    "previousCollaborations" TEXT,
    "portfolioUrl" TEXT,
    "mediaKitUrl" TEXT,
    "preferredCollabTypes" TEXT[],
    "preferredContact" TEXT NOT NULL,
    "termsVersion" TEXT NOT NULL,
    "termsAcceptedAt" TIMESTAMP(3) NOT NULL,
    "privacyAcceptedAt" TIMESTAMP(3) NOT NULL,
    "infoRequestedAt" TIMESTAMP(3),
    "infoRequestNote" TEXT,
    "infoResponseTokenHash" TEXT,
    "infoResponseExpiresAt" TIMESTAMP(3),
    "infoResponse" TEXT,
    "infoRespondedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "ipHash" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "influencer_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_social_profiles" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "url" TEXT NOT NULL,
    "urlNormalized" TEXT NOT NULL,
    "handle" TEXT,
    "followers" INTEGER NOT NULL,
    "engagementRate" DECIMAL(5,2),
    "primaryCategory" TEXT,

    CONSTRAINT "application_social_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "influencer_application_events" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "fromStatus" "ApplicationStatus",
    "toStatus" "ApplicationStatus" NOT NULL,
    "actor" "ApplicationActor" NOT NULL,
    "adminUserId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "influencer_application_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "influencer_application_notes" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "adminUserId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "influencer_application_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_uploads" (
    "id" TEXT NOT NULL,
    "kind" "ApplicationUploadKind" NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "applicationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_logs" (
    "id" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "refType" TEXT,
    "refId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "influencer_applications_applicationNumber_key" ON "influencer_applications"("applicationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "influencer_applications_infoResponseTokenHash_key" ON "influencer_applications"("infoResponseTokenHash");

-- CreateIndex
CREATE INDEX "influencer_applications_status_createdAt_idx" ON "influencer_applications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "influencer_applications_emailNormalized_idx" ON "influencer_applications"("emailNormalized");

-- CreateIndex
CREATE INDEX "influencer_applications_phoneNormalized_idx" ON "influencer_applications"("phoneNormalized");

-- CreateIndex
CREATE INDEX "application_social_profiles_applicationId_idx" ON "application_social_profiles"("applicationId");

-- CreateIndex
CREATE INDEX "application_social_profiles_urlNormalized_idx" ON "application_social_profiles"("urlNormalized");

-- CreateIndex
CREATE INDEX "influencer_application_events_applicationId_createdAt_idx" ON "influencer_application_events"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "influencer_application_notes_applicationId_createdAt_idx" ON "influencer_application_notes"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "application_uploads_applicationId_idx" ON "application_uploads"("applicationId");

-- CreateIndex
CREATE INDEX "email_logs_status_createdAt_idx" ON "email_logs"("status", "createdAt");

-- CreateIndex
CREATE INDEX "email_logs_refType_refId_idx" ON "email_logs"("refType", "refId");

-- CreateIndex
CREATE UNIQUE INDEX "influencers_applicationId_key" ON "influencers"("applicationId");

-- AddForeignKey
ALTER TABLE "influencers" ADD CONSTRAINT "influencers_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "influencer_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_applications" ADD CONSTRAINT "influencer_applications_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_social_profiles" ADD CONSTRAINT "application_social_profiles_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "influencer_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_application_events" ADD CONSTRAINT "influencer_application_events_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "influencer_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_application_events" ADD CONSTRAINT "influencer_application_events_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_application_notes" ADD CONSTRAINT "influencer_application_notes_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "influencer_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "influencer_application_notes" ADD CONSTRAINT "influencer_application_notes_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_uploads" ADD CONSTRAINT "application_uploads_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "influencer_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- At most one open application per email, even under concurrent submits.
CREATE UNIQUE INDEX IF NOT EXISTS "influencer_applications_open_email_key"
  ON "influencer_applications" ("emailNormalized")
  WHERE "status" IN ('PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED');

ALTER TABLE "influencer_applications" ADD CONSTRAINT "influencer_applications_followers_nonneg" CHECK ("totalFollowers" >= 0);

-- Application numbers: INF-2026-000123.
CREATE SEQUENCE IF NOT EXISTS influencer_application_seq START 1;
