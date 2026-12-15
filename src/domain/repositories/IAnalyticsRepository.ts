import type { StoreSlug } from '../types/catalog';
import type { AnalyticsOverview } from '../types/extras';
import type { OrderEntity, OrderStatus, PaymentStatus } from '../types/order';
import type { AdminDashboardAnalytics } from '../types/visitor';

export interface IAnalyticsRepository {
  getOverview(days: number, store?: StoreSlug): Promise<AnalyticsOverview>;
  getDashboard(
    days: number,
    store?: StoreSlug,
  ): Promise<AdminDashboardAnalytics>;
  findOrdersForExport(filter: OrderExportFilter): Promise<OrderEntity[]>;
}

export interface OrderExportFilter {
  store?: StoreSlug;
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  /** Inclusive calendar dates, YYYY-MM-DD (UTC). */
  from?: string;
  to?: string;
}
