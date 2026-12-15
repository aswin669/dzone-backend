# Unified Multi-Brand Admin + Influencer Application System — Implementation Plan

Status: **PLAN — not yet implemented**. Date: 2026-12-15.
Scope: `dzone-backend` (API) and `dream-moto-frontend` (Next.js admin + 3 storefronts).

---

## 0. Findings from the existing code (read this first)

### 0.1 Stack is not what the brief assumes

| Brief says | Actual code | Recommendation |
|---|---|---|
| NestJS backend | **Fastify 5** + Zod + hand-rolled DI (`src/infrastructure/di.ts`), layered routes → services → repositories | **Stay on Fastify.** The layering is already clean; a NestJS rewrite would be a full rebuild, which the brief forbids. All new modules follow the existing `routes/<area>/{controller,dto,service}.ts` + `domain/` + `infrastructure/repositories/` pattern. |
| Amazon SES through "existing NestJS email service" | `SmtpEmailService` (Nodemailer) behind `IEmailService` | Point the existing SMTP service at **SES SMTP credentials** (zero code). Optionally add `SesEmailService` (`@aws-sdk/client-sesv2`) behind the same interface later. |
| Shadcn UI | Custom primitives in `src/components/admin/ui/primitives.tsx` + Tailwind | Keep the existing primitives for consistency; add shadcn components only where missing (multi-step form, command palette). |
| "Existing Influencer, AffiliateCoupon, AffiliateClick, AffiliateAttribution, AffiliateCommission modules" | **None exist in the backend.** Admin influencer pages run entirely on `src/data/affiliateMockData.ts` + `AffiliateStoreContext` | The affiliate backend must be **built** (Phase 4) before the application workflow can "integrate" with it. Frontend types in `src/types/affiliate.ts` define the shapes to match. |

### 0.2 Multi-brand foundation already in place
Migration `20261210130000_multibrand_dzone` already did a lot:
- `StoreType` enum has `d-zone`, `dream-moto`, `dream-decore`.
- `Product.stores StoreType[]` and `Category.stores StoreType[]` (GIN indexed), backfilled from legacy `store`.
- One `Product` row per product, shared `stock` → centralized inventory is already the model.
- `Order.store` records originating storefront; checkout accepts `originStore`; order prefixes `DZ-/DM-/DD-`.
- Products have `isFeatured`, `isBestseller`, `isNewArrival`, `weight`, `dimensions`, `seoTitle`, `seoDescription`, `gallery` (max 3).
- Admin: `ProductFormDialog` already has a "Storefront Visibility" section; `AdminBrandContext` (uncommitted) provides a global brand filter.

### 0.3 Defects and gaps that conflict with the business rules

| # | Problem | Where | Impact |
|---|---|---|---|
| D1 | Products with empty `stores` fall back to `['dream-moto']` | `src/utils/store.ts` `resolveStoresFromRow` | Violates "products must not automatically appear in a storefront". |
| D2 | New product form pre-checks `dream-moto` | `ProductFormDialog.tsx` `useState([defaultStore])` | Visibility is not an explicit admin choice. |
| D3 | Coupon is stored on the order but **discount is always `0`** and `usedCount` is never incremented | `routes/storefront/orders/service.ts` `placeOrder` | Coupons (and therefore affiliate coupons) do not work at checkout. |
| D4 | `ONLINE` orders are marked `PAID` with no gateway verification | same | Payment integrity and refunds. |
| D5 | The order's store silently falls back to `product.stores[0]` when the product is not on the origin store; no check that the category is active on that store | same | Products not assigned to a storefront can be bought "from" it, and orders get attributed to the wrong brand. |
| D6 | Admin `updateStatus → CANCELLED` does **not** restock; customer cancel does | `infrastructure/repositories/order.ts` `updateStatus` | Inventory drift. |
| D7 | Product stock and variant stock are both decremented, and nothing guarantees `product.stock == Σ variant.stock` | `placeOrder`, admin stock update | Two sources of truth for the same stock. |
| D8 | Analytics filters products by the legacy `store` column (`stock: {lte:5}` with `storeFilter = { store }`) | `infrastructure/repositories/analytics.ts` ~L97–126 | Brand dashboards miss multi-store products (wrong low-stock and product counts). |
| D9 | Shipping fees hard-coded (`999/99`, `2499/199`), ignoring `StoreSettings` | `placeOrder` | The settings module is ineffective. |
| D10 | Moto and Decore storefront bundles each embed their **own admin panel** (≈62 `adminApiFetch` calls each) | `public/moto/app.js`, `public/decore/app.js` | Contradicts "no separate admin dashboards". |
| D11 | Subcategories are a `String[]` on `Category`, and `Product.subcategory` is free text | schema | No subcategory images or visibility; renames break links. |
| D12 | `Coupon.store` is a single value | schema | Cannot scope a coupon to 2 of 3 stores. |
| D13 | `CartItem` has no origin store | schema | Ambiguous origin store when a shared cart checks out on a different store. |

