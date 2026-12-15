import type { StoreSlug } from './catalog';

export interface AuditLogAdminUserSummary {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface AdminAuditLogEntity {
  id: string;
  createdAt: Date;
  action: string;
  resource: string;
  resourceId: string | null;
  store: StoreSlug | null;
  ipAddress: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  adminUser: AuditLogAdminUserSummary | null;
}

export type LoginAttemptStatus = 'SUCCESS' | 'FAILED';

export interface AdminLoginHistoryEntity {
  id: string;
  createdAt: Date;
  email: string;
  adminUserId: string | null;
  role: string | null;
  status: LoginAttemptStatus;
  ipAddress: string | null;
  userAgent: string | null;
  failureReason: string | null;
}

export type NotificationType =
  | 'ORDER'
  | 'LOW_STOCK'
  | 'REVIEW'
  | 'CONTACT'
  | 'SYSTEM';

export interface AdminNotificationEntity {
  id: string;
  store: StoreSlug | null;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: Date;
}

export interface AdminNotificationsResult {
  items: AdminNotificationEntity[];
  unreadCount: number;
}

export interface AdminSearchResults {
  products: Array<{
    id: string;
    name: string;
    sku: string;
    store: StoreSlug | null;
    price: number;
    image: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    store: StoreSlug;
    customerName: string;
    total: number;
    orderStatus: string;
  }>;
  customers: Array<{
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
  }>;
  categories: Array<{
    id: string;
    name: string;
    slug: string;
    store: StoreSlug | null;
  }>;
}
