import type { StoreSlug } from '../types/catalog';
import type {
  TrackVisitorInput,
  VisitorAnalyticsSummary,
} from '../types/visitor';

export interface IVisitorAnalyticsRepository {
  recordEvent(input: TrackVisitorInput): Promise<void>;
  getVisitorSummary(
    days: number,
    store?: StoreSlug,
  ): Promise<VisitorAnalyticsSummary>;
}
