import type { StoreSlug } from '../types/catalog';
import type {
  PublicStoreSettings,
  StoreSettingsEntity,
} from '../types/settings';

export interface UpsertStoreSettingsData {
  storeName?: string;
  tagline?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  currency?: string;
  currencySymbol?: string;
  freeShippingThreshold?: number;
  standardShippingFee?: number;
  expressShippingFee?: number;
  taxPercentage?: number;
  gstin?: string | null;
  address?: string | null;
  gateways?: Record<string, unknown> | null;
  notifications?: Record<string, unknown> | null;
  socialLinks?: Record<string, unknown> | null;
  affiliateConfig?: Record<string, unknown> | null;
  shippingConfig?: Record<string, unknown> | null;
}

export interface IStoreSettingsRepository {
  findPublicByStore(store: StoreSlug): Promise<PublicStoreSettings | null>;
  findByStore(store: StoreSlug): Promise<StoreSettingsEntity | null>;
  upsert(
    store: StoreSlug,
    data: UpsertStoreSettingsData,
  ): Promise<StoreSettingsEntity>;
}
