# Plan: Razorpay go-live and Shiprocket delivery

Status: **code steps done** (A3, B2–B6, all recommended decisions); see [the implementation guide](./2026-12-17_PAYMENTS_GO_LIVE_AND_SHIPROCKET.md). Account steps (A1, A2, A4, B1, B8) are still open. Covers all three storefronts (D-Zone, Dream Moto, Decore Dreams), which share one backend, one stock pool and one admin.

## Where we are

**Razorpay: built, but switched off**
- Phase 3 built online payment:
  - Order creation and the checkout widget.
  - Signature check, and a webhook for `payment.captured`, `order.paid` and `payment.failed`.
  - Idempotent capture and gateway refunds.
- It is off because `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` are not set. Every gateway endpoint returns 503 and ONLINE orders stay pending.
- It has never been tried in a browser against a real Razorpay account.
- Gaps left in Phase 3:
  - Refund webhooks aren't handled.
  - Unpaid ONLINE orders hold stock forever.
  - Nothing catches a missed webhook.

**Shipping: none**
- Delivery charge is a flat fee per store with a free-shipping threshold: D-Zone and Dream Moto ₹99, free from ₹999; Decore ₹199, free from ₹2,499.
- Admins type the courier and AWB into the order by hand, and move the order through Shipped → Delivered themselves.
- Marking an order Delivered starts the influencer commission lock (Phase 4).
- Products have a free-text `weight` (for example "1.2 kg") and optional `dimensions` (length, width, height, unit). Shiprocket needs numbers in kg and cm.

## Decisions needed before Part B

| # | Question | Recommended |
| --- | --- | --- |
| 1 | What does the customer pay for delivery? | **Keep the flat fee and free-shipping threshold.** Use Shiprocket only to check that a pincode is deliverable and whether COD is available. Live courier rates at checkout can come later. |
| 2 | When is a shipment created in Shiprocket? | **An admin clicks "Create shipment"** on a confirmed order (and in bulk from the orders list). Automatic creation on payment can be switched on later. |
| 3 | Who picks the courier? | **The admin, from a list showing rate and estimated days**, with Shiprocket's recommended courier preselected. |
| 4 | Cash on delivery | **Keep it**, blocked for pincodes where Shiprocket says COD isn't available. Optional: a COD fee or an order-value cap. |
| 5 | Pickup locations | **One warehouse** (stock is shared) unless the brands ship from different places. |
| 6 | Brand on the label | One Shiprocket account, with the store name in the order (`D-Zone`, `Dream Moto`, `Decore Dreams`). Check with Shiprocket whether labels can show a different brand per order or per pickup location. |
| 7 | Returns | Phase 1: delivery only, and RTO (returned to origin) restocks after an admin confirms. Customer return pickups through Shiprocket come later. |

---

## Part A: Razorpay go-live

Mostly account work and configuration, plus three small code changes.

### A1. Account and KYC (you)
1. Create or sign in to the Razorpay account for the business (one account for all three storefronts).
2. Finish activation:
   - Business PAN, GST and bank account.
   - The website URL. All three storefronts are on one domain, so list it once.
3. Razorpay checks the website before activating. Make sure these pages are publicly reachable:
   - Terms.
   - Privacy.
   - Refund/cancellation.
   - Shipping.
   - Contact, with address, email and phone.

   The Dream Moto store has privacy, shipping and returns pages, but they are hash routes (`/#/privacy`). If Razorpay's reviewer can't open them, add plain URLs.
4. In **Settings → Payment capture**, make sure payments are **captured automatically**. The backend expects captured payments; authorised payments that are never captured are refunded by Razorpay after a few days.