---

## 1. Target architecture

```
                 ┌───────────── Next.js app (dream-moto-frontend) ─────────────┐
                 │  /            D-Zone storefront (+ /affiliate/*)            │
                 │  /dream-moto-store   Dream Moto storefront                  │
                 │  /dream-decore       Decore Dreams storefront               │
                 │  /admin/*            ONE admin panel, global brand filter   │
                 └──────────────────────────────┬──────────────────────────────┘
                                                │ REST (?store=…)
                 ┌──────────────────────────────▼──────────────────────────────┐
                 │ Fastify API (dzone-backend)                                 │
                 │  catalog · inventory · orders · payments · marketing ·      │
                 │  affiliate · influencer-applications · cms · settings · rbac│
                 └──────────────────────────────┬──────────────────────────────┘
                                                │ Prisma
                                     PostgreSQL (Neon) — single DB
```

Core rules, enforced **server-side** (the UI only mirrors them):
1. **One product row**: visibility is `Product.stores[]`. Removing a store means removing an array element; the row is never deleted.
2. **One stock figure**: `Product.stock` (or `ProductVariant.stock` when variants exist), changed only through `InventoryService` with conditional atomic updates plus a ledger row.
3. **Storefront visibility**: product status `Active` + `S ∈ product.stores` + `S ∈ category.stores` + category active/visible.
4. **Origin store is immutable** on `Order`; reports split by `Order.store`, and "All brands" is the sum.

> Array vs join table: keep `StoreType[]` (already migrated and indexed, and there are only 3 stores). Move to a `ProductStorefront` join table only if per-store price, sort order or publish dates become a requirement.

---

## 2. Prisma changes

All migrations are **additive with backfill**. Legacy columns are dropped only in a later, separate migration after verification. **Create a Neon branch (snapshot) before each production migration.**

### 2.1 Changes to existing models

**StoreType / ProductStatus**
- Keep the `ProductStatus` values `Active | Draft | Archived`. Show `Active` as **"Published"** in the UI and API docs. Renaming the enum value is a risky migration with no benefit.

**Product**
- `subcategoryId String?` → FK to `Category` (subcategory row). Backfill from the `subcategory` text by matching name within the category. Keep `subcategory` text until Phase 1 verification, then drop.
- `lowStockThreshold Int?` (null = global default from settings).
- `publishedAt DateTime?`.
- Migration-level SQL CHECK: `status <> 'Active' OR cardinality(stores) >= 1` (at least one storefront before publishing).
- Later migration: drop legacy `store` column (after D1 is fixed and data is verified).

**Category** (subcategories become real rows)
- `parentId String?` self-relation (`children Category[]`), max depth 2.
- Backfill: for every `subcategories[]` string → create a child Category (same `stores`, slug `${parent.slug}-${slugify(name)}`).
- Keep `image`, `bannerImage`, `isVisible`, `status`, `sortOrder`, and add `seoTitle`, `seoDescription`.
- Later: drop `subcategories String[]` and legacy `store`.

**Order**
- `couponId String?`, `influencerId String?`, `affiliateCode String?`.
- `discount` must actually be computed (D3).
- `invoiceNumber String? @unique` (assigned on confirm, per-store sequence).
- Relations: `statusHistory OrderStatusEvent[]`, `refunds Refund[]`, `payments Payment[]`, `attribution AffiliateAttribution?`.
- Order numbers: replace the random `DM-12345-AB` with a per-store sequence `DZ-1001` (Postgres sequence per store). Existing numbers are kept.

