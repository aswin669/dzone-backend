import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  AdminCustomerDetail,
  AdminCustomerSummary,
  CustomerStatus,
  UpdatedAdminCustomer,
} from '../types/customer';

export interface AdminCustomerFilter {
  store?: StoreSlug;
  status?: CustomerStatus;
  search?: string;
  page: number;
  limit: number;
}

export interface UpdateAdminCustomerData {
  status?: CustomerStatus;
  tag?: string | null;
  notes?: string | null;
}

export interface IAdminCustomerRepository {
  findMany(
    filter: AdminCustomerFilter,
  ): Promise<PaginatedResult<AdminCustomerSummary>>;
  findById(id: string): Promise<AdminCustomerDetail | null>;
  update(
    id: string,
    data: UpdateAdminCustomerData,
  ): Promise<UpdatedAdminCustomer>;
}
