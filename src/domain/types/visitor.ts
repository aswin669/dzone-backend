import type { StoreSlug } from './catalog';

export interface TrackVisitorInput {
  store: StoreSlug;
  sessionId: string;
  visitorId: string;
  path: string;
  title?: string | null;
  referrer?: string | null;
  utmSource?: string | null;
  deviceType?: string | null;
  durationSeconds?: number;
}

export interface DeviceBreakdownItem {
  type: string;
  count: number;
  percent: number;
}

export interface TrafficSourceItem {
  source: string;
  count: number;
  percent: number;
}

export interface TopPageItem {
  path: string;
  title: string | null;
  views: number;
}

export interface VisitorAnalyticsSummary {
  totalVisitors: number;
  uniqueVisitors: number;
  pageViews: number;
  sessions: number;
  avgSessionDuration: string;
  bounceRate: string;
  devices: DeviceBreakdownItem[];
  trafficSources: TrafficSourceItem[];
  topPages: TopPageItem[];
}

export interface DashboardKpis {
  totalRevenue: number;
  revenueGrowthPercent: number;
  totalOrders: number;
  pendingOrders: number;
  deliveredOrders: number;
  averageOrderValue: number;
  totalCustomers: number;
  lowStockCount: number;
}

export interface DashboardDailySale {
  label: string;
  date: string;
  revenue: number;
  orders: number;
}

export interface DashboardMonthlyRevenue {
  label: string;
  month: string;
  revenue: number;
  orders: number;
}

export interface DashboardTopProduct {
  productId: string;
  name: string;
  image: string;
  unitsSold: number;
  revenue: number;
  stock: number;
}

export interface DashboardCategoryBreakdown {
  categoryId: string;
  name: string;
  revenue: number;
  percent: number;
}

export interface DashboardStorefrontRevenue {
  store: StoreSlug;
  revenue: number;
  orders: number;
  percent: number;
}

export interface AdminDashboardAnalytics {
  kpis: DashboardKpis;
  dailySales: DashboardDailySale[];
  monthlyRevenue: DashboardMonthlyRevenue[];
  topProducts: DashboardTopProduct[];
  categoryBreakdown: DashboardCategoryBreakdown[];
  revenueByStorefront: DashboardStorefrontRevenue[];
}
