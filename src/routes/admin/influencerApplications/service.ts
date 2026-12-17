import crypto from 'crypto';

import type { IAffiliateRepository } from '../../../domain/repositories/IAffiliateRepository';
import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type {
  ApplicationListFilter,
  IInfluencerApplicationRepository,
} from '../../../domain/repositories/IInfluencerApplicationRepository';
import type { IStoreSettingsRepository } from '../../../domain/repositories/IStoreSettingsRepository';
import type { IMediaStorageService } from '../../../domain/services/IMediaStorageService';
import type { SocialPlatform } from '../../../domain/types/affiliate';
import type { PaginatedResult, StoreSlug } from '../../../domain/types/catalog';
import type {
  AffiliateProgramConfig,
  ApplicationDetail,
  ApplicationListItem,
  ApplicationPublicStatus,
  ApplicationSocialProfileInput,
  ApplicationStatus,
  ApplicationUploadKind,
} from '../../../domain/types/influencerApplication';
import type { CouponType } from '../../../domain/types/marketing';
import type { EmailOutbox } from '../../../services/email/EmailOutbox';
import {
  applicationApprovedEmail,
  applicationInfoRequestedEmail,
  applicationRejectedEmail,
  applicationSubmittedEmail,
  applicationUnderReviewEmail,
} from '../../../services/email/templates';
import type { TurnstileVerifier } from '../../../services/TurnstileVerifier';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';
import { referralCodeFromName } from '../affiliate/service';

const DAY_MS = 86_400_000;
const INFO_TOKEN_DAYS = 14;
const UPLOAD_MAX_AGE_MS = 2 * DAY_MS;

export const DEFAULT_PROGRAM_CONFIG: AffiliateProgramConfig = {
  defaultCommissionRate: 10,
  cookieDays: 30,
  termsVersion: '2026-12',
  termsUrl: null,
  privacyUrl: null,
  duplicateCheck: {
    byEmail: true,
    byPhone: true,
    bySocialUrl: true,
    reapplyAfterRejectionDays: 30,
    blockIfActiveInfluencer: true,
  },
};

/** Messages the applicant sees on the status page. */
const PUBLIC_MESSAGES: Record<ApplicationStatus, string> = {
  PENDING: 'We have received your application. It is waiting for review.',
  UNDER_REVIEW: 'Our partnerships team is reviewing your application.',
  INFO_REQUESTED: 'We need more information from you. Please use the link in our email to reply.',
  APPROVED: 'Your application was approved. Check your email for your referral link and code.',
  REJECTED: 'We could not accept your application this time. The reason is in the email we sent you.',
  WITHDRAWN: 'This application was withdrawn.',
};

const OPEN: ApplicationStatus[] = ['PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED'];

const PLATFORM_HOSTS: Partial<Record<SocialPlatform, RegExp>> = {
  INSTAGRAM: /(^|\.)instagram\.com$/,
  YOUTUBE: /(^|\.)(youtube\.com|youtu\.be)$/,
  FACEBOOK: /(^|\.)(facebook\.com|fb\.com)$/,
  TIKTOK: /(^|\.)tiktok\.com$/,
  X: /(^|\.)(x\.com|twitter\.com)$/,
};

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const normalizePhone = (phone: string) => phone.replace(/\D/g, '').slice(-12);

/** Host + path, lowercased, without protocol, www., query or trailing slash. */
export function normalizeSocialUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

export function assertPlatformUrl(platform: SocialPlatform, url: string): void {
  const re = PLATFORM_HOSTS[platform];
  if (!re) return;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // fall through to the error
  }
  if (!re.test(host)) {
    throw new BadRequestError(`The ${platform.toLowerCase()} link does not look like a ${platform.toLowerCase()} profile URL`, {
      fieldErrors: { socialProfiles: [`${url} is not a ${platform.toLowerCase()} link`] },
    });
  }
}

export interface SubmitApplicationInput {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  profilePhotoUploadId?: string | null;
  socialProfiles: ApplicationSocialProfileInput[];
  contentCategories: string[];
  audienceCountry: string;
  audienceAgeGroup: string;
  totalFollowers?: number | null;
  introduction: string;
  whyCollaborate: string;
  previousCollaborations?: string | null;
  portfolioUrl?: string | null;
  mediaKitUploadId?: string | null;
  preferredCollabTypes: string[];
  preferredContact: string;
  acceptTerms: boolean;
  acceptPrivacy: boolean;
  termsVersion: string;
  captchaToken?: string | null;
}

