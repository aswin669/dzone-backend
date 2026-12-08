import type { StoreSlug } from './catalog';

export type ContactStatus = 'NEW' | 'IN_PROGRESS' | 'RESOLVED';

export interface DailyRevenuePoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface AnalyticsOverview {
  totalRevenue: number;
  avgOrderValue: number;
  ordersCount: number;
  customersCount: number;
  lowStockCount: number;
  dailyRevenue: DailyRevenuePoint[];
}

export interface ContactInquiryEntity {
  id: string;
  store: StoreSlug | null;
  name: string;
  email: string;
  phone: string | null;
  subject: string | null;
  message: string;
  status: ContactStatus;
  createdAt: Date;
  updatedAt: Date;
}