**CartItem**: `originStore StoreType?` (D13).

**Coupon**
- `stores StoreType[] @default([])` (empty = all stores). Backfill from `store`, then drop `store` later.
- `influencerId String?` → this **is** the "AffiliateCoupon". One coupon engine for normal and affiliate coupons. The API exposes `/api/admin/affiliate/coupons` as a filtered view.
- `perCustomerLimit Int?`, `startsAt DateTime?`.

**AdminUser**: `allowedStores StoreType[] @default([])` (empty = all brands) for brand-scoped admins.

**AdminRole.permissions**: formalize a permission catalog (see §5).

**StoreSettings.affiliateConfig (Json, already exists)**: holds program config: default commission %, cookie window days, return/lock window days, duplicate-check rules, terms version.

### 2.2 New models — catalog, orders, operations

```prisma
model InventoryMovement {          // ledger; every stock change writes one row
  id          String   @id @default(cuid())
  productId   String
  variantId   String?
  delta       Int                  // -2 sale, +2 cancel, +/-n adjust
  balanceAfter Int
  reason      InventoryReason      // ORDER, ORDER_CANCEL, REFUND_RESTOCK, ADMIN_ADJUST, IMPORT
  store       StoreType?           // origin storefront of the order, if any
  orderId     String?
  adminUserId String?
  note        String?
  createdAt   DateTime @default(now())
  @@index([productId, createdAt])
}

model OrderStatusEvent { id, orderId, fromStatus, toStatus, note, adminUserId?, createdAt }

model Refund {
  id, orderId, amount Decimal, reason, status RefundStatus (REQUESTED, APPROVED, PROCESSED, REJECTED),
  restock Boolean, gatewayRefundId?, adminUserId, createdAt, processedAt?
}

model Payment {
  id, orderId?, checkoutId, gateway (RAZORPAY|…), gatewayOrderId, gatewayPaymentId?,
  amount, status, raw Json, createdAt
}

model CouponRedemption { id, couponId, orderId @unique, userId?, email, discount, createdAt }

model ShippingRate {               // replaces hard-coded fees (D9)
  id, store StoreType, name, minOrder, fee, freeAbove?, etaDays, isActive, sortOrder
}

model SeoPage   { id, store, path, title, description, ogImage?, noindex Boolean, @@unique([store,path]) }
model Redirect  { id, store?, from, to, code Int @default(301) }
model HomepageSection { id, store, type (HERO|CATEGORY_GRID|PRODUCT_RAIL|BANNER|TESTIMONIALS), title?, config Json, sortOrder, isActive }
model EmailLog  { id, to, template, subject, status (QUEUED|SENT|FAILED), error?, refType?, refId?, attempts, createdAt, sentAt? }
```
`Banner` stays per-store (banners are inherently brand-specific) with an added `placement` field.

### 2.3 New models — affiliate core (Phase 4)

```prisma
enum InfluencerStatus { ACTIVE SUSPENDED INACTIVE }
enum CommissionStatus { PENDING APPROVED PAID REVERSED }
enum AttributionSource { LINK COUPON }

model Influencer {
  id              String  @id @default(cuid())
  applicationId   String? @unique          // the approved application
  name            String
  email           String  @unique          // normalized lowercase → no duplicates
  phone           String?
  avatar          String?
  city            String?
  country         String?
  niche           String?
  referralCode    String  @unique          // e.g. DZ-AARAV
  commissionRate  Decimal @db.Decimal(5,2)
  cookieDays      Int     @default(30)
  terms           Json?                     // program terms snapshot at approval
  status          InfluencerStatus @default(ACTIVE)
  approvedAt      DateTime?
  approvedById    String?
  suspendedAt     DateTime?
  suspendReason   String?
  createdAt / updatedAt
  socialProfiles  InfluencerSocialProfile[]
  coupons         Coupon[]
  clicks          AffiliateClick[]
  attributions    AffiliateAttribution[]
  commissions     AffiliateCommission[]
  payouts         AffiliatePayout[]
}

model AffiliateClick {
  id, influencerId, code, store StoreType, landingPath, visitorId, sessionId?,
  ipHash, userAgent?, referrer?, createdAt
  @@index([influencerId, createdAt])
}

model AffiliateAttribution {
  id, orderId @unique, influencerId, source AttributionSource, clickId?, couponId?, createdAt
}

model AffiliateCommission {
  id, orderId @unique, influencerId, store StoreType,
  baseAmount Decimal, rate Decimal, amount Decimal,
  status CommissionStatus @default(PENDING), lockUntil DateTime,
  payoutId?, reversedReason?, createdAt, updatedAt
}

model AffiliatePayout {
  id, influencerId, amount, periodStart, periodEnd, method, reference?,
  status (PENDING|PAID|FAILED), paidAt?, adminUserId, createdAt
}
```