export interface ApproveInput {
  referralCode?: string | null;
  commissionRate?: number;
  cookieDays?: number;
  note?: string | null;
  coupon?: {
    code: string;
    store: StoreSlug | null;
    type: CouponType;
    value: number;
    minOrder?: number;
    maxDiscount?: number | null;
    usageLimit?: number | null;
    expiryDate: Date;
  } | null;
}

type Actor = { adminUserId: string | null };

export interface InfluencerApplicationServiceDeps {
  repo: IInfluencerApplicationRepository;
  affiliateRepo: IAffiliateRepository;
  settingsRepo: IStoreSettingsRepository;
  media: IMediaStorageService;
  outbox: EmailOutbox;
  captcha: TurnstileVerifier;
  auditRepo?: IAuditAndOperationsRepository;
  /** Public site root for links in emails, e.g. https://dzone.example. */
  siteUrl: string;
  ipSalt: string;
}

/**
 * The influencer application workflow:
 * PENDING -> UNDER_REVIEW <-> INFO_REQUESTED -> APPROVED | REJECTED.
 * Every change is a guarded update plus an event, so two admins cannot both
 * decide; emails go through the outbox after the decision commits.
 */
export class InfluencerApplicationService {
  constructor(private readonly deps: InfluencerApplicationServiceDeps) {}

  // -------------------------------------------------------------------------
  // Programme settings
  // -------------------------------------------------------------------------

  async getConfig(): Promise<AffiliateProgramConfig> {
    const settings = await this.deps.settingsRepo.findByStore('d-zone');
    const raw = (settings?.affiliateConfig ?? {}) as Partial<AffiliateProgramConfig>;
    return {
      ...DEFAULT_PROGRAM_CONFIG,
      ...raw,
      duplicateCheck: { ...DEFAULT_PROGRAM_CONFIG.duplicateCheck, ...(raw.duplicateCheck ?? {}) },
    };
  }

  async updateConfig(
    patch: Partial<Omit<AffiliateProgramConfig, 'duplicateCheck'>> & {
      duplicateCheck?: Partial<AffiliateProgramConfig['duplicateCheck']>;
    },
    actor: Actor,
  ): Promise<AffiliateProgramConfig> {
    const current = await this.getConfig();
    const next: AffiliateProgramConfig = {
      ...current,
      ...patch,
      duplicateCheck: { ...current.duplicateCheck, ...(patch.duplicateCheck ?? {}) },
    };
    await this.deps.settingsRepo.upsert('d-zone', {
      affiliateConfig: next as unknown as Record<string, unknown>,
    });
    await this.audit(actor, 'AFFILIATE_PROGRAM_UPDATE', 'd-zone', { fields: Object.keys(patch) });
    return next;
  }

  async publicProgram() {
    const c = await this.getConfig();
    return {
      commissionRate: c.defaultCommissionRate,
      cookieDays: c.cookieDays,
      termsVersion: c.termsVersion,
      termsUrl: c.termsUrl,
      privacyUrl: c.privacyUrl,
      captchaRequired: this.deps.captcha.isConfigured(),
    };
  }

  // -------------------------------------------------------------------------
  // Public
  // -------------------------------------------------------------------------

  async upload(kind: ApplicationUploadKind, file: { filename: string; mimeType: string; buffer: Buffer }) {
    const stored = await this.deps.media.upload({
      ...file,
      folder: 'applications',
      allowDocuments: kind === 'MEDIA_KIT',
    });
    const row = await this.deps.repo.createUpload({
      kind,
      url: stored.url,
      mimeType: file.mimeType,
      size: file.buffer.length,
    });
    return { uploadId: row.id };
  }

