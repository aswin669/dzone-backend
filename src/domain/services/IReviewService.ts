import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type { ReviewEntity, ReviewStatus } from '../types/review';

export interface CreateReviewInput {
  productId: string;
  userId: string | null;
  userName?: string | null;
  authorName?: string;
  rating: number;
  title?: string | null;
  comment: string;
}

export interface AdminReviewListInput {
  store?: StoreSlug;
  status?: ReviewStatus;
  productId?: string;
  page?: number;
  limit?: number;
}

export interface ModerateReviewInput {
  status?: ReviewStatus;
  isFeatured?: boolean;
}

export interface IReviewService {
  getProductReviews(productId: string): Promise<ReviewEntity[]>;
  getFeaturedReviews(limit?: number, store?: StoreSlug): Promise<ReviewEntity[]>;
  createReview(input: CreateReviewInput): Promise<ReviewEntity>;
  listAdminReviews(
    input: AdminReviewListInput,
  ): Promise<PaginatedResult<ReviewEntity>>;
  moderateReview(id: string, input: ModerateReviewInput): Promise<ReviewEntity>;
  deleteReview(id: string): Promise<void>;
}
