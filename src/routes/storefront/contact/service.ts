import type { IContactRepository } from '../../../domain/repositories/IContactRepository';
import type {
  CreateContactInput,
  IContactService,
} from '../../../domain/services/IExtrasService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  ContactInquiryEntity,
  ContactStatus,
} from '../../../domain/types/extras';
import { NotFoundError } from '../../../utils/errors';

export class ContactService implements IContactService {
  constructor(private readonly contactRepo: IContactRepository) {}

  async submit(input: CreateContactInput): Promise<ContactInquiryEntity> {
    return this.contactRepo.create(input);
  }

  async listAdmin(filter: {
    store?: StoreSlug;
    status?: ContactStatus;
  }): Promise<ContactInquiryEntity[]> {
    return this.contactRepo.findMany(filter);
  }

  async updateStatus(
    id: string,
    status: ContactStatus,
  ): Promise<ContactInquiryEntity> {
    const existing = await this.contactRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Contact inquiry not found');
    }
    return this.contactRepo.updateStatus(id, status);
  }
}
