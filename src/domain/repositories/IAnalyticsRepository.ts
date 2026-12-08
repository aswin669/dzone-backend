import type { StoreSlug } from '../types/catalog';
import type { AnalyticsOverview } from '../types/extras';
import type { OrderEntity, OrderStatus } from '../types/order';

export interface IAnalyticsRepository {
  getOverview(days: number, store?: StoreSlug): Promise<AnalyticsOverview>;
  findOrdersForExport(
    store?: StoreSlug,
    orderStatus?: OrderStatus,
  ): Promise<OrderEntity[]>;
}
