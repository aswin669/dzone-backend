import { Prisma } from '@prisma/client';

import type { IVisitorAnalyticsRepository } from '../../domain/repositories/IVisitorAnalyticsRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type {
  TrackVisitorInput,
  VisitorAnalyticsSummary,
} from '../../domain/types/visitor';
import { toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

function classifySource(
  utmSource: string | null,
  referrer: string | null,
): string {
  const src = (utmSource ?? '').toLowerCase();
  const ref = (referrer ?? '').toLowerCase();

  if (
    src.includes('instagram') ||
    src.includes('facebook') ||
    src.includes('social') ||
    ref.includes('instagram.com') ||
    ref.includes('facebook.com') ||
    ref.includes('t.co')
  ) {
    return 'Instagram / Social';
  }
  if (
    src.includes('google') ||
    src.includes('bing') ||
    ref.includes('google.') ||
    ref.includes('bing.com')
  ) {
    return 'Organic Search';
  }
  if (!ref && !src) {
    return 'Direct';
  }
  return 'Referral';
}

export class VisitorAnalyticsRepository implements IVisitorAnalyticsRepository {
  async recordEvent(input: TrackVisitorInput): Promise<void> {
    await prisma.visitorEvent.create({
      data: {
        store: toPrismaStore(input.store),
        sessionId: input.sessionId,
        visitorId: input.visitorId,
        path: input.path,
        title: input.title ?? null,
        referrer: input.referrer ?? null,
        utmSource: input.utmSource ?? null,
        deviceType: input.deviceType ?? 'Desktop',
        durationSeconds: input.durationSeconds ?? 0,
      },
    });
  }

  async getVisitorSummary(
    days: number,
    store?: StoreSlug,
  ): Promise<VisitorAnalyticsSummary> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const where: Prisma.VisitorEventWhereInput = {
      createdAt: { gte: since },
      ...(store ? { store: toPrismaStore(store) } : {}),
    };

    const events = await prisma.visitorEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const pageViews = events.length;
    const uniqueVisitors = new Set(events.map((e) => e.visitorId)).size;

    const sessionMap = new Map<
      string,
      { views: number; duration: number; device: string; source: string }
    >();
    const pageMap = new Map<
      string,
      { path: string; title: string | null; views: number }
    >();

    for (const e of events) {
      const sess = sessionMap.get(e.sessionId) ?? {
        views: 0,
        duration: 0,
        device: e.deviceType || 'Desktop',
        source: classifySource(e.utmSource, e.referrer),
      };
      sess.views += 1;
      sess.duration += e.durationSeconds;
      sessionMap.set(e.sessionId, sess);

      const pg = pageMap.get(e.path) ?? {
        path: e.path,
        title: e.title,
        views: 0,
      };
      pg.views += 1;
      if (!pg.title && e.title) pg.title = e.title;
      pageMap.set(e.path, pg);
    }

    const sessions = sessionMap.size;
    let totalDuration = 0;
    let bounced = 0;
    const deviceCounts = new Map<string, number>();
    const sourceCounts = new Map<string, number>();

    for (const sess of sessionMap.values()) {
      totalDuration += sess.duration;
      if (sess.views <= 1) bounced += 1;
      deviceCounts.set(sess.device, (deviceCounts.get(sess.device) ?? 0) + 1);
      sourceCounts.set(sess.source, (sourceCounts.get(sess.source) ?? 0) + 1);
    }

    const avgSeconds = sessions > 0 ? totalDuration / sessions : 0;
    const bouncePct = sessions > 0 ? ((bounced / sessions) * 100).toFixed(1) : '0.0';

    const devices = Array.from(deviceCounts.entries())
      .map(([type, count]) => ({
        type,
        count,
        percent: sessions > 0 ? Math.round((count / sessions) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const trafficSources = Array.from(sourceCounts.entries())
      .map(([source, count]) => ({
        source,
        count,
        percent: sessions > 0 ? Math.round((count / sessions) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const topPages = Array.from(pageMap.values())
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);

    return {
      totalVisitors: sessions,
      uniqueVisitors,
      pageViews,
      sessions,
      avgSessionDuration: formatDuration(avgSeconds),
      bounceRate: `${bouncePct}%`,
      devices,
      trafficSources,
      topPages,
    };
  }
}