  async submit(
    input: SubmitApplicationInput,
    ctx: { ip: string | null; userAgent: string | null },
  ): Promise<{ applicationNumber: string; status: ApplicationStatus }> {
    if (!(await this.deps.captcha.verify(input.captchaToken, ctx.ip))) {
      throw new BadRequestError('Please complete the security check and try again');
    }
    const config = await this.getConfig();
    if (input.termsVersion !== config.termsVersion) {
      throw new ConflictError('The programme terms have changed. Please reload the page and accept the current terms.');
    }
    if (!input.acceptTerms || !input.acceptPrivacy) {
      throw new BadRequestError('You must accept the terms and the privacy policy');
    }
    for (const p of input.socialProfiles) assertPlatformUrl(p.platform, p.url);

    const emailNormalized = normalizeEmail(input.email);
    const phoneNormalized = normalizePhone(input.phone);
    const profiles = input.socialProfiles.map((p) => ({ ...p, urlNormalized: normalizeSocialUrl(p.url) }));
    const urls = profiles.map((p) => p.urlNormalized);
    if (new Set(urls).size !== urls.length) {
      throw new BadRequestError('The same social profile is listed twice');
    }

    await this.assertNotDuplicate(emailNormalized, phoneNormalized, urls, config);

    const uploadIds = [input.profilePhotoUploadId, input.mediaKitUploadId].filter((x): x is string => Boolean(x));
    const uploads = await this.deps.repo.findUploads(uploadIds);
    const uploadOf = (id: string | null | undefined, kind: ApplicationUploadKind) => {
      if (!id) return null;
      const u = uploads.find((x) => x.id === id);
      if (!u || u.kind !== kind || u.applicationId || Date.now() - u.createdAt.getTime() > UPLOAD_MAX_AGE_MS) {
        throw new BadRequestError('An uploaded file has expired. Please upload it again.');
      }
      return u.url;
    };
    const profilePhotoUrl = uploadOf(input.profilePhotoUploadId, 'PHOTO');
    const mediaKitUrl = uploadOf(input.mediaKitUploadId, 'MEDIA_KIT');

    const now = new Date();
    const totalFollowers =
      input.totalFollowers ?? profiles.reduce((sum, p) => sum + p.followers, 0);

    let created: { id: string; applicationNumber: string };
    let emailId: string;
    try {
      ({ created, emailId } = await runTransaction(async (tx) => {
        const app = await this.deps.repo.create(
          {
            fullName: input.fullName.trim(),
            email: input.email.trim(),
            emailNormalized,
            phone: input.phone.trim(),
            phoneNormalized,
            country: input.country.trim(),
            city: input.city.trim(),
            profilePhotoUrl,
            contentCategories: input.contentCategories,
            audienceCountry: input.audienceCountry,
            audienceAgeGroup: input.audienceAgeGroup,
            totalFollowers,
            introduction: input.introduction.trim(),
            whyCollaborate: input.whyCollaborate.trim(),
            previousCollaborations: input.previousCollaborations?.trim() || null,
            portfolioUrl: input.portfolioUrl?.trim() || null,
            mediaKitUrl,
            preferredCollabTypes: input.preferredCollabTypes,
            preferredContact: input.preferredContact,
            termsVersion: config.termsVersion,
            termsAcceptedAt: now,
            privacyAcceptedAt: now,
            ipHash: ctx.ip ? crypto.createHash('sha256').update(`${this.deps.ipSalt}:${ctx.ip}`).digest('hex') : null,
            userAgent: ctx.userAgent?.slice(0, 300) ?? null,
            socialProfiles: profiles,
            uploadIds,
          },
          tx,
        );
        const id = await this.deps.outbox.queue(
          {
            to: app.email,
            template: 'application_submitted',
            email: applicationSubmittedEmail({
              name: app.fullName,
              applicationNumber: app.applicationNumber,
              statusUrl: this.url('/affiliate/status'),
            }),
            refType: 'influencer_application',
            refId: app.id,
          },
          tx,
        );
        return { created: app, emailId: id };
      }));
    } catch (err) {
      // Lost the race against a concurrent submit with the same email.
      if ((err as { code?: string }).code === 'P2002') {
        throw new ConflictError('An application with this email is already being reviewed');
      }
      throw err;
    }

    void this.deps.outbox.dispatch([emailId]);
    if (this.deps.auditRepo) {
      void this.deps.auditRepo
        .createNotification({
          store: 'd-zone',
          type: 'SYSTEM',
          title: `New influencer application ${created.applicationNumber}`,
          message: `${input.fullName.trim()} applied to the partner programme`,
          link: `/admin/influencers/applications/${created.id}`,
        })
        .catch(() => {});
    }
    return { applicationNumber: created.applicationNumber, status: 'PENDING' };
  }

