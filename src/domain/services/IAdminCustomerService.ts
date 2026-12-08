import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminCustomerDetail,
  AdminCustomerSummary,
  CustomerStatus,
  UpdatedAdminCustomer,
} from '../types/customer';

export interface AdminCustomerListInput {
  store?: StoreSlug;
  status?: CustomerStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface UpdateAdminCustomerInput {
  status?: CustomerStatus;
  tag?: string | null;
  notes?: string | null;
}

export interface IAdminCustomerService {
  list(
    input: AdminCustomerListInput,
  ): Promise<PaginatedResult<AdminCustomerSummary>>;
  getById(id: string): Promise<AdminCustomerDetail>;
  update(
    id: string,
    input: UpdateAdminCustomerInput,
  ): Promise<UpdatedAdminCustomer>;
}