### 2.4 New models — influencer applications (Phase 5)

```prisma
enum ApplicationStatus { PENDING UNDER_REVIEW APPROVED REJECTED WITHDRAWN }
enum SocialPlatform { INSTAGRAM YOUTUBE FACEBOOK TIKTOK X WEBSITE OTHER }

model InfluencerApplication {
  id                 String  @id @default(cuid())
  applicationNumber  String  @unique        // INF-2026-000123 (sequence)
  status             ApplicationStatus @default(PENDING)
  // personal
  fullName, email, emailNormalized, phone, phoneNormalized, country, city, profilePhotoUrl?
  // content & audience
  contentCategories  String[]
  audienceCountry, audienceAgeGroup, totalFollowers Int
  introduction, whyCollaborate, previousCollaborations?, portfolioUrl?, mediaKitUrl?
  // preferences & consent
  preferredCollabTypes String[], preferredContact
  termsVersion, termsAcceptedAt DateTime, privacyAcceptedAt DateTime
  // review
  infoRequestedAt?, infoRequestNote?, infoResponseTokenHash?, infoResponseTokenExpires?
  reviewedById?, reviewedAt?, rejectionReason?
  influencerId String? @unique
  // abuse signals
  ipHash?, userAgent?
  createdAt, updatedAt

  socialProfiles InfluencerSocialProfile[]
  events         InfluencerApplicationEvent[]
  notes          InfluencerApplicationNote[]
  @@index([status, createdAt])
  @@index([emailNormalized])
}

model InfluencerSocialProfile {   // shared by application and influencer
  id, applicationId?, influencerId?, platform SocialPlatform, url, handle,
  followers Int, engagementRate Decimal? @db.Decimal(5,2), primaryCategory?, verified Boolean @default(false)
}

model InfluencerApplicationEvent {  // full status history, immutable
  id, applicationId, fromStatus?, toStatus, actorType (APPLICANT|ADMIN|SYSTEM),
  adminUserId?, note?, createdAt
}

model InfluencerApplicationNote { id, applicationId, adminUserId, body, createdAt }  // internal only
```

**Duplicate protection (race-safe):** partial unique index in the migration SQL:
```sql
CREATE UNIQUE INDEX influencer_app_open_email
  ON influencer_applications ("emailNormalized")
  WHERE status IN ('PENDING','UNDER_REVIEW');
```
Plus configurable service checks from `affiliateConfig.duplicateCheck`: `{ byEmail, byPhone, bySocialUrl, reapplyAfterRejectionDays, blockIfActiveInfluencer }`.

---

## 3. Backend API plan

Every admin list endpoint accepts `?store=d-zone|dream-moto|dream-decore` (omitted = all brands) and is clamped to `AdminUser.allowedStores`.

