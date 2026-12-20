import path from 'path';

import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.test') });

// Prisma also loads the developer's .env, which may hold live courier and
// payment credentials. Blank them so tests never call the real services; a
// test that needs one sets it itself (see payments-shipping.e2e-spec.ts).
for (const key of [
  'SHIPROCKET_EMAIL',
  'SHIPROCKET_PASSWORD',
  'SHIPROCKET_PICKUP_LOCATION',
  'SHIPROCKET_PICKUP_PINCODE',
  'SHIPROCKET_WEBHOOK_TOKEN',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
]) {
  process.env[key] = '';
}
