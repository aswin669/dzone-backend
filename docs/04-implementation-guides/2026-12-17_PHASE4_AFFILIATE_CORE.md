# Phase 4: Affiliate core

Part of [the unified admin plan](./2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md).
Phase 4 replaces the mock influencer screens with a working programme:
- Influencers with referral codes and their own coupons.
- Referral-link tracking on all three storefronts.
- Attribution at checkout.
- Commissions that follow the order's life.
- Payouts.

The frontend half is in `dream-moto-frontend`, on branch `feat/phase4-affiliate-core`. Phase 5 (the public application form and review workflow) builds on this.

## Decisions taken

Plan §9 left two questions open; this phase uses the plan's recommendations.

| Question | Chosen | Change it by |
| --- | --- | --- |
| Which storefronts count | **All three.** A `?ref` link opened on any storefront counts at checkout on any storefront within the window. | Filtering in `AffiliateService.attributeOrders`. |
| Commission base | **Subtotal minus coupon discount.** Shipping is excluded. Prices include GST, so the base does too. | `baseAmount` in `attributeOrders`. |
| Lock window | **7 days after delivery** (`AFFILIATE_LOCK_DAYS`). | The environment variable. |

## Rules

**Tracking**
- `POST /api/affiliate/click` records a visit only for an **ACTIVE** influencer's code. Unknown or inactive codes return 204 and nothing is stored.
- A repeat visit by the same browser through the same code within 30 minutes reuses the existing click.
- IP addresses are stored only as salted SHA-256 hashes.
- The endpoint is rate-limited to 30 requests a minute per IP (`@fastify/rate-limit`, enabled for this route only).

**Attribution** happens inside the checkout transaction, once per storefront order:
1. A coupon linked to an ACTIVE influencer wins (`source = COUPON`).
2. Otherwise, a referral counts (`source = LINK`) only when the checkout's `affiliate.clickId` is a real click for that code, made within the influencer's `cookieDays`.
3. A code alone, a forged click or an expired click earns nothing.
4. **Self-referral earns nothing:** no commission when the customer email equals the influencer's email.
5. One order has at most one commission (`orderId` is unique).

**Coupons**
- While an influencer is not ACTIVE, checkout rejects their coupon ("Coupon is no longer active"), even if someone re-enables it from the marketing screen.

**Commission lifecycle**

| Event | Effect |
| --- | --- |
| Order placed | `PENDING`. Amount = base × rate. The rate is snapshotted. |
| Order delivered | `lockUntil = delivery + AFFILIATE_LOCK_DAYS` |
| Hourly job (`AFFILIATE_JOB_INTERVAL_MINUTES`) | `PENDING` → `APPROVED` once `lockUntil` has passed and the order is still delivered and paid. Safe to run on several servers. |
| Admin "Approve" | Skips the lock window, but the order must be paid and not cancelled. |
| Order cancelled | `REVERSED` |
| Refund processed | Amount reduced in proportion to the refunded share of the order total. A full refund means `REVERSED`. |
| Admin "Reverse" (with reason) | `REVERSED` (only from PENDING or APPROVED) |
| Payout marked paid | `PAID` |

If a commission inside a **pending** payout is reversed or reduced, the payout amount changes to match. A pending payout left with no commissions is cancelled.

**Influencer status**
- `INACTIVE` and `SUSPENDED` stop tracking and pause the influencer's active coupons (`pausedByInfluencer`). Suspension needs a reason.
- Reactivating turns back on only the coupons the status change paused.
- Existing commissions are kept.

**Payouts**
- A payout pays only APPROVED commissions of one influencer that are not already in a payout. Commission rows are locked in id order to avoid deadlocks.
- References look like `PAY-000001` and come from a sequence.
- A payout can be saved as PENDING or recorded as PAID immediately. Recording it as paid requires a UTR or transaction reference.
- A pending payout can be marked paid, or cancelled (its commissions become payable again).

## API

**Public**
- `POST /api/affiliate/click` takes `{ code, store, visitorId, landingPath?, referrer? }` and returns `{ clickId, code, cookieDays }`, or 204.
- Checkout (`POST /api/orders`) accepts `affiliate: { code, clickId }`.

**Admin** (`/api/admin/affiliate`)
- Reads need `influencers.read`; writes need `influencers.write`; payouts also need `affiliate.payouts`. The legacy `influencers` key grants all three.
- The programme spans every storefront, so **storefront-scoped admins get 403**.

