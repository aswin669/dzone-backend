# Phase 3: Orders, refunds, payments and inventory

Part of [the unified admin plan](./2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md).
Phase 3 gives the admin one place to fulfil, invoice and refund orders from all three storefronts. It adds online payment through Razorpay and turns the inventory page into a shared-stock tool with adjustments, a ledger and reconciliation.

The frontend half is in `dream-moto-frontend`, on branch `feat/phase3-orders-inventory`.

## Order and invoice numbers

New orders are numbered per storefront from Postgres sequences: `DZ-1001`, `DM-1001`, `DD-1001`, and so on.

- Existing orders keep their random numbers (`DM-12345-AB`). The formats differ, so old and new numbers cannot collide.
- Checkout IDs are now `CHK-` followed by 16 hex characters. They were 8 before. Payments look orders up by checkout ID, so a collision would merge two customers' orders.

An order gets its invoice number the first time its invoice is downloaded: `INV-DZ-000001`, one series per storefront.

- The order row is locked before a number is drawn, so concurrent downloads cannot burn a number or leave a gap.
- Once issued, the number never changes, and the invoice can always be downloaded again.

An invoice is refused (409) in three cases:
- The order was cancelled before it was invoiced.
- It is an ONLINE order whose payment is still pending.
- The payment failed.

## Invoices

`GET /api/admin/orders/:id/invoice` returns an A4 PDF, rendered with `pdfkit` in `src/routes/admin/orders/invoice.ts`. It contains:
- Seller name, address, GSTIN and contact, taken from `StoreSettings` for the order's storefront.
- Bill-to and ship-to addresses, item lines, subtotal, coupon discount, shipping and total.
- A cancelled marker when the order is cancelled, and the total refunded when there are processed refunds.

Storefront prices include GST. The invoice states the tax already contained in the goods value: `GST = goods × rate / (100 + rate)`, at `taxPercentage` (default 18).

The built-in PDF fonts only cover Latin-1. The rupee sign prints as `Rs.`, and characters outside Latin-1 (other scripts in names or addresses) print as `?`.

## Refunds

A refund is a `Refund` row on one order. Every refund endpoint needs the new `orders.refund` permission; the legacy `orders` key includes it.

| Endpoint | Rule |
| --- | --- |
| `POST /api/admin/orders/:id/refunds` | `{ amount, reason, restockItems?: [{ orderItemId, qty }], note? }`. Only orders whose payment is `PAID` or `PARTIALLY_REFUNDED` can be refunded (409 otherwise). The sum of all refunds that are not rejected never exceeds the order total (400, with `details.refundableAmount`). A line cannot be restocked beyond the units bought. A cancelled order cannot be restocked again, because cancelling already returned its stock. |
| `POST /api/admin/orders/:id/refunds/:refundId/process` | `{ method?: GATEWAY\|MANUAL, reference?, note? }`. Defaults to `GATEWAY` when the order was paid through Razorpay and the gateway is configured; otherwise `MANUAL`, with a bank, UPI or cash reference. Restocks the listed lines (ledger reason `REFUND_RESTOCK`). Payment status becomes `PARTIALLY_REFUNDED`, or `REFUNDED` once the processed total reaches the order total. |
| `POST /api/admin/orders/:id/refunds/:refundId/reject` | Only a `PENDING` refund can be rejected. |

How a refund is processed:
1. The refund is claimed (`PENDING` → `PROCESSING`) before the gateway is called, so two clicks cannot pay out twice.
2. If the gateway call fails, the refund goes back to `PENDING`, with the error in `note`, so it can be retried.

### Behaviour changes in this phase

- **Cancelling a paid order** no longer flips payment to `REFUNDED`. Payment status is left as it is, and a `PENDING` refund is created for whatever has not already been refunded. An admin then processes it, so money is never marked returned when it was not.
- **Cancelling** restocks only the units that processed refunds have not already returned.
- **Refunded payment states are read-only on the order:**
  - `PATCH /api/admin/orders/:id/status` rejects setting `REFUNDED` or `PARTIALLY_REFUNDED` (400).
  - It also rejects moving the payment status out of either of them.
  - Only processing refunds moves the payment status between these states.
- **New payment status:** `PaymentStatus` has a new value, `PARTIALLY_REFUNDED`.

## Online payments (Razorpay)

One checkout can contain orders from several storefronts. The customer pays once for every unpaid ONLINE order in it.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/payments/config` | `{ razorpay: { enabled, keyId } }`. Returns only the public key. |
| `POST /api/payments/razorpay/order` | `{ checkoutId }`. Creates a Razorpay order for the unpaid total, or reuses an open one for the same amount, and returns what the checkout widget needs. |
| `POST /api/payments/razorpay/verify` | Takes the widget's `razorpay_order_id`, `razorpay_payment_id` and `razorpay_signature`. The signature is checked with HMAC-SHA256 and a constant-time comparison. |
| `POST /api/payments/razorpay/webhook` | Handles `payment.captured`, `order.paid` and `payment.failed`. The signature is checked against the raw body (a buffer parser applies to this route only). Unknown events return 200 and are ignored. |

How a capture is recorded:
- **Exactly once:** the payment moves `CREATED` → `PAID` with a conditional update. Verify and the webhook usually both arrive, and the second one changes nothing.
- **Order status:** each still-unpaid ONLINE order in the checkout becomes `PAID`.
- **Paid after cancellation:** if an order was cancelled while the customer was paying, it is still marked `PAID`, a `PENDING` refund for its total is created, and the admins are notified.
- **Wrong amount:** a webhook amount that does not match the payment is never treated as paid. It is recorded on the payment, and the admins are notified.

Configuration: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` (see `.env.example`). Without them every gateway endpoint returns 503, ONLINE orders stay `PENDING`, and the storefronts say payment is pending.

