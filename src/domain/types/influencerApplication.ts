import type { SocialPlatform } from './affiliate';

export type ApplicationStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'INFO_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN';

export const OPEN_APPLICATION_STATUSES: ApplicationStatus[] = ['PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED'];

export type ApplicationActor = 'APPLICANT' | 'ADMIN' | 'SYSTEM';
export type ApplicationUploadKind = 'PHOTO' | 'MEDIA_KIT';

export interface ApplicationSocialProfileInput {
  platform: SocialPlatform;
  url: string;
  handle: string | null;
  followers: number;
  engagementRate: number | null;
  primaryCategory: string | null;
}

export interface ApplicationSocialProfile extends ApplicationSocialProfileInput {
  id: string;
}

export interface ApplicationListItem {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  primaryPlatform: SocialPlatform | null;
  totalFollowers: number;
  contentCategories: string[];
  profilePhotoUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApplicationEvent {
  id: string;
  fromStatus: ApplicationStatus | null;
  toStatus: ApplicationStatus;
  actor: ApplicationActor;
  adminName: string | null;
  note: string | null;
  createdAt: Date;
}

export interface ApplicationNote {
  id: string;
  body: string;
  adminName: string | null;
  createdAt: Date;
}

export interface ApplicationDetail extends ApplicationListItem {
  audienceCountry: string;
  audienceAgeGroup: string;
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
  infoRequestedAt: Date | null;
  infoRequestNote: string | null;
  infoResponse: string | null;
  infoRespondedAt: Date | null;
  reviewedAt: Date | null;
  reviewedByName: string | null;
  rejectionReason: string | null;
  socialProfiles: ApplicationSocialProfile[];
  events: ApplicationEvent[];
  notes: ApplicationNote[];
  influencer: { id: string; referralCode: string; status: string } | null;
  /** Other applications from the same email or phone. */
  related: Array<{ id: string; applicationNumber: string; status: ApplicationStatus; createdAt: Date }>;
}

/** What the applicant may see. */
export interface ApplicationPublicStatus {
  applicationNumber: string;
  status: ApplicationStatus;
  submittedAt: Date;
  updatedAt: Date;
  message: string;
  infoRequestNote: string | null;
}

export interface DuplicateCheckConfig {
  byEmail: boolean;
  byPhone: boolean;
  bySocialUrl: boolean;
  /** 0 = may reapply at once. */
  reapplyAfterRejectionDays: number;
  blockIfActiveInfluencer: boolean;
}

/** Programme settings, kept in StoreSettings(d-zone).affiliateConfig. */
export interface AffiliateProgramConfig {
  defaultCommissionRate: number;
  cookieDays: number;
  termsVersion: string;
  termsUrl: string | null;
  privacyUrl: string | null;
  duplicateCheck: DuplicateCheckConfig;
}
