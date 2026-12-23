import type { StoreSlug } from './catalog';

export interface StoreSettingsEntity {
  id: string;
  store: StoreSlug;
  storeName: string;
  tagline: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  currency: string;
  currencySymbol: string;
  freeShippingThreshold: number;
  standardShippingFee: number;
  expressShippingFee: number;
  taxPercentage: number;
  gstin: string | null;
  address: string | null;
  gateways: Record<string, unknown> | null;
  notifications: Record<string, unknown> | null;
  socialLinks: Record<string, unknown> | null;
  affiliateConfig: Record<string, unknown> | null;
  /** { priceMode: 'manual' | 'courier', defaultPackage: { weightGrams, lengthCm, widthCm, heightCm } } */
  shippingConfig: Record<string, unknown> | null;
  updatedAt: Date;
}

export interface PublicStoreSettings {
  store: StoreSlug;
  storeName: string;
  tagline: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  currency: string;
  currencySymbol: string;
  freeShippingThreshold: number;
  standardShippingFee: number;
  expressShippingFee: number;
  taxPercentage: number;
  address: string | null;
  socialLinks: Record<string, unknown> | null;
}
