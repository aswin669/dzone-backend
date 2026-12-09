import type { IAnalyticsRepository } from '../../../domain/repositories/IAnalyticsRepository';
import type { IVisitorAnalyticsRepository } from '../../../domain/repositories/IVisitorAnalyticsRepository';
import type { IAnalyticsService } from '../../../domain/services/IExtrasService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type { AnalyticsOverview } from '../../../domain/types/extras';
import type { OrderStatus } from '../../../domain/types/order';
import type {
  AdminDashboardAnalytics,
  TrackVisitorInput,
  VisitorAnalyticsSummary,
} from '../../../domain/types/visitor';

function escapeCsv(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

export class AnalyticsService implements IAnalyticsService {
  constructor(
    private readonly analyticsRepo: IAnalyticsRepository,
    private readonly visitorRepo: IVisitorAnalyticsRepository,
  ) {}

  async getOverview(days = 30, store?: StoreSlug): Promise<AnalyticsOverview> {
    return this.analyticsRepo.getOverview(days, store);
  }

  async getDashboard(
    days = 30,
    store?: StoreSlug,
  ): Promise<AdminDashboardAnalytics> {
    return this.analyticsRepo.getDashboard(days, store);
  }

  async trackVisitor(input: TrackVisitorInput): Promise<{ recorded: true }> {
    await this.visitorRepo.recordEvent(input);
    return { recorded: true };
  }

  async getVisitorAnalytics(
    days = 30,
    store?: StoreSlug,
  ): Promise<VisitorAnalyticsSummary> {
    return this.visitorRepo.getVisitorSummary(days, store);
  }

  async exportOrdersCsv(
    store?: StoreSlug,
    orderStatus?: OrderStatus,
  ): Promise<string> {
    const orders = await this.analyticsRepo.findOrdersForExport(
      store,
      orderStatus,
    );

    const headers = [
      'Order Number',
      'Store',
      'Date',
      'Customer Name',
      'Customer Email',
      'Customer Phone',
      'Items Count',
      'Subtotal',
      'Discount',
      'Shipping',
      'Total',
      'Payment Method',
      'Payment Status',
      'Order Status',
    ];

    const rows = orders.map((o) =>
      [
        o.orderNumber,
        o.store,
        o.createdAt.toISOString(),
        o.customerName,
        o.customerEmail,
        o.customerPhone,
        o.items.reduce((sum, i) => sum + i.qty, 0),
        o.subtotal,
        o.discount,
        o.shippingFee,
        o.total,
        o.paymentMethod,
        o.paymentStatus,
        o.orderStatus,
      ]
        .map(escapeCsv)
        .join(','),
    );

    return [headers.join(','), ...rows].join('\n');
  }
}
