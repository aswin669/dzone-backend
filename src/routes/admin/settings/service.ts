import type {
  IStoreSettingsRepository,
  UpsertStoreSettingsData,
} from '../../../domain/repositories/IStoreSettingsRepository';
import type { IStoreSettingsService } from '../../../domain/services/IStoreSettingsService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  PublicStoreSettings,
  StoreSettingsEntity,
} from '../../../domain/types/settings';

export class StoreSettingsService implements IStoreSettingsService {
  constructor(private readonly settingsRepo: IStoreSettingsRepository) {}

  async getPublicSettings(
    store: StoreSlug,
  ): Promise<PublicStoreSettings | Record<string, never>> {
    const settings = await this.settingsRepo.findPublicByStore(store);
    return settings ?? {};
  }

  async getAdminSettings(
    store: StoreSlug,
  ): Promise<StoreSettingsEntity | Record<string, never>> {
    const settings = await this.settingsRepo.findByStore(store);
    return settings ?? {};
  }

  async upsertSettings(
    store: StoreSlug,
    data: UpsertStoreSettingsData,
  ): Promise<StoreSettingsEntity> {
    return this.settingsRepo.upsert(store, data);
  }
}
