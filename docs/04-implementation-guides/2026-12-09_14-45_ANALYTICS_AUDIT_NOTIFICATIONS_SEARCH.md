# Visitor Analytics, Audit Logs, Dashboard, Notifications & Global Search

## 1. Microservice Conversion Notes

- **Visitor Analytics**: `VisitorEvent` records public storefront page views (`POST /api/analytics/track`) and aggregates session duration, bounce rate, device breakdown, traffic sources, and top pages (`GET /api/admin/analytics/visitors`).
- **Dashboard Time-Series**: `GET /api/admin/analytics/dashboard` computes period-over-period `revenueGrowthPercent`, `dailySales`, `monthlyRevenue`, `topProducts`, and `categoryBreakdown`.
- **Audit Logs & Login History**: `onResponse` hook in `src/app.ts` records every authenticated admin mutation in `AdminAuditLog`, and `AdminRbacService.login` records both `SUCCESS` and `FAILED` attempts in `AdminLoginHistory`.
- **Notifications & Global Search**: `AdminNotification` is automatically created on new orders, pending reviews, and contact inquiries. `GET /api/admin/search` searches across `Product`, `Order`, `User` (customers), and `Category`.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma`, `prisma/migrations/20261209144000_add_analytics_audit_notifications/migration.sql`
- **Domain**: `src/domain/types/{visitor,audit}.ts`, `src/domain/repositories/{IVisitorAnalyticsRepository,IAuditRepository,IAnalyticsRepository}.ts`, `src/domain/services/{IExtrasService,IAdminRbacService}.ts`
- **Infrastructure**: `src/infrastructure/repositories/{visitorAnalytics,audit,analytics}.ts`, `src/infrastructure/di.ts`
- **Routes**:
  - `src/routes/storefront/analytics/{controller,index}.ts`
  - `src/routes/admin/analytics/{dto,service,controller}.ts`
  - `src/routes/admin/operations/{dto,auditController,loginHistoryController,notificationsController,searchController}.ts`

---

## 3. Route Details

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/analytics/track` | Public | Record storefront visitor event |
| `GET` | `/api/admin/analytics/visitors` | Admin JWT | Visitor traffic, devices, sources, top pages |
| `GET` | `/api/admin/analytics/dashboard` | Admin JWT | KPIs, daily/monthly sales, top products, category breakdown |
| `GET` | `/api/admin/audit-logs` | Admin (`all`) | Paginated admin mutation audit logs |
| `GET` | `/api/admin/login-history` | Admin (`all`) | Paginated admin login attempts |
| `GET` | `/api/admin/notifications` | Admin JWT | List notifications + `unreadCount` |
| `PATCH` | `/api/admin/notifications/:id/read` | Admin JWT | Mark notification read |
| `POST` | `/api/admin/notifications/read-all` | Admin JWT | Mark all notifications read |
| `GET` | `/api/admin/search` | Admin JWT | Global search across products, orders, customers, categories |

---

## 4. Adoption & Verification Checklist

- [x] `test/analytics-audit-notifications-search.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/analytics-audit-notifications-search.e2e-spec.ts
  ```