### A2. Test mode end to end
1. Dashboard in **Test mode** → Account & Settings → API keys → generate a key pair.
2. Put the test values for the three `RAZORPAY_*` variables in the backend's local `.env` and in the hosting environment (Render).
3. Dashboard → **Webhooks** → add:
   - URL: `https://<backend-domain>/api/payments/razorpay/webhook`
   - Secret: a long random string, which also goes into `RAZORPAY_WEBHOOK_SECRET`.
   - Events: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`.
4. Check the hosting plan: a server that sleeps (Render free tier) answers the first webhook slowly. Razorpay retries, but a paid instance is safer for payments.
5. Test in a browser, once per storefront:

   | Case | Expected |
   | --- | --- |
   | Successful card or UPI payment | Order becomes **Paid**; the admin sees it. |
   | Failed payment | Order stays pending; "Pay now" retry works. |
   | Close the payment window | Order stays pending; "Pay now" works later. |
   | Full and partial refund from the admin | Razorpay shows the refund; order is Refunded / Partially refunded. |
   | Coupon and referral orders | Amount charged equals the order total. |
   | COD order | No Razorpay window. |

### A3. Code changes
1. **Refund webhooks:** handle `refund.processed` and `refund.failed`, so a refund that later fails at the bank is flagged to admins instead of showing as done.
2. **Unpaid-order expiry:** a job that cancels ONLINE orders still unpaid after N minutes (suggest 60) and releases their stock. Before cancelling, it asks Razorpay whether the order was in fact paid.
3. **Reconciliation:** the same job marks paid any order where Razorpay says it is paid but no webhook arrived.
4. Tests for all three, and an update to the Phase 3 guide.

### A4. Go live
1. Switch the dashboard to **Live mode**, generate live keys, and create a **separate live webhook** with its own secret.
2. Replace the three variables in production only. Keep test keys locally.
3. Make a real ₹1–₹10 order, check it reaches the bank settlement report, then refund it from the admin.

---

## Part B: Shiprocket delivery

### B1. Account setup (you)
1. Create the Shiprocket account and complete KYC.
2. Add and verify the **pickup address** (warehouse). Note its exact *pickup location name*; the API uses it.
3. Recharge the **wallet**. Shipping charges are taken from it when an AWB is assigned.
4. Set up **COD remittance**: bank account and remittance cycle.
5. **Settings → API → Configure:** create an **API user**. It must use a different email from the main login. Its email and password go into the backend's environment.
6. **Settings → API → Webhooks:** later (step B6), set the tracking webhook URL and a secret token. Shiprocket sends the token in the `x-api-key` header. Shiprocket is known to reject webhook URLs that contain certain words (for example "shiprocket"), so use a neutral path such as `/api/logistics/tracking-hook`.
7. Shiprocket has no separate sandbox. Testing uses the real account: create orders and cancel them **before pickup**. Ask Shiprocket support how charges for cancelled AWBs are returned to the wallet.

### B2. Product weight and package size
1. Migration: add numeric fields to products:
   - `shippingWeightGrams Int?`
   - `packageLengthCm`, `packageWidthCm`, `packageHeightCm` (decimals).

   Fill them from the existing `weight` and `dimensions` text where it can be parsed. List the products that couldn't be parsed for an admin to fill in.
2. Add a default package per storefront in Store settings (weight and box size), used when a product has none.
3. Add the fields to the admin product form.
4. Shipment weight is the sum over items, or the default box. The admin can override it when creating the shipment.

### B3. Backend Shiprocket client
1. `ShiprocketClient` over the REST API (`https://apiv2.shiprocket.in/v1/external`). It handles:
   - **Login:** `/auth/login` with the API user. The token lasts about 10 days; cache it and log in again on a 401.
   - **Serviceability:** `/courier/serviceability`.
   - **Order and shipment:** create order (`/orders/create/adhoc`), assign AWB (`/courier/assign/awb`), generate pickup, label and manifest.
   - **Tracking and cancel:** track by AWB, cancel order.
2. Environment variables:
   - `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`.
   - `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_PICKUP_PINCODE`.
   - `SHIPROCKET_WEBHOOK_TOKEN`.
3. Like Razorpay, it is **off when the variables are unset**. The admin then keeps today's manual courier/AWB entry.
4. Timeouts, retries on 5xx, and logging that never records the password or token.

### B4. Shipment records
1. New `Shipment` model, one per order (more if an order is split later). It holds:
   - The order and provider.
   - Shiprocket's order ID, shipment ID and AWB.
   - Courier name and ID.
   - Status, and the rate charged.
   - Weight and dimensions.
   - Label, manifest and invoice URLs.
   - Pickup date, and the delivered or RTO date.
2. `ShipmentEvent` rows for each tracking update: status, location, time, and the raw Shiprocket status.
3. Keep `Order.courier` and `Order.awb` in sync, so existing screens and the storefront tracking page keep working.
4. Permission: creating and cancelling shipments uses the existing `orders.update`. Storefront-scoped admins can ship only their storefront's orders.

