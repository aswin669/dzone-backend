import { Prisma } from '@prisma/client';

import type {
  ApplicationCore,
  ApplicationEventInput,
  ApplicationListFilter,
  ApplicationTransitionData,
  CreateApplicationData,
  IInfluencerApplicationRepository,
  UploadRow,
} from '../../domain/repositories/IInfluencerApplicationRepository';
import type { SocialPlatform } from '../../domain/types/affiliate';
import type { PaginatedResult } from '../../domain/types/catalog';
import {
  OPEN_APPLICATION_STATUSES,
  type ApplicationDetail,
  type ApplicationListItem,
  type ApplicationStatus,
  type ApplicationUploadKind,
} from '../../domain/types/influencerApplication';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

const PROFILE_SELECT = {
  id: true,
  platform: true,
  url: true,
  handle: true,
  followers: true,
  engagementRate: true,
  primaryCategory: true,
} satisfies Prisma.ApplicationSocialProfileSelect;

const CORE_INCLUDE = {
  socialProfiles: { select: PROFILE_SELECT, orderBy: { followers: 'desc' } },
} satisfies Prisma.InfluencerApplicationInclude;

type CoreRow = Prisma.InfluencerApplicationGetPayload<{ include: typeof CORE_INCLUDE }>;

function mapProfile(p: CoreRow['socialProfiles'][number]) {
  return {
    id: p.id,
    platform: p.platform as SocialPlatform,
    url: p.url,
    handle: p.handle,
    followers: p.followers,
    engagementRate: p.engagementRate === null ? null : Number(p.engagementRate),
    primaryCategory: p.primaryCategory,
  };
}

function mapCore(row: CoreRow): ApplicationCore {
  return {
    id: row.id,
    applicationNumber: row.applicationNumber,
    status: row.status,
    fullName: row.fullName,
    email: row.email,
    emailNormalized: row.emailNormalized,
    phone: row.phone,
    city: row.city,
    country: row.country,
    profilePhotoUrl: row.profilePhotoUrl,
    contentCategories: row.contentCategories,
    infoRequestNote: row.infoRequestNote,
    infoResponseExpiresAt: row.infoResponseExpiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    socialProfiles: row.socialProfiles.map(mapProfile),
  };
}

