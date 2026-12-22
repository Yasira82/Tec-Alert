import { NextRequest, NextResponse } from 'next/server';
import { type Source } from '@/lib/alert/feed';
import { resolveFeed, feedUnread } from '@/lib/alert/server';
import { verifiedSession } from '@/lib/auth/verified-session';

// GET /api/bff/alert/feed?source=all|tec|pi — the notification feed (C-111).
// Alert aggregates + classifies signals from TEC apps + the Pi community. Proxies
// the caller's OWN notifications from the backend (identity from the signed
// session token server-side — NEVER a param, P6) + the global Pi-community feed,
// returning source:'live'; returns source:'unavailable' with an empty inbox (honest state, C-135 §4) if the
// backend is unreachable, so the inbox is never blank. Read-only. NEW-A: gateway URL
// is server-only.
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('source') ?? 'all';
  const src = (['all', 'tec', 'pi'] as const).includes(raw as Source | 'all') ? (raw as Source | 'all') : 'all';
  const who = await verifiedSession(req.cookies);
  const { feed, source } = await resolveFeed(who, src);
  return NextResponse.json(
    { source, feed, count: feed.length, unread: feedUnread(feed) },
    { headers: { 'Cache-Control': 'private, max-age=30' } },
  );
}
