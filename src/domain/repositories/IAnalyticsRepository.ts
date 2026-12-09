import type { StoreSlug } from '../types/catalog';
import type { AnalyticsOverview } from '../types/extras';
import type { OrderEntity, OrderStatus } from '../types/order';
import type { AdminDashboardAnalytics } from '../types/visitor';

export interface IAnalyticsRepository {
  getOverview(days: number, store?: StoreSlug): Promise<AnalyticsOverview>;
  getDashboard(
    days: number,
    store?: StoreSlug,
  ): Promise<AdminDashboardAnalytics>;
  findOrdersForExport(
    store?: StoreSlug,
    orderStatus?: OrderStatus,
  ): Promise<OrderEntity[]>;
}