  private async assertNotDuplicate(
    email: string,
    phone: string,
    urls: string[],
    config: AffiliateProgramConfig,
  ): Promise<void> {
    const rules = config.duplicateCheck;
    const open = 'An application with these details is already being reviewed. You can check its status with the number we emailed you.';

    if (rules.blockIfActiveInfluencer) {
      const partner = await this.deps.affiliateRepo.findInfluencerByEmail(email);
      if (partner && partner.status === 'ACTIVE') {
        throw new ConflictError('This email already belongs to an active partner');
      }
    }
    if (rules.byEmail && (await this.deps.repo.findOpenByEmail(email))) throw new ConflictError(open);
    if (rules.byPhone && phone && (await this.deps.repo.findOpenByPhone(phone))) throw new ConflictError(open);
    if (rules.bySocialUrl && (await this.deps.repo.findOpenBySocialUrl(urls))) throw new ConflictError(open);

    if (rules.reapplyAfterRejectionDays > 0) {
      const last = await this.deps.repo.lastRejected(email);
      if (last) {
        const decidedAt = last.reviewedAt ?? last.updatedAt;
        const allowedFrom = new Date(decidedAt.getTime() + rules.reapplyAfterRejectionDays * DAY_MS);
        if (allowedFrom.getTime() > Date.now()) {
          throw new ConflictError(
            `You can apply again from ${allowedFrom.toISOString().slice(0, 10)}`,
            { reapplyFrom: allowedFrom.toISOString() },
          );
        }
      }
    }
  }

  /** Same answer for a wrong number or a wrong email, so neither can be probed. */
  async publicStatus(applicationNumber: string, email: string): Promise<ApplicationPublicStatus> {
    const app = await this.deps.repo.findByNumber(applicationNumber);
    if (!app || app.emailNormalized !== normalizeEmail(email)) {
      throw new NotFoundError('No application matches that number and email');
    }
    return {
      applicationNumber: app.applicationNumber,
      status: app.status,
      submittedAt: app.createdAt,
      updatedAt: app.updatedAt,
      message: PUBLIC_MESSAGES[app.status],
      infoRequestNote: app.status === 'INFO_REQUESTED' ? app.infoRequestNote : null,
    };
  }

  private async findByToken(token: string) {
    const app = await this.deps.repo.findByTokenHash(hashToken(token));
    if (
      !app ||
      app.status !== 'INFO_REQUESTED' ||
      !app.infoResponseExpiresAt ||
      app.infoResponseExpiresAt.getTime() < Date.now()
    ) {
      throw new NotFoundError('This link is invalid or has expired');
    }
    return app;
  }

  async infoRequestByToken(token: string) {
    const app = await this.findByToken(token);
    return {
      applicationNumber: app.applicationNumber,
      firstName: app.fullName.split(/\s+/)[0],
      message: app.infoRequestNote ?? '',
      expiresAt: app.infoResponseExpiresAt,
    };
  }

  async respondToInfoRequest(input: {
    token: string;
    response: string;
    portfolioUrl?: string | null;
    mediaKitUploadId?: string | null;
  }): Promise<{ applicationNumber: string; status: ApplicationStatus }> {
    const app = await this.findByToken(input.token);

    let mediaKitUrl: string | undefined;
    if (input.mediaKitUploadId) {
      const [u] = await this.deps.repo.findUploads([input.mediaKitUploadId]);
      if (!u || u.kind !== 'MEDIA_KIT' || u.applicationId) {
        throw new BadRequestError('The uploaded file has expired. Please upload it again.');
      }
      mediaKitUrl = u.url;
    }

    const ok = await runTransaction(async (tx) => {
      const moved = await this.deps.repo.transition(
        app.id,
        ['INFO_REQUESTED'],
        'UNDER_REVIEW',
        {
          infoResponse: input.response.trim(),
          infoRespondedAt: new Date(),
          // One-time link.
          infoResponseTokenHash: null,
          infoResponseExpiresAt: null,
          ...(mediaKitUrl ? { mediaKitUrl } : {}),
          ...(input.portfolioUrl ? { portfolioUrl: input.portfolioUrl.trim() } : {}),
        },
        { actor: 'APPLICANT', note: 'Applicant replied to the information request' },
        tx,
      );
      if (moved && input.mediaKitUploadId) {
        await this.deps.repo.linkUploads([input.mediaKitUploadId], app.id, tx);
      }
      return moved;
    });
    if (!ok) throw new NotFoundError('This link is invalid or has expired');

    if (this.deps.auditRepo) {
      void this.deps.auditRepo
        .createNotification({
          store: 'd-zone',
          type: 'SYSTEM',
          title: `Reply on ${app.applicationNumber}`,
          message: `${app.fullName} answered your information request`,
          link: `/admin/influencers/applications/${app.id}`,
        })
        .catch(() => {});
    }
    return { applicationNumber: app.applicationNumber, status: 'UNDER_REVIEW' };
  }