Storefronts:
- **Dream Moto and Decore:**
  - The payment-method cards were static, so every order was sent as ONLINE. They are now selectable, and "Cash on Delivery" sends `COD`.
  - The applied coupon is now sent with the order. Before this phase it was only shown in the cart, and the customer was charged the full price.
  - ONLINE orders open the Razorpay window, and the order confirmation page has "Pay now" while payment is pending.
- **D-Zone:** the same flow, in the checkout dialog.

## Inventory

| Endpoint | Purpose |
| --- | --- |
| `GET /api/admin/inventory?store=&level=all\|low\|out&threshold=&search=` | One shared stock figure per product, with its variants and storefront badges. A product with variants is judged by its variants. |
| `POST /api/admin/inventory/adjust` | `{ productId, variantId?, delta, note }`. Adds or removes units and writes an `ADMIN_ADJUST` ledger row with the note. Never goes below zero (400). A product with variants must be adjusted per variant. A storefront-scoped admin needs every storefront the product is on (403 otherwise), because the stock is shared. |
| `GET /api/admin/inventory/movements?store=` | The ledger now accepts a storefront filter (movements of products listed on that storefront). |
| `GET /api/admin/inventory/reconcile` | Products whose stock is not the sum of their variants. This list should always be empty. |
| `POST /api/admin/inventory/reconcile/:id` | Resets the product total to the sum of its variants, with a ledger row. |

## CSV export

`GET /api/admin/orders/export` accepts these filters:
- `store`, `orderStatus` and `paymentStatus`.
- `from` and `to` as `YYYY-MM-DD`, inclusive, in UTC. 400 if `from` is after `to`.

Changes to the file:
- New columns: Invoice Number, Checkout ID and Coupon.
- **Formula injection fixed:** text cells starting with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading apostrophe. Customer names and addresses are user input and could run as spreadsheet formulas.

## Admin UI (frontend)

**Orders:**
- "Manage" opens an order dialog. It has a summary, the invoice download, items and totals, fulfilment and payment status, refunds (issue, process or reject, with per-line restock) and one timeline of status changes, payments and refunds.
- The list gains payment-status and search filters, and a date-range CSV export.
- A 403 now shows an error instead of signing the admin out. A storefront-scoped admin gets 403 for storefronts they cannot access.

**Inventory:** three tabs:
- Stock levels, with an adjust dialog and a warning when the stock is shared.
- Ledger, filterable by reason and product.
- Reconcile, with one-click fix.

## Schema (migration `20261216150000_phase3_orders_refunds_payments`)

- **`PaymentStatus`:** new value `PARTIALLY_REFUNDED`.
- **New enums:** `RefundStatus`, `RefundMethod`, `PaymentGateway`, `PaymentAttemptStatus`.
- **`orders`:** new columns `invoiceNumber` (unique) and `invoicedAt`.
- **New table `refunds`:** amount must be greater than 0 (CHECK constraint). Cascades with its order. The admins who requested and processed it are kept, set to NULL if the admin user is deleted.
- **New table `payments`:** unique on the gateway order ID and on the gateway payment ID.
- **Sequences:** `order_number_seq_{dz,dm,dd}` start at 1001; `invoice_number_seq_{dz,dm,dd}` start at 1.

The migration is additive and needs no backfill. Tests build the database with `prisma db push`, which cannot create sequences, so `test/global-setup.ts` runs the `CREATE SEQUENCE` lines taken from the migrations.

## Tests

`test/orders-refunds-payments.e2e-spec.ts` (8 tests) covers:
- Order and invoice numbering, and the PDF.
- Refund limits, restock and payment status.
- Cancelling after a partial refund, without double restock.
- Razorpay: start, signature verify, idempotent capture, webhook, gateway refund, failure and retry.
- Payment after cancellation, and amount mismatch.
- Inventory list, adjust, ledger and reconcile.
- The scoped-admin adjust rule.
- CSV filters and formula escaping.

Results:
- Full suite: 17 suites, 72 tests, all passing.
- The migration replays cleanly on a new database, with no drift.

## Known gaps

- Unpaid ONLINE orders hold stock until an admin cancels them. There is no automatic expiry yet.
- Refunds are not issued as separate credit-note documents. The invoice shows the refunded total.
- `refund.processed` and `refund.failed` webhooks are not handled. A gateway refund is marked processed when Razorpay accepts the request.
- Issuing an invoice number happens on a GET, so any admin with `orders.read` can issue one.
- The storefront checkouts were checked with `node --check`, `tsc` and `next build`, not in a browser against a real Razorpay test account. Test that with Razorpay test keys before going live.
