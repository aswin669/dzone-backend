import type { IAdminCustomerRepository } from '../../../domain/repositories/IAdminCustomerRepository';
import type {
  AdminCustomerListInput,
  IAdminCustomerService,
  UpdateAdminCustomerInput,
} from '../../../domain/services/IAdminCustomerService';
import type { PaginatedResult } from '../../../domain/types/catalog';
import type {
  AdminCustomerDetail,
  AdminCustomerSummary,
  UpdatedAdminCustomer,
} from '../../../domain/types/customer';
import { NotFoundError } from '../../../utils/errors';

export class AdminCustomerService implements IAdminCustomerService {
  constructor(private readonly customerRepo: IAdminCustomerRepository) {}

  async list(
    input: AdminCustomerListInput,
  ): Promise<PaginatedResult<AdminCustomerSummary>> {
    return this.customerRepo.findMany({
      store: input.store,
      status: input.status,
      search: input.search,
      page: input.page ?? 1,
      limit: input.limit ?? 20,
    });
  }

  async getById(id: string): Promise<AdminCustomerDetail> {
    const customer = await this.customerRepo.findById(id);
    if (!customer) {
      throw new NotFoundError('Customer not found');
    }
    return customer;
  }

  async update(
    id: string,
    input: UpdateAdminCustomerInput,
  ): Promise<UpdatedAdminCustomer> {
    const existing = await this.customerRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Customer not found');
    }
    return this.customerRepo.update(id, input);
  }
}