  // -------------------------------------------------------------------------
  // Admin
  // -------------------------------------------------------------------------

  async list(filter: ApplicationListFilter): Promise<
    PaginatedResult<ApplicationListItem> & { counts: Record<ApplicationStatus, number> }
  > {
    const [page, counts] = await Promise.all([this.deps.repo.list(filter), this.deps.repo.statusCounts()]);
    return { ...page, counts };
  }

  async detail(id: string): Promise<ApplicationDetail> {
    const d = await this.deps.repo.detail(id);
    if (!d) throw new NotFoundError('Application not found');
    return d;
  }

  async startReview(id: string, actor: Actor): Promise<ApplicationDetail> {
    const app = await this.core(id);
    const emailId = await runTransaction(async (tx) => {
      const ok = await this.deps.repo.transition(
        id,
        ['PENDING'],
        'UNDER_REVIEW',
        {},
        { actor: 'ADMIN', adminUserId: actor.adminUserId },
        tx,
      );
      if (!ok) throw new ConflictError(`Only pending applications can be moved to review (this one is ${app.status.toLowerCase()})`);
      return this.deps.outbox.queue(
        {
          to: app.email,
          template: 'application_under_review',
          email: applicationUnderReviewEmail({
            name: app.fullName,
            applicationNumber: app.applicationNumber,
            statusUrl: this.url('/affiliate/status'),
          }),
          refType: 'influencer_application',
          refId: id,
        },
        tx,
      );
    });
    void this.deps.outbox.dispatch([emailId]);
    await this.audit(actor, 'APPLICATION_START_REVIEW', id, {});
    return this.detail(id);
  }

  async requestInfo(id: string, message: string, actor: Actor): Promise<ApplicationDetail> {
    const app = await this.core(id);
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INFO_TOKEN_DAYS * DAY_MS);

