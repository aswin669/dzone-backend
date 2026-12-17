import type { PaginatedResult } from '../types/catalog';
import type { SocialPlatform } from '../types/affiliate';
import type {
  ApplicationActor,
  ApplicationDetail,
  ApplicationListItem,
  ApplicationSocialProfileInput,
  ApplicationStatus,
  ApplicationUploadKind,
} from '../types/influencerApplication';
import type { PrismaTransactionClient } from '../../utils/transaction';

export interface CreateApplicationData {
  fullName: string;
  email: string;
  emailNormalized: string;
  phone: string;
  phoneNormalized: string;
  country: string;
  city: string;
  profilePhotoUrl: string | null;
  contentCategories: string[];
  audienceCountry: string;
  audienceAgeGroup: string;
  totalFollowers: number;
  introduction: string;
  whyCollaborate: string;
  previousCollaborations: string | null;
  portfolioUrl: string | null;
  mediaKitUrl: string | null;
  preferredCollabTypes: string[];
  preferredContact: string;
  termsVersion: string;
  termsAcceptedAt: Date;
  privacyAcceptedAt: Date;
  ipHash: string | null;
  userAgent: string | null;
  socialProfiles: Array<ApplicationSocialProfileInput & { urlNormalized: string }>;
  uploadIds: string[];
}

export interface ApplicationListFilter {
  status?: ApplicationStatus;
  platform?: SocialPlatform;
  category?: string;
  search?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

export interface ApplicationEventInput {
  actor: ApplicationActor;
  adminUserId?: string | null;
  note?: string | null;
}

/** Fields a status change may also set. */
export interface ApplicationTransitionData {
  infoRequestedAt?: Date | null;
  infoRequestNote?: string | null;
  infoResponseTokenHash?: string | null;
  infoResponseExpiresAt?: Date | null;
  infoResponse?: string | null;
  infoRespondedAt?: Date | null;
  reviewedById?: string | null;
  reviewedAt?: Date | null;
  rejectionReason?: string | null;
  mediaKitUrl?: string | null;
  portfolioUrl?: string | null;
}

/** Minimal row for rules and emails. */
export interface ApplicationCore {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  fullName: string;
  email: string;
  emailNormalized: string;
  phone: string;
  city: string;
  country: string;
  profilePhotoUrl: string | null;
  contentCategories: string[];
  infoRequestNote: string | null;
  infoResponseExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  socialProfiles: ApplicationSocialProfileInput[];
}

export interface UploadRow {
  id: string;
  kind: ApplicationUploadKind;
  url: string;
  applicationId: string | null;
  createdAt: Date;
}

export interface IInfluencerApplicationRepository {
  createUpload(data: { kind: ApplicationUploadKind; url: string; mimeType: string; size: number }): Promise<{ id: string }>;
  findUploads(ids: string[], tx?: PrismaTransactionClient): Promise<UploadRow[]>;
  linkUploads(ids: string[], applicationId: string, tx: PrismaTransactionClient): Promise<void>;

  create(data: CreateApplicationData, tx: PrismaTransactionClient): Promise<ApplicationCore>;

  findOpenByEmail(emailNormalized: string): Promise<ApplicationCore | null>;
  findOpenByPhone(phoneNormalized: string): Promise<ApplicationCore | null>;
  findOpenBySocialUrl(urlsNormalized: string[]): Promise<ApplicationCore | null>;
  lastRejected(emailNormalized: string): Promise<{ reviewedAt: Date | null; updatedAt: Date } | null>;

  findCore(id: string, tx?: PrismaTransactionClient): Promise<ApplicationCore | null>;
  findByNumber(applicationNumber: string): Promise<ApplicationCore | null>;
  findByTokenHash(hash: string): Promise<ApplicationCore | null>;

  list(filter: ApplicationListFilter): Promise<PaginatedResult<ApplicationListItem>>;
  statusCounts(): Promise<Record<ApplicationStatus, number>>;
  detail(id: string): Promise<ApplicationDetail | null>;

  /**
   * Moves the application from one of `from` to `to` (a guarded update, so a
   * concurrent decision loses) and records the event. False if it was not in
   * `from`.
   */
  transition(
    id: string,
    from: ApplicationStatus[],
    to: ApplicationStatus,
    data: ApplicationTransitionData,
    event: ApplicationEventInput,
    tx: PrismaTransactionClient,
  ): Promise<boolean>;
  addNote(id: string, adminUserId: string | null, body: string): Promise<void>;
}
