import type { PrismaTransactionClient } from '../../utils/transaction';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type { ReviewEntity, ReviewStatus } from '../types/review';

export interface AdminReviewFilter {
  store?: StoreSlug;
  status?: ReviewStatus;
  productId?: string;
  page: number;
  limit: number;
}

export interface CreateReviewData {
  productId: string;
  userId: string | null;
  authorName: string;
  rating: number;
  title?: string | null;
  comment: string;
}

export interface IReviewRepository {
  findApprovedByProduct(productId: string): Promise<ReviewEntity[]>;
  findFeatured(limit: number, store?: StoreSlug): Promise<ReviewEntity[]>;
  findById(id: string): Promise<ReviewEntity | null>;
  findAdminMany(filter: AdminReviewFilter): Promise<PaginatedResult<ReviewEntity>>;
  /** Whether the customer has received an order with this product. */
  hasReceived(userId: string, productId: string): Promise<boolean>;
  existsByUser(userId: string, productId: string): Promise<boolean>;
  create(data: CreateReviewData): Promise<ReviewEntity>;
  update(
    id: string,
    data: { status?: ReviewStatus; isFeatured?: boolean },
    tx?: PrismaTransactionClient,
  ): Promise<ReviewEntity>;
  delete(id: string, tx?: PrismaTransactionClient): Promise<void>;
  syncProductRating(
    productId: string,
    tx: PrismaTransactionClient,
  ): Promise<void>;
}
