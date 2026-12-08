import type { StoreSlug } from '../types/catalog';
import type { ContactInquiryEntity, ContactStatus } from '../types/extras';

export interface CreateContactData {
  store?: StoreSlug | null;
  name: string;
  email: string;
  phone?: string | null;
  subject?: string | null;
  message: string;
}

export interface IContactRepository {
  create(data: CreateContactData): Promise<ContactInquiryEntity>;
  findMany(filter: {
    store?: StoreSlug;
    status?: ContactStatus;
  }): Promise<ContactInquiryEntity[]>;
  findById(id: string): Promise<ContactInquiryEntity | null>;
  updateStatus(
    id: string,
    status: ContactStatus,
  ): Promise<ContactInquiryEntity>;
}
