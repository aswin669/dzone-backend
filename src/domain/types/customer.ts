import type { AddressEntity } from './account';
import type { OrderEntity } from './order';

export type CustomerStatus = 'ACTIVE' | 'BLOCKED';

export interface AdminCustomerSummary {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  avatar: string | null;
  status: CustomerStatus;
  tag: string | null;
  city: string | null;
  state: string | null;
  ordersCount: number;
  totalSpent: number;
  isRepeat: boolean;
  lastOrderDate: Date | null;
  createdAt: Date;
}

export interface AdminCustomerDetail extends AdminCustomerSummary {
  notes: string | null;
  addresses: AddressEntity[];
  orders: OrderEntity[];
}

export interface UpdatedAdminCustomer {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  status: CustomerStatus;
  tag: string | null;
  notes: string | null;
  updatedAt: Date;
}