function mapListItem(row: CoreRow): ApplicationListItem {
  return {
    id: row.id,
    applicationNumber: row.applicationNumber,
    status: row.status,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    city: row.city,
    country: row.country,
    primaryPlatform: (row.socialProfiles[0]?.platform as SocialPlatform | undefined) ?? null,
    totalFollowers: row.totalFollowers,
    contentCategories: row.contentCategories,
    profilePhotoUrl: row.profilePhotoUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class InfluencerApplicationRepository implements IInfluencerApplicationRepository {
  async createUpload(data: { kind: ApplicationUploadKind; url: string; mimeType: string; size: number }) {
    return prisma.applicationUpload.create({ data, select: { id: true } });
  }

  async findUploads(ids: string[], tx?: PrismaTransactionClient): Promise<UploadRow[]> {
    if (ids.length === 0) return [];
    return (tx ?? prisma).applicationUpload.findMany({
      where: { id: { in: ids } },
      select: { id: true, kind: true, url: true, applicationId: true, createdAt: true },
    });
  }

  async linkUploads(ids: string[], applicationId: string, tx: PrismaTransactionClient): Promise<void> {
    if (ids.length === 0) return;
    await tx.applicationUpload.updateMany({
      where: { id: { in: ids }, applicationId: null },
      data: { applicationId },
    });
  }

  async create(data: CreateApplicationData, tx: PrismaTransactionClient): Promise<ApplicationCore> {
    const seq = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT nextval('influencer_application_seq') AS n`;
    const applicationNumber = `INF-${new Date().getUTCFullYear()}-${String(seq[0].n).padStart(6, '0')}`;
    const { socialProfiles, uploadIds, ...fields } = data;

    const row = await tx.influencerApplication.create({
      data: {
        ...fields,
        applicationNumber,
        socialProfiles: {
          create: socialProfiles.map((p) => ({
            platform: p.platform,
            url: p.url,
            urlNormalized: p.urlNormalized,
            handle: p.handle,
            followers: p.followers,
            engagementRate: p.engagementRate,
            primaryCategory: p.primaryCategory,
          })),
        },
        events: {
          create: { fromStatus: null, toStatus: 'PENDING', actor: 'APPLICANT', note: 'Application submitted' },
        },
      },
      include: CORE_INCLUDE,
    });
    await this.linkUploads(uploadIds, row.id, tx);
    return mapCore(row);
  }

  private async findOne(where: Prisma.InfluencerApplicationWhereInput, tx?: PrismaTransactionClient) {
    const row = await (tx ?? prisma).influencerApplication.findFirst({
      where,
      include: CORE_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapCore(row) : null;
  }

  findOpenByEmail(emailNormalized: string) {
    return this.findOne({ emailNormalized, status: { in: OPEN_APPLICATION_STATUSES } });
  }

  findOpenByPhone(phoneNormalized: string) {
    return this.findOne({ phoneNormalized, status: { in: OPEN_APPLICATION_STATUSES } });
  }

  findOpenBySocialUrl(urlsNormalized: string[]) {
    if (urlsNormalized.length === 0) return Promise.resolve(null);
    return this.findOne({
      status: { in: OPEN_APPLICATION_STATUSES },
      socialProfiles: { some: { urlNormalized: { in: urlsNormalized } } },
    });
  }

  async lastRejected(emailNormalized: string) {
    return prisma.influencerApplication.findFirst({
      where: { emailNormalized, status: 'REJECTED' },
      orderBy: { updatedAt: 'desc' },
      select: { reviewedAt: true, updatedAt: true },
    });
  }

  findCore(id: string, tx?: PrismaTransactionClient) {
    return this.findOne({ id }, tx);
  }

  findByNumber(applicationNumber: string) {
    return this.findOne({ applicationNumber: applicationNumber.trim().toUpperCase() });
  }

  findByTokenHash(hash: string) {
    return this.findOne({ infoResponseTokenHash: hash });
  }

  private listWhere(filter: ApplicationListFilter): Prisma.InfluencerApplicationWhereInput {
    const where: Prisma.InfluencerApplicationWhereInput = {};
    if (filter.platform) where.socialProfiles = { some: { platform: filter.platform } };
    if (filter.category) where.contentCategories = { has: filter.category };
    if (filter.from || filter.to) {
      where.createdAt = {
        ...(filter.from ? { gte: filter.from } : {}),
        ...(filter.to ? { lt: filter.to } : {}),
      };
    }
    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { applicationNumber: { contains: q, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  async list(filter: ApplicationListFilter): Promise<PaginatedResult<ApplicationListItem>> {
    const where = { ...this.listWhere(filter), ...(filter.status ? { status: filter.status } : {}) };
    const [rows, total] = await Promise.all([
      prisma.influencerApplication.findMany({
        where,
        include: CORE_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      prisma.influencerApplication.count({ where }),
    ]);
    return {
      items: rows.map(mapListItem),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async statusCounts(): Promise<Record<ApplicationStatus, number>> {
    const groups = await prisma.influencerApplication.groupBy({ by: ['status'], _count: { _all: true } });
    const counts: Record<ApplicationStatus, number> = {
      PENDING: 0,
      UNDER_REVIEW: 0,
      INFO_REQUESTED: 0,
      APPROVED: 0,
      REJECTED: 0,
      WITHDRAWN: 0,
    };
    for (const g of groups) counts[g.status] = g._count._all;
    return counts;
  }

  async detail(id: string): Promise<ApplicationDetail | null> {
    const row = await prisma.influencerApplication.findUnique({
      where: { id },
      include: {
        ...CORE_INCLUDE,
        reviewedBy: { select: { name: true } },
        events: { orderBy: { createdAt: 'asc' }, include: { adminUser: { select: { name: true } } } },
        notes: { orderBy: { createdAt: 'desc' }, include: { adminUser: { select: { name: true } } } },
        influencer: { select: { id: true, referralCode: true, status: true } },
      },
    });
    if (!row) return null;

    const related = await prisma.influencerApplication.findMany({
      where: {
        id: { not: id },
        OR: [{ emailNormalized: row.emailNormalized }, { phoneNormalized: row.phoneNormalized }],
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, applicationNumber: true, status: true, createdAt: true },
    });

    return {
      ...mapListItem(row),
      audienceCountry: row.audienceCountry,
      audienceAgeGroup: row.audienceAgeGroup,
      introduction: row.introduction,
      whyCollaborate: row.whyCollaborate,
      previousCollaborations: row.previousCollaborations,
      portfolioUrl: row.portfolioUrl,
      mediaKitUrl: row.mediaKitUrl,
      preferredCollabTypes: row.preferredCollabTypes,
      preferredContact: row.preferredContact,
      termsVersion: row.termsVersion,
      termsAcceptedAt: row.termsAcceptedAt,
      privacyAcceptedAt: row.privacyAcceptedAt,
      infoRequestedAt: row.infoRequestedAt,
      infoRequestNote: row.infoRequestNote,
      infoResponse: row.infoResponse,
      infoRespondedAt: row.infoRespondedAt,
      reviewedAt: row.reviewedAt,
      reviewedByName: row.reviewedBy?.name ?? null,
      rejectionReason: row.rejectionReason,
      socialProfiles: row.socialProfiles.map(mapProfile),
      events: row.events.map((e) => ({
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        actor: e.actor,
        adminName: e.adminUser?.name ?? null,
        note: e.note,
        createdAt: e.createdAt,
      })),
      notes: row.notes.map((n) => ({
        id: n.id,
        body: n.body,
        adminName: n.adminUser?.name ?? null,
        createdAt: n.createdAt,
      })),
      influencer: row.influencer,
      related,
    };
  }

  async transition(
    id: string,
    from: ApplicationStatus[],
    to: ApplicationStatus,
    data: ApplicationTransitionData,
    event: ApplicationEventInput,
    tx: PrismaTransactionClient,
  ): Promise<boolean> {
    const locked = await tx.$queryRaw<Array<{ status: ApplicationStatus }>>`
      SELECT "status"::text AS "status" FROM "influencer_applications" WHERE "id" = ${id} FOR UPDATE`;
    const current = locked[0]?.status;
    if (!current || !from.includes(current)) return false;

    await tx.influencerApplication.update({ where: { id }, data: { ...data, status: to } });
    await tx.influencerApplicationEvent.create({
      data: {
        applicationId: id,
        fromStatus: current,
        toStatus: to,
        actor: event.actor,
        adminUserId: event.adminUserId ?? null,
        note: event.note ?? null,
      },
    });
    return true;
  }

  async addNote(id: string, adminUserId: string | null, body: string): Promise<void> {
    await prisma.influencerApplicationNote.create({ data: { applicationId: id, adminUserId, body } });
  }
}
