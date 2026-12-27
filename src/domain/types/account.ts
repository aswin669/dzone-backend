import type { UserRole } from './catalog';

export interface CustomerProfile {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  avatar: string | null;
  role: UserRole;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddressEntity {
  id: string;
  userId: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  type: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}