### 3.1 Catalog
| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/products` | add filters `categoryId`, `subcategoryId`, `status`, `stock=in\|low\|out`, `flags=featured,bestseller,new` |
| POST/PATCH | `/api/admin/products[/:id]` | `stores` optional for Draft; **required ≥1 when status=Active**; each store must be in the category's stores (strict), with a clear error naming the missing store |
| PATCH | `/api/admin/products/:id/storefronts` | `{ add:[], remove:[] }`. Removing a store: deactivates that store's `LimitedDeal`s and strips the product from that store's `FlashSale.productIds`. **Never deletes the product.** |
| POST | `/api/admin/products/bulk` | bulk storefront assign/unassign, status, flags |
| GET | `/api/admin/categories?tree=1&store=` | nested categories → subcategories |
| POST | `/api/admin/categories/:id/subcategories` | |
| GET | `/api/admin/categories/:id/impact?removeStore=` | count of products that would disappear from that store; used in a confirm dialog |

### 3.2 Inventory (single service, fixes D6/D7)
`InventoryService.reserve/release/adjust(productId, variantId?, delta, reason, ctx, tx)`:
- Conditional atomic update (`stock >= qty`) as today, plus a ledger row.
- If the product has variants, `product.stock` is **derived** (`Σ variant.stock`), recomputed in the same transaction. Admins cannot edit it directly.
- Every path calls it: checkout, customer cancel, **admin cancel**, refund-with-restock, admin adjust.

| GET | `/api/admin/inventory?store=&stock=low` | list with shared stock (one figure, all stores shown as badges) |
| POST | `/api/admin/inventory/adjust` | `{productId, variantId?, delta, note}` |
| GET | `/api/admin/inventory/movements?productId=` | ledger |
| GET | `/api/admin/inventory/reconcile` | flags products where `stock ≠ Σ variants` |

### 3.3 Orders & payments
- `placeOrder` rewrite: (a) reject items whose product is not visible on `originStore` (no `stores[0]` fallback, D5); (b) apply the coupon server-side with a `CouponRedemption` row and `usedCount` increment inside the transaction (D3); (c) fees from `ShippingRate`/`StoreSettings` (D9); (d) ONLINE → `PENDING` until the gateway webhook verifies → `PAID` (D4); (e) record affiliate attribution (§3.5).
- `PATCH /api/admin/orders/:id/status` → writes `OrderStatusEvent`. CANCELLED goes through `cancelOrder` (restock + refund).
- `POST /api/admin/orders/:id/refunds`, `PATCH /api/admin/refunds/:id`.
- `GET /api/admin/orders/:id/invoice` (PDF, per-store GSTIN/address from `StoreSettings`).
- `GET /api/admin/orders/export?store=&from=&to=&format=csv`.
- `POST /api/payments/webhook/:gateway`.

### 3.4 Analytics (fix D8)
All queries filter **products** by `stores: { has }` and **orders** by `Order.store`. Endpoints: `dashboard` (sales, orders, customers, products, low stock, pending orders, revenue by storefront, bestsellers, monthly trend) and `reports/{sales,products,customers,coupons,affiliates}`, each with `store` and date range.

### 3.5 Affiliate core
Public:
- `POST /api/affiliate/click` `{code, store, landingPath, visitorId}` → only for an **ACTIVE** influencer; returns `{clickId, cookieDays}`. Unknown, inactive or suspended codes get a silent 204 with no tracking.
- Checkout accepts `affiliate: {code, clickId}`.

Attribution rule (inside the `placeOrder` transaction):
1. A coupon linked to an influencer wins (`source=COUPON`).
2. Otherwise a valid click within `cookieDays` (`source=LINK`).
3. Influencer must be ACTIVE at order time. Block self-referral (influencer email = customer email).
4. Create `AffiliateCommission` (PENDING, `baseAmount = subtotal − discount`, excluding shipping and tax; `lockUntil = now + returnWindowDays`).
5. Cancel or refund → commission `REVERSED` (or reduced pro-rata on a partial refund).
6. A daily job moves PENDING → APPROVED after `lockUntil`. Payouts consume only APPROVED commissions.

Admin (`/api/admin/affiliate/...`): `influencers` (list/get/patch, `suspend`, `reactivate`), `clicks`, `attributions`, `coupons` (Coupon where `influencerId` is set), `commissions` (approve/reverse), `payouts` (create/mark paid), `overview`.

### 3.6 Influencer applications
Public (rate-limited with `@fastify/rate-limit`, plus a captcha such as Turnstile on submit):
| Method | Path | Notes |
|---|---|---|
| GET | `/api/affiliate/program` | commission %, cookie days, terms version (from `affiliateConfig`) |
| POST | `/api/affiliate/uploads` | profile photo (jpg/png/webp ≤ 3 MB), media kit (pdf ≤ 10 MB); private Cloudinary folder; returns an opaque upload id |
| POST | `/api/affiliate/applications` | Zod-validated; duplicate rules; creates application + profiles + event `→PENDING`; queues email #1; returns `applicationNumber` |
| POST | `/api/affiliate/applications/status` | body `{applicationNumber, email}` (POST so email is not in URLs/logs); returns status, dates, applicant-safe message. Same generic 404 for wrong number or email. |
| GET/POST | `/api/affiliate/applications/respond?token=` | applicant answers an info request via a one-time hashed token from the email |

Admin (`permission: influencers.applications.*`):
| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/influencer-applications` | filters: status, platform, category, date range, search (name/email/phone/number), pagination; returns status counts for tabs |
| GET | `/api/admin/influencer-applications/:id` | full detail + profiles + events + notes |
| POST | `…/:id/start-review` | PENDING → UNDER_REVIEW (email #2) |
| POST | `…/:id/request-info` | `{message}` → UNDER_REVIEW, token issued (email #3) |
| POST | `…/:id/approve` | `{referralCode?, commissionRate, cookieDays, terms, coupon?: {code,type,value,stores,expiry}}` |
| POST | `…/:id/reject` | `{reason}` required (email #5) |
| POST | `…/:id/notes` | internal note |
| POST | `/api/admin/affiliate/influencers/:id/suspend` | `{reason}` → deactivates coupons and stops click tracking (email #6) |
| POST | `/api/admin/affiliate/influencers/:id/reactivate` | reactivates coupons |

**Approve transaction (idempotent, no duplicates):**
1. `updateMany where {id, status in [PENDING, UNDER_REVIEW]}` → APPROVED; if count = 0, return 409 (already decided).
2. Upsert `Influencer` **by normalized email**. If one exists (for example a previously suspended one), link it and reactivate it instead of creating a new one.
3. Generate `referralCode` (admin value or `DZ-<HANDLE>`), retrying on unique conflict. Referral link = `https://<dzone-domain>/?ref=<code>`.
4. Optionally create a `Coupon` with `influencerId`, `isActive: true`.
5. Copy social profiles to the influencer, then write the event, an `AdminAuditLog` entry (admin id, timestamp) and the reviewer fields.
6. **After commit**, queue email #4 via `EmailLog` (outbox). An email failure never rolls back a decision; a retry job resends FAILED entries.

### 3.7 Email templates (`src/services/email/templates/*.ts`)
1 submitted · 2 under review · 3 info requested (with respond link) · 4 approved (code, link, %, coupon) · 5 rejected (reason) · 6 suspended. Shared branded layout, plain-text fallback, every send logged in `EmailLog`.

### 3.8 Other modules (APIs)
Customers (exists; add brand filter by order origin and lifetime value), reviews (exists), banners (exists; add placement), homepage sections, shipping rates, payments (list, webhooks, gateway config in settings), SEO pages and redirects, admin users/roles (exists; add `allowedStores`), website settings (exists).

---

## 4. Admin dashboard navigation (single panel)

Header: **global brand switcher** `All Brands | D-Zone | Dream Moto | Decore Dreams` (`AdminBrandContext`, persisted in `?store=` and localStorage, limited to the admin's `allowedStores`). Every list and KPI reads `storeQuery`.

```
Dashboard
Catalog        ▸ Products · Categories · Inventory · Reviews
Sales          ▸ Orders · Refunds & Returns · Customers
Marketing      ▸ Coupons & Discounts · Flash Sales & Deals · Banners & Homepage
Influencers    ▸ Overview · Applications (pending badge) · Approved Influencers ·
                 Referral Tracking · Coupon Codes · Commissions · Payouts
Reports & Analytics
Configuration  ▸ Shipping · Payments · SEO · Website Settings ·
                 Admin Users & Permissions · Audit Log
```

Key screen changes:
- **Product form**: Storefront Visibility checkboxes start **unchecked**. Draft can be saved with none; Publish is disabled until ≥1 is checked. The category dropdown shows each category's stores and warns on mismatch. Sections: Basics, Media (4 images), Category/Subcategory, Pricing (regular + sale), Inventory (shared stock, variants), Shipping (weight, dimensions), SEO, Flags (featured, bestseller, new), Status.
- **Product list**: storefront badges column; filters for storefront, category, status and stock; bulk "Add to / Remove from storefront".
- **Orders**: Storefront column + filter, detail drawer with status timeline, refund/cancel, invoice download, CSV export.
- **Inventory**: one row per product/variant, one stock number, storefront badges, adjust dialog, movement history.
- **Applications list**: status tabs with counts; columns ID, name, email, phone, primary platform, total followers, category, date, status, actions; filters, search, pagination.
- **Application detail**: profile header with photo; social profile cards (open in new tab, `rel="noopener noreferrer"`); audience; intro, motivation and past collaborations; media kit viewer; status timeline; internal notes; sticky action bar (Start Review / Request Info / Approve / Reject) with confirmation dialogs (approve dialog = code, commission %, cookie days, terms, optional coupon; reject dialog = required reason).

---

## 5. RBAC

Permission catalog (stored in `AdminRole.permissions`; `all` = super admin):
`catalog.read|write`, `inventory.adjust`, `orders.read|update|refund|export`, `customers.read|write`, `marketing.write`, `influencers.read|write`, `influencers.applications.review|decide`, `affiliate.payouts`, `cms.write`, `settings.write`, `admins.manage`, `reports.read`.
Plus a brand scope via `AdminUser.allowedStores`, applied in a Fastify `preHandler` that clamps `?store`. The frontend sidebar hides items the role lacks.

---

## 6. Storefront changes

| Storefront | Changes |
|---|---|
| **All three** | Product detail/listing: backend returns 404 if the product or its category is not on the requested store. Checkout sends `originStore` + `affiliate {code, clickId}`. Cart items carry `originStore`. Capture `?ref=CODE` → `POST /api/affiliate/click` → `dz_ref` cookie (code + clickId, `cookieDays`). Revalidate cached pages after visibility changes. |
| **D-Zone** (`src/app/page.js`, `DzoneHome.jsx`) | Ensure every call passes `store=d-zone`. New routes: `/affiliate` (landing: hero, intro, benefits, how it works, commission, eligibility, FAQ, Apply Now), `/affiliate/apply` (multi-step form), `/affiliate/apply/success`, `/affiliate/status`, `/affiliate/respond?token=`. Nav/footer link "Become a Partner". |
| **Dream Moto** (`public/moto/app.js`) | **Remove the embedded admin panel** (login, dashboard, CRUD views) and link to `/admin`. Keep storefront code. |
| **Decore Dreams** (`public/decore/app.js`) | Same as Moto. |

**Application form (multi-step, mobile-first)**: 1 Personal → 2 Social profiles (dynamic add/remove rows: platform, URL, handle, followers, engagement %, category) → 3 Content & audience (total followers auto-summed but editable) → 4 Additional info & uploads → 5 Review & consent → Submit. Per-step Zod validation shared with the backend schema, draft kept in `sessionStorage`, URL validation per platform.

---

## 7. Synchronization and consistency risks, with mitigations

| Risk | Mitigation |
|---|---|
| Overselling across stores on concurrent orders | Conditional `UPDATE … WHERE stock >= qty` (already used) inside one transaction; all paths through `InventoryService`. |
| Stock drift (admin cancel, product vs variant) | D6/D7 fixes, ledger, reconcile endpoint, nightly reconcile report. |
| Product removed from a store while in carts/wishlists/deals of that store | Read-time visibility filter on cart/wishlist, re-validated at checkout; deals/flash-sale entries for that store deactivated by the storefront endpoint. |
| Store removed from a category | Impact preview + confirmation; products remain, but are hidden on that store until recategorized. |
| Order attributed to the wrong brand | No silent fallback (D5); `originStore` required. |
| Coupon over-use under concurrency | `updateMany where usedCount < usageLimit` + `CouponRedemption.orderId @unique`. |
| Double approval / duplicate influencer | Status-guarded `updateMany`, `Influencer.email @unique`, upsert-by-email. |
| Duplicate applications (race) | Partial unique index on open applications. |
| Referral fraud | Active-only tracking, self-referral block, hashed IP, rate limits, commission lock window. |
| Email failure after a decision | Outbox (`EmailLog`) + retry job; decision is committed first. |
| Legacy `store` columns used by old code paths | Grep-driven removal; analytics fix (D8); drop columns only after verification. |
| Uncommitted frontend work (`AdminBrandContext`, edits in 16 files) | Commit or review current WIP before Phase 2 starts. |

---

## 8. Phased implementation plan

Each phase ends with: migration on a Neon branch → e2e tests (extend `test/*.e2e-spec.ts`) → `tsc --noEmit` + lint → deploy → an implementation guide in `docs/04-implementation-guides/`.

**Phase 0 — Correctness foundation (backend; prerequisite for everything)**
D1 remove fallback · D3 server-side coupons + redemptions · D4 ONLINE stays PENDING · D5 origin-store validation · D6 admin cancel restock · D7 + `InventoryService` + `InventoryMovement` · D8 analytics filters · D9 shipping from settings · `OrderStatusEvent`. Tests: oversell race, cancel restock, coupon limits, multi-store visibility.

**Phase 1 — Multi-storefront catalog completion**
Subcategory model + backfill · publish rule (CHECK + DTO) · strict category/store subset validation · storefront assign/remove + bulk endpoints · category impact endpoint · product filters · admin product form (unchecked default, publish gating, subcategory select) · category tree UI.

**Phase 2 — Unified admin shell**
Global brand switcher wired into every page · navigation restructure · RBAC permission catalog + `allowedStores` · remove embedded admin panels from Moto and Decore bundles · `CartItem.originStore` · storefront 404 enforcement.

**Phase 3 — Orders and inventory**
Per-store order number sequence · refunds · invoices (PDF) · CSV export · order detail timeline · inventory page + adjust + ledger + reconcile · payment gateway + webhook.

**Phase 4 — Affiliate core (replaces mock data)**
Influencer, Coupon.influencerId, AffiliateClick, Attribution, Commission, Payout models + APIs · attribution in checkout · commission lock/approve job · switch the `/admin/influencers/*` pages from `affiliateMockData` to the API · `?ref` capture on all storefronts.

**Phase 5 — Influencer application system**
Application models + partial index · public upload/apply/status/respond APIs with rate limit + captcha · email outbox + 6 templates (SES SMTP) · approve/reject/request-info/suspend/reactivate/notes · public pages (landing, multi-step form, success, status, respond) · admin Applications list + detail + dialogs · sidebar pending badge.

**Phase 6 — Remaining modules**
Coupons UI (multi-store), banners + homepage sections, reviews moderation polish, shipping rates, payments settings, SEO pages + redirects, website settings consolidation.

**Phase 7 — Analytics and hardening**
Dashboard KPIs per brand and consolidated, monthly trends, bestsellers, affiliate reports, exports · drop legacy `store` / `subcategories` / `subcategory` columns · performance indexes · load test on checkout.

Phases 4–5 can start in parallel with Phase 3 once Phase 0 (coupons + origin store) is merged, because affiliate attribution depends on those checkout fixes.

---

## 9. Decisions needed before implementation

1. **Framework**: confirm staying on Fastify (recommended) rather than migrating to NestJS.
2. **SES**: SES SMTP credentials in the existing service (recommended) or the SES SDK.
3. **Affiliate scope**: the application page is on D-Zone. Should referral links and commissions count orders from **all three** storefronts (recommended: yes, `?ref` works on any store) or only from D-Zone?
4. **Commission base and lock window**: subtotal after discount, excluding shipping and tax, with a 7-day (or return-policy-length) lock. Confirm.
5. **Category/store rule**: strict (product stores ⊆ category stores, recommended) or overlap-only (current).
6. **Payment gateway** in use (Razorpay?) for webhook verification.
