import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminAuditLogEntity,
  AdminLoginHistoryEntity,
  AdminNotificationEntity,
  AdminNotificationsResult,
  AdminSearchResults,
  LoginAttemptStatus,
  NotificationType,
} from '../types/audit';

export interface RecordAuditLogData {
  adminUserId?: string | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  store?: StoreSlug | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | null;
}

export interface AuditLogFilter {
  store?: StoreSlug;
  action?: string;
  adminUserId?: string;
  page: number;
  limit: number;
}

export interface RecordLoginAttemptData {
  email: string;
  adminUserId?: string | null;
  role?: string | null;
  status: LoginAttemptStatus;
  ipAddress?: string | null;
  userAgent?: string | null;
  failureReason?: string | null;
}

export interface LoginHistoryFilter {
  adminUserId?: string;
  status?: LoginAttemptStatus;
  page: number;
  limit: number;
}

export interface CreateNotificationData {
  store?: StoreSlug | null;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
}

export interface IAuditAndOperationsRepository {
  recordAuditLog(data: RecordAuditLogData): Promise<void>;
  findAuditLogs(
    filter: AuditLogFilter,
  ): Promise<PaginatedResult<AdminAuditLogEntity>>;
  recordLoginAttempt(data: RecordLoginAttemptData): Promise<void>;
  findLoginHistory(
    filter: LoginHistoryFilter,
  ): Promise<PaginatedResult<AdminLoginHistoryEntity>>;

  createNotification(
    data: CreateNotificationData,
  ): Promise<AdminNotificationEntity>;
  findNotifications(filter: {
    store?: StoreSlug;
    unreadOnly?: boolean;
    limit: number;
  }): Promise<AdminNotificationsResult>;
  markNotificationRead(id: string): Promise<AdminNotificationEntity | null>;
  markAllNotificationsRead(store?: StoreSlug): Promise<number>;

  globalSearch(
    query: string,
    store?: StoreSlug,
    limit?: number,
  ): Promise<AdminSearchResults>;
}
