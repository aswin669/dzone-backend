# Razorpay go-live gaps and Shiprocket delivery

Implements the code steps of [the Razorpay and Shiprocket plan](./2026-12-17_RAZORPAY_AND_SHIPROCKET_PLAN.md):
- **A3:** refund webhooks, missed-payment reconciliation, unpaid-order expiry.
- **B2:** product shipping weight and box size.
- **B3–B6:** Shiprocket client, shipments, checkout pincode check, admin booking, tracking.

The account steps (A1, A2, A4, B1, B8) are still yours; see [What you still need to do](#what-you-still-need-to-do).

Both repos are on branch `feat/payments-shipping`.

## Decisions taken

All seven decisions in the plan went with the recommendation.

| Question | Chosen |
| --- | --- |
| Delivery charge | Flat fee and free-shipping threshold stay. Shiprocket is only asked whether a pincode is served and whether COD is available there. |
| When a parcel is booked | An admin clicks **Create shipment** on the order, or selects orders and clicks **Ship selected** in the orders list. |
| Who picks the courier | The admin, from a list showing rate, days and rating. Shiprocket's recommended courier is preselected. Bulk booking always uses the recommendation. |
| Cash on delivery | Kept. Refused at checkout for pincodes where no courier collects cash. |
| Pickup | One warehouse (`SHIPROCKET_PICKUP_LOCATION`). |
| Brand | One Shiprocket account. The store name (`D-Zone`, `Dream Moto`, `Decore Dreams`, or the name in Settings) is sent as the seller name and in the order comment. Whether it prints on the label depends on your Shiprocket label settings. |
| Returns | Delivery only. A returning parcel (RTO) alerts admins; the admin cancels the order when it is back, which restocks and refunds as usual. |

## Payments

### Refund webhooks
- Add `refund.processed` and `refund.failed` to the Razorpay webhook events.
- The outcome is stored on the refund (`gatewayStatus`, `gatewayStatusAt`) and shown in the order detail as "Razorpay: processed" or "Razorpay: refund failed, pay manually".
- The first `refund.failed` for a refund creates an admin notification. Repeats don't.

### Reconciliation and unpaid orders
A job runs every `PAYMENT_RECONCILE_INTERVAL_MINUTES` (default 10). It does nothing until Razorpay is configured.
1. **Missed webhooks.** It asks Razorpay about unpaid gateway orders created between 2 minutes and a day ago. If one has a captured payment of the right amount, it is recorded exactly as the webhook would have done.
2. **Unpaid ONLINE orders.** Orders still unpaid `PAYMENT_WINDOW_MINUTES` (default 60) after they were placed are cancelled and their stock returned.
   - Razorpay is asked first. A late payment is captured instead of cancelling.
   - If Razorpay can't be reached, nothing is cancelled; the next run tries again.
   - The cancellation is recorded as a SYSTEM event with the reason "Payment not received within 60 minutes".
   - `PAYMENT_WINDOW_MINUTES=0` turns expiry off.

## Shipping

### Product weight and box size
- Products have **Packed weight (g)** and **Box length/width/height (cm)** under *Shipping (courier)* in the product form.
- The migration filled these from the old free-text weight ("1.2 kg", "500 g", "2 lb", "1,500 grams") and the dimensions (cm, mm, m, in).
  - Values that couldn't be read, or fall outside 1 g–100 kg or 0.1–500 cm, were left empty.
- Each store can set a **Default courier package** in Settings. Without one, 500 g in a 20 × 15 × 10 cm box is used.

**Suggested package for an order**
- **Weight:** the sum of each item's packed weight × quantity. Items with no weight use the store default, and the admin is warned which ones.
- **Box:** a single unit of one product uses that product's box; anything else uses the store's default box. The admin can change all four values before booking.

### Checkout
- `GET /api/shipping/serviceability?pincode=560001` returns `{ deliverable, codAvailable, etaDays, checked }`. It is rate-limited to 60 a minute and answers are cached for a day per server.
- All three checkouts check the pincode as it is typed:
  - They say whether it is delivered and roughly how fast.
  - They disable COD where it isn't offered.
  - They disable *Place order* if nobody delivers there.
- Placing the order checks again on the server:
  - Undeliverable pincode → 400 "Sorry, we don't deliver to pincode X yet."
  - COD unavailable → 400 "Cash on delivery isn't available for pincode X. Please pay online."
- If Shiprocket is down or not configured, orders are accepted (`checked: false`). A sale is never lost to a courier outage. Non-Indian addresses aren't checked.

### Booking a parcel (admin → order → Shipment)

| Step | What happens |
| --- | --- |
| **Create shipment** | Sends the order to Shiprocket with the package. Lists couriers that serve it; COD orders only list couriers that collect cash. Not allowed for cancelled or delivered orders, or ONLINE orders not yet paid. |
| **Book courier** | Assigns the courier and AWB, schedules pickup and fetches the label. The order moves to **Processing** with courier, AWB and a tracking link filled in. A pickup or label failure is shown as a warning; *Schedule pickup* retries. |
| **Label / Manifest / Shiprocket invoice** | Opens the PDF from Shiprocket (fetched once, then remembered). |
| **Cancel booking** | Only before pickup. Cancels at Shiprocket, clears courier and AWB from the order, and the order can be booked again (sent as `DM-1001-R1`, because Shiprocket refuses a repeated order id). |
| **Refresh tracking** | Fetches the latest status now. |

**Bulk:** in the orders list, tick orders that can ship:
- They must be Confirmed or Processing, have no AWB yet, and be COD or paid.
- Up to 50 at a time.
- **Ship selected** books each order with its suggested package and the recommended courier, then opens one combined label PDF.
- Orders that fail are listed with the reason.

Only one live shipment per order is possible (database partial unique index). Two admins clicking at once get "A shipment is already being created".

### Tracking
- **Webhook:** `POST /api/logistics/tracking-hook`.
  - Shiprocket sends the token in `x-api-key`; it must equal `SHIPROCKET_WEBHOOK_TOKEN`, or the request gets 401.
  - Anything else gets 200, even if processing fails, so Shiprocket doesn't disable the webhook. Failures are logged.
- **Poll:** every `SHIPPING_POLL_INTERVAL_MINUTES` (default 60), shipments with no update for 6 hours are re-checked (50 per run). This covers missed webhooks.

**How updates are applied**
- Every scan is stored once.
- A late, older update doesn't move a shipment backwards, and finished shipments (delivered, returned, cancelled, lost) never change.
- The order follows the parcel, only forwards:

| Courier status | Order |
| --- | --- |
| Courier assigned, pickup scheduled | Processing |
| Picked up, in transit, out for delivery, delivery failed | Shipped |
| Delivered | Delivered. COD orders become Paid. The influencer commission lock starts, as before. |
| Return started (RTO) | Unchanged; admins are notified. The order can't be cancelled while the parcel is on its way back. |
| Returned (RTO delivered) | Unchanged; admins are notified to check the goods and cancel the order, which restocks and refunds. |
| Lost or damaged | Unchanged; admins are notified to raise a claim. |
| Cancelled by Shiprocket | Unchanged; admins are notified to book again. |

**Effect on cancelling orders**
- Cancelling an order (by the customer or an admin) also cancels a booking that hasn't been picked up.
- Once the courier has the parcel, cancelling the order is refused with a message to request a return instead.

**Customer tracking pages**
- The Dream Moto and Decore tracking pages show the real courier, AWB, a "Track with the courier" link and the five stages: placed, packed, in transit, out for delivery, delivered.
- They no longer show an invented carrier.

### Admin API (all under `/api/admin/orders`, `orders.read` to view, `orders.update` to act, storefront scope applies)

| Method and path | Purpose |
| --- | --- |
| `GET /shipping/status` | `{ enabled, pickupPincode }` |
| `GET /:id/shipment` | Shipment, history, suggested package, items without weight |
| `POST /:id/shipment` `{ package? }` | Create (201); returns the view and couriers |
| `GET /:id/shipment/couriers` | Couriers for the booked parcel |
| `POST /:id/shipment/assign` `{ courierId? }` | Book courier (omit for Shiprocket's choice), pickup, label |
| `POST /:id/shipment/cancel` | Cancel before pickup |
| `POST /:id/shipment/refresh` | Fetch tracking now |
| `POST /:id/shipment/documents/:kind` | `label`, `manifest` or `invoice` → `{ url }` |
| `POST /shipments/bulk` `{ orderIds }` | Up to 50 orders; per-order results and a combined label |

## Environment variables

Set these in `.env` locally and in the hosting environment. Don't paste them into chat.

| Variable | Meaning |
| --- | --- |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | As in Phase 3. |
| `PAYMENT_WINDOW_MINUTES` | Minutes before an unpaid ONLINE order is cancelled (60; 0 = never). |
| `PAYMENT_RECONCILE_INTERVAL_MINUTES` | How often the reconcile job runs (10; 0 = off). |
| `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD` | The Shiprocket **API user**, not your login. Empty = Shiprocket off. |
| `SHIPROCKET_PICKUP_LOCATION` | Pickup address nickname exactly as in Shiprocket. |
| `SHIPROCKET_PICKUP_PINCODE` | That address's pincode (used for serviceability). |
| `SHIPROCKET_WEBHOOK_TOKEN` | A long random string; the same value goes in Shiprocket's webhook settings. |
| `SHIPPING_POLL_INTERVAL_MINUTES` | How often silent shipments are re-checked (60; 0 = off). |

With Shiprocket off, everything behaves as before: checkout isn't checked, and the admin types courier and AWB by hand.

## What you still need to do

1. **Razorpay** (plan A1, A2, A4):
   1. KYC.
   2. Test keys in `.env`.
   3. Webhook `https://<backend>/api/payments/razorpay/webhook` with events `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`.
   4. Browser tests.
   5. Live keys and a separate live webhook.
2. **Shiprocket** (plan B1, B8):
   1. KYC, pickup address, wallet, COD remittance.
   2. An API user (Settings → API → Configure); put its email and password in the `SHIPROCKET_*` variables.
   3. Webhook (Settings → API → Webhooks): URL `https://<backend>/api/logistics/tracking-hook`, token = `SHIPROCKET_WEBHOOK_TOKEN`.
   4. One real order per storefront to your own address: book it, cancel one before pickup, let one be delivered, and check the order updates.
3. **Check product weights** after deploying. Products whose weight couldn't be read show a warning when booking; fill them in the product form or set each store's default package.
4. **Keep the backend awake** (paid instance). Webhooks to a sleeping server are slow; the reconcile and poll jobs catch up, but only while the server runs.

## Tests

- `test/payments-shipping.e2e-spec.ts`, 7 cases. Razorpay and Shiprocket HTTP calls are stubbed; everything else is real. It covers:
  - Refund webhooks.
  - Reconciliation and expiry, including no cancel on a gateway error.
  - Pincode checks at checkout.
  - Booking through delivery, with webhook token, idempotency and late updates.
  - The COD amounts sent to Shiprocket.
  - Cancellation rules and re-booking.
  - RTO, polling and bulk booking.
  - Status mapping and permissions/storefront scope.
- Full suite: 94 tests pass.
- Migrations replay cleanly on an empty database with no drift.
- The weight/size backfill was run against sample values, including unreadable and out-of-range ones.

## Known limits

- The pincode cache is per server process; several instances each ask Shiprocket once a day per pincode.
- Shiprocket's webhook has no signature, only the shared token. Keep the token secret and long.
- No customer return pickups yet, and no live courier rates at checkout (decision 1).
- Shiprocket has no sandbox. Real-account tests create real bookings; cancel them before pickup.
