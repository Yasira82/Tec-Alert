import {
  unreadCount,
  type Alert, type Source, type Category, type Severity,
} from './feed';
import { gatewayFetch } from '@/lib/gateway-fetch';
import { gatewayCredentials, type VerifiedSession } from '@/lib/auth/verified-session';

// Server-only Alert backend access (C-111). Calls the real Alert read-layer
// (identity-service) via the gateway with the inter-service key, and maps the
// backend rows to the frontend shape. Real data end-to-end (C-135 §4): an
// unreachable backend resolves to `unavailable` (empty inbox) — never a fabricated
// sample. NEW-A: the gateway URL is server-only (API_GATEWAY_URL) — never shipped
// to the client.
const GW = process.env.API_GATEWAY_URL ?? '';

// About the person's own data: their token, so the service checks the owner itself. Public: the internal key.
const gwHeaders = (who: VerifiedSession | null = null) => ({
  'Content-Type': 'application/json',
  'x-request-id': crypto.randomUUID(),
  ...gatewayCredentials(who),
});

// backend (alert_notifications) → frontend Alert.
export function alertFromBackend(a: Record<string, unknown>): Alert {
  return {
    id:       String(a.slug ?? ''),
    source:   String(a.source ?? 'TEC').toLowerCase() as Source,
    category: String(a.category ?? 'community').toLowerCase() as Category,
    severity: String(a.severity ?? 'info').toLowerCase() as Severity,
    title:    String(a.title ?? ''),
    body:     String(a.body ?? ''),
    app:      String(a.app ?? ''),
    ago:      String(a.ago ?? ''),
    unread:   Boolean(a.unread),
  };
}

export interface ResolvedFeed { feed: Alert[]; source: 'live' | 'unavailable'; }

// The caller's feed (own TEC alerts + global Pi community) for a source filter —
// live backend only. `owner` is derived from the session by the BFF (never a client
// param, P6); the gateway placeholder '-' means no session (community only). An
// unreachable backend resolves to (feed: [], source: 'unavailable') so the inbox
// shows an honest empty state — never a fabricated sample (C-135 §4).
export async function resolveFeed(who: VerifiedSession | null, source: Source | 'all'): Promise<ResolvedFeed> {
  const owner = who?.username ?? null;
  if (GW) {
    try {
      const res = await gatewayFetch(
        `${GW}/api/identity/alert/feed/${encodeURIComponent(owner || '-')}?source=${encodeURIComponent(source)}`,
        { headers: gwHeaders(who), cache: 'no-store' },
      );
      if (res.ok) {
        const rows = (await res.json().catch(() => ({})))?.data?.feed;
        if (Array.isArray(rows)) return { feed: rows.map((a) => alertFromBackend(a as Record<string, unknown>)), source: 'live' };
      }
    } catch { /* unreachable → unavailable below */ }
  }
  return { feed: [], source: 'unavailable' };
}

export const feedUnread = (feed: Alert[]): number => unreadCount(feed);

export interface ResolvedAlert { alert: Alert | null; source: 'live' | 'unavailable'; }

// One alert by id — live backend only. A live 404 is authoritative (alert: null,
// source: 'live'); an unreachable backend resolves to (alert: null, source:
// 'unavailable'). Never a fabricated sample.
//
// `viewer` is the session user (server-resolved — never a client value, P6). The
// backend shows a platform-wide finding only to an operator (C-111, 2026-09-28), so
// without it such an alert is a 404, which is the right answer for everyone else.
export async function resolveAlert(id: string, viewer: VerifiedSession | null = null): Promise<ResolvedAlert> {
  if (GW) {
    try {
      const q = viewer?.username ? `?owner=${encodeURIComponent(viewer.username)}` : '';
      const res = await gatewayFetch(`${GW}/api/identity/alert/alert/${encodeURIComponent(id)}${q}`, {
        headers: gwHeaders(viewer), cache: 'no-store',
      });
      if (res.ok) {
        const a = (await res.json().catch(() => ({})))?.data?.alert;
        if (a) return { alert: alertFromBackend(a as Record<string, unknown>), source: 'live' };
      }
      if (res.status === 404) return { alert: null, source: 'live' };
    } catch { /* unreachable → unavailable below */ }
  }
  return { alert: null, source: 'unavailable' };
}
