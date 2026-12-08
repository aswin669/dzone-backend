import type { StoreSlug } from '../types/catalog';
import type {
  AnalyticsOverview,
  ContactInquiryEntity,
  ContactStatus,
} from '../types/extras';
import type { OrderStatus } from '../types/order';

export interface IAnalyticsService {
  getOverview(days?: number, store?: StoreSlug): Promise<AnalyticsOverview>;
  exportOrdersCsv(store?: StoreSlug, orderStatus?: OrderStatus): Promise<string>;
}

export interface CreateContactInput {
  store?: StoreSlug | null;
  name: string;
  email: string;
  phone?: string | null;
  subject?: string | null;
  message: string;
}

export interface IContactService {
  submit(input: CreateContactInput): Promise<ContactInquiryEntity>;
  listAdmin(filter: {
    store?: StoreSlug;
    status?: ContactStatus;
  }): Promise<ContactInquiryEntity[]>;
  updateStatus(
    id: string,
    status: ContactStatus,
  ): Promise<ContactInquiryEntity>;
}
