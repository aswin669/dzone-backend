import type { UpsertStoreSettingsData } from '../repositories/IStoreSettingsRepository';
import type { StoreSlug } from '../types/catalog';
import type {
  PublicStoreSettings,
  StoreSettingsEntity,
} from '../types/settings';

export interface IStoreSettingsService {
  getPublicSettings(store: StoreSlug): Promise<PublicStoreSettings | Record<string, never>>;
  getAdminSettings(store: StoreSlug): Promise<StoreSettingsEntity | Record<string, never>>;
  upsertSettings(
    store: StoreSlug,
    data: UpsertStoreSettingsData,
  ): Promise<StoreSettingsEntity>;
}