| Endpoint | Purpose |
| --- | --- |
| `GET /overview?store&from&to` | Clicks, orders, revenue, conversion, commission by status, by storefront, top 5 |
| `GET/POST /influencers`, `GET/PATCH /influencers/:id` | List (stats, filterable by storefront), create, detail (6-month series, coupons), edit. Email is unique and lowercased; the code is unique and uppercased, generated as `DZ-NAME` when blank. |
| `POST /influencers/:id/status` | `{ status, reason }` |
| `GET/POST /coupons`, `PATCH /coupons/:id` | Influencer coupons; create, and turn on or off |
| `GET /clicks` | Visits, with the orders they converted into |
| `GET /commissions`, `POST /commissions/:id/approve`, `POST /commissions/:id/reverse`, `POST /commissions/approve-due` | Review, and run the job now |
| `GET/POST /payouts`, `POST /payouts/:id/mark-paid`, `POST /payouts/:id/cancel` | Payouts |

`GET /api/admin/orders/:id` now includes `affiliate` (who referred the order, and the commission status).

## Schema (migration `20261217100000_phase4_affiliate_core`)

- **New tables:**
  - `influencers`, `influencer_social_profiles` (Phase 5 will add `applicationId`).
  - `affiliate_clicks`, `affiliate_commissions`, `affiliate_payouts`.
- **`coupons`:** new columns `influencerId` and `pausedByInfluencer`.
- **Check constraints:** rate between 0 and 100, cookie window 1–365 days, amounts not negative.
- **Sequence:** `payout_number_seq`.

The plan's separate `AffiliateAttribution` table is merged into `affiliate_commissions` (source, click and coupon are columns there), because every attribution has exactly one commission.

The migration only adds tables, columns and constraints. Existing coupons keep `influencerId = NULL`.

## Frontend

- **Admin pages:** every `/admin/influencers/*` page now uses the API. The mock data (`affiliateMockData.ts`), the localStorage store and the unused `AnalyticsCharts` and `CommissionDetailsDialog` are gone. `AffiliateStoreContext` now holds only toasts, the date range and the search box.
- **Influencer pages:**
  - Overview.
  - List: search, status filter, paging, CSV export of the page.
  - Profile: stats, 6-month chart, coupons, social links, recent commissions, payouts, and edit / deactivate / suspend / reactivate.
- **Other screens:**
  - Coupons.
  - Referral tracking (converted or not).
  - Commissions: a "why still pending" hint, approve, reverse with reason, and "Approve due now".
  - Payouts: create from approved commissions, mark paid with UTR, cancel.
- **Dashboard and order dialog:** the admin dashboard cards show real totals, and the order dialog shows "Referred by".
- **Sidebar:** influencer items are hidden without `influencers.read`.
- **Storefronts:**
  - D-Zone (`src/lib/affiliateRef.ts`) and the Moto and Decore bundles read `?ref=CODE` (also after `#/…?`), record the click, and remove `ref` from the address bar.
  - They keep `{code, clickId, expiresAt}` in localStorage under `dz_ref` and send it with checkout.
  - All three storefronts share the same origin and keys. The latest link wins.

## Tests

`test/affiliate.e2e-spec.ts` (8 tests) covers:
- Influencer CRUD and uniqueness.
- Suspension pausing and resuming coupons.
- Click tracking, dedupe and IP hashing.
- Link attribution across two storefronts; self-referral, forged, missing and expired clicks.
- Coupon precedence, and a suspended influencer's coupon being rejected.
- Delivery lock and approval job; cancel reversal; partial and full refund.
- Manual approval rules.
- Payouts: approved-only, one payout per commission, UTR required, cancel and re-pay, mark paid.
- Reversal inside a pending payout.
- Permissions, and the storefront-scope 403.

Results:
- Full suite: 18 suites, 80 tests, all passing.
- The migration replays cleanly on a new database, with no drift.
- Frontend: `tsc` clean, `next build` passes, and `node --check` passes on both bundles.

## Known gaps

- **Clawback:** commissions already PAID are not clawed back when the order is later refunded. The refund is visible on the order; recover it manually.
- **COD approval:** cash-on-delivery commissions are approved only after an admin sets the payment to PAID (usually at delivery).
- **Cookies:** referrals live in the shopper's browser storage, so a different device or a cleared browser loses them. Influencer coupons are the reliable channel.
- **No self-service:** influencers have no dashboard of their own, and there is no email on approval or payout yet. That is Phase 5 (applications and email).
- **Browser testing:** the storefront `?ref` capture was checked with `node --check` and the build, not in a browser.
