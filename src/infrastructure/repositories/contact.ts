import {
  ContactInquiry,
  ContactStatus as PrismaContactStatus,
  Prisma,
} from '@prisma/client';

import type {
  CreateContactData,
  IContactRepository,
} from '../../domain/repositories/IContactRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type {
  ContactInquiryEntity,
  ContactStatus,
} from '../../domain/types/extras';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapContact(row: ContactInquiry): ContactInquiryEntity {
  return {
    id: row.id,
    store: row.store ? fromPrismaStore(row.store) : null,
    name: row.name,
    email: row.email,
    phone: row.phone,
    subject: row.subject,
    message: row.message,
    status: row.status as ContactStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ContactRepository implements IContactRepository {
  async create(data: CreateContactData): Promise<ContactInquiryEntity> {
    const row = await prisma.contactInquiry.create({
      data: {
        store: data.store ? toPrismaStore(data.store) : null,
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        subject: data.subject ?? null,
        message: data.message,
      },
    });
    return mapContact(row);
  }

  async findMany(filter: {
    store?: StoreSlug;
    status?: ContactStatus;
  }): Promise<ContactInquiryEntity[]> {
    const where: Prisma.ContactInquiryWhereInput = {
      ...(filter.store ? { store: toPrismaStore(filter.store) } : {}),
      ...(filter.status
        ? { status: filter.status as PrismaContactStatus }
        : {}),
    };

    const rows = await prisma.contactInquiry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapContact);
  }

  async findById(id: string): Promise<ContactInquiryEntity | null> {
    const row = await prisma.contactInquiry.findUnique({ where: { id } });
    return row ? mapContact(row) : null;
  }

  async updateStatus(
    id: string,
    status: ContactStatus,
  ): Promise<ContactInquiryEntity> {
    const row = await prisma.contactInquiry.update({
      where: { id },
      data: { status: status as PrismaContactStatus },
    });
    return mapContact(row);
  }
}