    const emailId = await runTransaction(async (tx) => {
      const ok = await this.deps.repo.transition(
        id,
        ['PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED'],
        'INFO_REQUESTED',
        {
          infoRequestedAt: new Date(),
          infoRequestNote: message.trim(),
          // A new request replaces any earlier, unanswered link.
          infoResponseTokenHash: hashToken(token),
          infoResponseExpiresAt: expiresAt,
          infoResponse: null,
          infoRespondedAt: null,
        },
        { actor: 'ADMIN', adminUserId: actor.adminUserId, note: message.trim() },
        tx,
      );
      if (!ok) throw new ConflictError(`This application is already ${app.status.toLowerCase()}`);
      return this.deps.outbox.queue(
        {
          to: app.email,
          template: 'application_info_requested',
          email: applicationInfoRequestedEmail({
            name: app.fullName,
            applicationNumber: app.applicationNumber,
            message: message.trim(),
            respondUrl: this.url(`/affiliate/respond?token=${encodeURIComponent(token)}`),
            expiresAt,
          }),
          refType: 'influencer_application',
          refId: id,
        },
        tx,
      );
    });
    void this.deps.outbox.dispatch([emailId]);
    await this.audit(actor, 'APPLICATION_REQUEST_INFO', id, {});
    return this.detail(id);
  }

  async approve(id: string, input: ApproveInput, actor: Actor): Promise<ApplicationDetail> {
    const app = await this.core(id);
    const config = await this.getConfig();
    const commissionRate = input.commissionRate ?? config.defaultCommissionRate;
    const cookieDays = input.cookieDays ?? config.cookieDays;

    let result: { referralCode: string; created: boolean; influencerId: string };
    let emailId: string;
    try {
      ({ result, emailId } = await runTransaction(async (tx) => {
        const ok = await this.deps.repo.transition(
          id,
          OPEN,
          'APPROVED',
          {
            reviewedById: actor.adminUserId,
            reviewedAt: new Date(),
            infoResponseTokenHash: null,
            infoResponseExpiresAt: null,
          },
          { actor: 'ADMIN', adminUserId: actor.adminUserId, note: input.note?.trim() || null },
          tx,
        );
        if (!ok) throw new ConflictError(`This application has already been decided (${app.status.toLowerCase()})`);

        const r = await this.deps.affiliateRepo.upsertFromApplication(
          {
            applicationId: id,
            name: app.fullName,
            email: app.email,
            phone: app.phone,
            avatar: app.profilePhotoUrl,
            city: app.city,
            country: app.country,
            niche: app.contentCategories[0] ?? null,
            referralCode: input.referralCode?.trim() || null,
            baseCode: referralCodeFromName(app.fullName),
            commissionRate,
            cookieDays,
            createdById: actor.adminUserId,
            socialProfiles: app.socialProfiles.map((p) => ({
              platform: p.platform,
              url: p.url,
              handle: p.handle,
              followers: p.followers,
            })),
            coupon: input.coupon
              ? {
                  ...input.coupon,
                  minOrder: input.coupon.minOrder ?? 0,
                  maxDiscount: input.coupon.maxDiscount ?? null,
                  usageLimit: input.coupon.usageLimit ?? null,
                }
              : null,
          },
          tx,
        );

        const couponDescription = input.coupon
          ? input.coupon.type === 'PERCENTAGE'
            ? `${input.coupon.value}% off for your audience`
            : `Rs. ${input.coupon.value} off for your audience`
          : null;
        const mail = await this.deps.outbox.queue(
          {
            to: app.email,
            template: 'application_approved',
            email: applicationApprovedEmail({
              name: app.fullName,
              applicationNumber: app.applicationNumber,
              referralCode: r.referralCode,
              referralLink: this.url(`/?ref=${encodeURIComponent(r.referralCode)}`),
              commissionRate,
              cookieDays,
              coupon: input.coupon && couponDescription
                ? { code: input.coupon.code.trim().toUpperCase(), description: couponDescription }
                : null,
            }),
            refType: 'influencer_application',
            refId: id,
          },
          tx,
        );
        return { result: r, emailId: mail };
      }));
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'REFERRAL_CODE_TAKEN') throw new ConflictError((err as Error).message);
      if (code === 'P2002') throw new ConflictError('That coupon code or referral code is already in use');
      throw err;
    }

    void this.deps.outbox.dispatch([emailId]);
    await this.audit(actor, 'APPLICATION_APPROVE', id, {
      influencerId: result.influencerId,
      referralCode: result.referralCode,
      createdInfluencer: result.created,
      commissionRate,
    });
    return this.detail(id);
  }

  async reject(id: string, reason: string, actor: Actor): Promise<ApplicationDetail> {
    const app = await this.core(id);
    const config = await this.getConfig();
    const emailId = await runTransaction(async (tx) => {
      const ok = await this.deps.repo.transition(
        id,
        OPEN,
        'REJECTED',
        {
          reviewedById: actor.adminUserId,
          reviewedAt: new Date(),
          rejectionReason: reason.trim(),
          infoResponseTokenHash: null,
          infoResponseExpiresAt: null,
        },
        { actor: 'ADMIN', adminUserId: actor.adminUserId, note: reason.trim() },
        tx,
      );
      if (!ok) throw new ConflictError(`This application has already been decided (${app.status.toLowerCase()})`);
      return this.deps.outbox.queue(
        {
          to: app.email,
          template: 'application_rejected',
          email: applicationRejectedEmail({
            name: app.fullName,
            applicationNumber: app.applicationNumber,
            reason: reason.trim(),
            reapplyAfterDays: config.duplicateCheck.reapplyAfterRejectionDays,
          }),
          refType: 'influencer_application',
          refId: id,
        },
        tx,
      );
    });
    void this.deps.outbox.dispatch([emailId]);
    await this.audit(actor, 'APPLICATION_REJECT', id, { reason: reason.trim() });
    return this.detail(id);
  }

  async addNote(id: string, body: string, actor: Actor): Promise<ApplicationDetail> {
    await this.core(id);
    if (!actor.adminUserId) throw new ForbiddenError('Admin session required');
    await this.deps.repo.addNote(id, actor.adminUserId, body.trim());
    return this.detail(id);
  }

  private async core(id: string) {
    const app = await this.deps.repo.findCore(id);
    if (!app) throw new NotFoundError('Application not found');
    return app;
  }

  private url(path: string): string {
    return `${this.deps.siteUrl.replace(/\/+$/, '')}${path}`;
  }

  private async audit(actor: Actor, action: string, resourceId: string, details: Record<string, unknown>) {
    if (!this.deps.auditRepo) return;
    await this.deps.auditRepo
      .recordAuditLog({
        adminUserId: actor.adminUserId,
        action,
        resource: 'influencer_application',
        resourceId,
        details,
      })
      .catch(() => {});
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
