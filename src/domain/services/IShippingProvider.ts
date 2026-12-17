/** A courier aggregator (Shiprocket). Weights in kg and sizes in cm at this boundary. */

export interface CourierOption {
  courierId: number;
  name: string;
  /** Freight in rupees for this parcel. */
  rate: number;
  codAvailable: boolean;
  etaDays: number | null;
  /** Estimated delivery date as the provider reports it. */
  etd: string | null;
  rating: number | null;
  recommended: boolean;
}

export interface ProviderOrderInput {
  orderNumber: string;
  /** Storefront name, shown as the seller on the Shiprocket order. */
  storeName?: string | null;
  orderDate: Date;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: {
    line1: string;
    line2?: string | null;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };
  items: Array<{ name: string; sku: string; units: number; sellingPrice: number }>;
  paymentMethod: 'COD' | 'ONLINE';
  subTotal: number;
  shippingCharges: number;
  totalDiscount: number;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface TrackingScan {
  rawStatus: string;
  occurredAt: Date;
  location: string | null;
  description: string | null;
}

export interface TrackingSnapshot {
  currentStatus: string | null;
  etd: Date | null;
  scans: TrackingScan[];
}

export interface IShippingProvider {
  readonly name: 'SHIPROCKET';
  isConfigured(): boolean;
  pickupPincode(): string | null;
  /** Couriers for the lane; empty when the pincode is not serviceable. */
  serviceability(input: {
    deliveryPincode: string;
    weightKg: number;
    cod: boolean;
    declaredValue?: number;
  }): Promise<CourierOption[]>;
  createOrder(input: ProviderOrderInput): Promise<{ providerOrderId: string; providerShipmentId: string }>;
  assignAwb(
    providerShipmentId: string,
    courierId: number | null,
  ): Promise<{ awb: string; courierId: number | null; courierName: string | null; freightCharge: number | null }>;
  schedulePickup(providerShipmentId: string): Promise<{ scheduledAt: Date | null }>;
  label(providerShipmentIds: string[]): Promise<string>;
  manifest(providerShipmentIds: string[]): Promise<string>;
  invoice(providerOrderIds: string[]): Promise<string>;
  cancel(providerOrderIds: string[]): Promise<void>;
  track(awb: string): Promise<TrackingSnapshot>;
}