### B5. Checkout and admin flow
1. **Storefront pincode check:** `GET /api/shipping/serviceability?pincode=&cod=` returns whether the pincode is deliverable, whether COD is allowed, and an estimated delivery date.
   - Cached per pincode for a day.
   - Called from the checkout in all three storefronts (the D-Zone page and the Moto and Decore bundles).
   - Blocks undeliverable pincodes, and hides COD where it isn't available.
   - The server checks again when the order is placed.
2. **Admin "Create shipment"** on a confirmed order (paid ONLINE, or COD):
   1. Pushes the order to Shiprocket, with items, address, payment type and COD amount.
   2. Shows couriers with rate and estimated days (from serviceability), with the recommended one preselected.
   3. Assigns the AWB, then schedules a pickup.
   4. Offers the label, invoice and manifest for download.
   5. The order moves to **Processing**, with the courier and AWB filled in.
3. **Bulk:** select several orders → create shipments → one combined label/manifest download.
4. **Cancel:** cancelling an order whose shipment has not been picked up also cancels it in Shiprocket. After pickup, the admin is told to raise an RTO instead.
5. Errors from Shiprocket (low wallet balance, bad pincode, missing weight) are shown on the order in plain words and don't change it.

### B6. Tracking
1. **Webhook** `POST /api/logistics/tracking-hook`:
   - Checks the `x-api-key` header against `SHIPROCKET_WEBHOOK_TOKEN` with a constant-time compare.
   - Is idempotent per AWB, status and time.
   - Always answers quickly with 200.
2. **Status mapping:**

   | Shiprocket status | Order status |
   | --- | --- |
   | Pickup scheduled / manifested | Processing |
   | Picked up / in transit / out for delivery | **Shipped** |
   | Delivered | **Delivered**. Uses the same code path as the admin's manual change, so commission locks, COD → Paid, history and notifications all happen. |
   | Cancelled | Shipment cancelled |
   | RTO initiated / RTO delivered | RTO: admin notified; the order is cancelled or restocked only when an admin confirms. |

3. **Fallback poll:** every few hours, track AWBs that have had no update for over a day, so a missed webhook can't leave an order stuck.
4. **Customer tracking:** fill the existing `trackingStages`/`currentStage` from events, and show the courier, AWB and tracking link on the order page and in "My orders".
5. Optional: emails for "shipped" and "out for delivery" through the Phase 5 email outbox.

### B7. COD and money (later, optional)
- Mark COD orders Paid on delivery (B6).
- Import Shiprocket's COD remittance report later to check what was actually received.
- Shipping cost per order (from B4) gives a real margin per order in analytics.

### B8. Testing and go-live
1. Automated tests with a fake Shiprocket client:
   - Creating, assigning and cancelling shipments.
   - Webhook signature check and status mapping.
   - Delivered → commission lock and COD → Paid.
   - RTO.
   - Admin permissions.
2. Real-account test:
   1. One order per storefront, to your own address.
   2. Create the shipment and check the label.
   3. Cancel one shipment before pickup.
   4. Let one be delivered.
   5. Check the webhook updates the order.
3. Set the production variables and the webhook URL, and ship the first real orders while watching the admin.

---

## Order of work

| Step | What | Who | Size |
| --- | --- | --- | --- |
| 1 | Razorpay KYC and policy pages (A1) | You | Days, waiting on Razorpay |
| 2 | Shiprocket account, KYC, pickup address, wallet, API user (B1) | You | Days |
| 3 | Razorpay test keys and webhook, browser tests (A2) | You + me | 1 session |
| 4 | Razorpay code gaps: refund webhooks, unpaid expiry, reconciliation (A3) | Me | 1 phase |
| 5 | Product weight/size migration and admin form (B2) | Me | Small |
| 6 | Shiprocket client, shipment model, pincode check, admin create/cancel/labels (B3–B5) | Me | 1 phase |
| 7 | Tracking webhook, poll job, customer tracking (B6) | Me | 1 phase |
| 8 | Real-account tests and go-live, Razorpay live keys (A4, B8) | You + me | 1 session |

Steps 1 and 2 can start today and run in parallel with code work. Steps 4–5 don't need either account. Step 6 needs the Shiprocket API user only for the final real-account test.

## What I need from you

- Answers to the 7 decisions above (or "go with the recommendations").
- Where the backend is hosted in production, and whether it can stay awake (for webhooks).
- When ready: the Razorpay **test** keys and webhook secret, and the Shiprocket API user and pickup location name. Put these in the `.env` files yourself; don't paste them into chat.
