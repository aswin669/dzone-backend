/**
 * How a storefront prices delivery:
 * - `manual`: the admin's own delivery fee (0 = free delivery)
 * - `courier`: Shiprocket's price for the parcel and pincode
 */
export const DELIVERY_PRICE_MODES = ['manual', 'courier'] as const;
export type DeliveryPriceMode = (typeof DELIVERY_PRICE_MODES)[number];

/**
 * The mode the admin chose. Settings saved before the choice existed have
 * none: a delivery fee then means manual, and 0 means the courier's price.
 */
export function deliveryPriceMode(settings: {
  standardShippingFee: number;
  shippingConfig?: unknown;
}): DeliveryPriceMode {
  const mode = (settings.shippingConfig as { priceMode?: unknown } | null | undefined)?.priceMode;
  if (mode === 'manual' || mode === 'courier') return mode;
  return settings.standardShippingFee > 0 ? 'manual' : 'courier';
}
