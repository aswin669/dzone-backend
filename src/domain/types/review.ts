import type { StoreSlug } from './catalog';

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ReviewProductSummary {
  id: string;
  name: string;
  slug?: string;
  store: StoreSlug | null;
  image: string;
}

export interface ReviewEntity {
  id: string;
  productId: string;
  userId: string | null;
  authorName: string;
  rating: number;
  title: string | null;
  comment: string;
  status: ReviewStatus;
  isFeatured: boolean;
  product?: ReviewProductSummary;
  createdAt: Date;
  updatedAt: Date;
}
