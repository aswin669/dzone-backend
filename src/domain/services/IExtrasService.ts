import type { OrderExportFilter } from '../repositories/IAnalyticsRepository';
import type { StoreSlug } from '../types/catalog';
import type {
  AnalyticsOverview,
  ContactInquiryEntity,
  ContactStatus,
} from '../types/extras';
import type {
  AdminDashboardAnalytics,
  TrackVisitorInput,
  VisitorAnalyticsSummary,
} from '../types/visitor';

export interface IAnalyticsService {
  getOverview(days?: number, store?: StoreSlug): Promise<AnalyticsOverview>;
  getDashboard(
    days?: number,
    store?: StoreSlug,
  ): Promise<AdminDashboardAnalytics>;
  trackVisitor(input: TrackVisitorInput): Promise<{ recorded: true }>;
  getVisitorAnalytics(
    days?: number,
    store?: StoreSlug,
  ): Promise<VisitorAnalyticsSummary>;
  exportOrdersCsv(filter: OrderExportFilter): Promise<string>;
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
