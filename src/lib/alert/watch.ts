// Server-only access to the Alert watchlist (C-111) via the API Gateway with the
// inter-service key. The watchlist is the caller's OWN self-created reminders (own-data,
// P6 — owner is the session identity, resolved by the BFF, never a client field). Alert
// Pro = unlimited watches; FREE is capped (enforced in the BFF from the live subscription,
// P5). NEW-A: the gateway URL is server-only (API_GATEWAY_URL) — never shipped to client.
import { APP_SOURCE } from '@/lib/app-source';
import { gatewayFetch } from '@/lib/gateway-fetch';
import { resolveProStatus as resolveSharedProStatus } from '@/lib/subscription/pro-status';
import { gatewayCredentials, type VerifiedSession } from '@/lib/auth/verified-session';

const GW = process.env.API_GATEWAY_URL ?? '';

export const FREE_WATCH_CAP = 3;

// The watchlist is one person's: their token, so the service checks the owner itself.
const gwHeaders = (who: VerifiedSession) => ({
  'Content-Type': 'application/json',
  'x-request-id': crypto.randomUUID(),
  ...gatewayCredentials(who),
});

export interface Watch { id: string; title: string; note?: string; done: boolean; }

const toWatch = (o: Record<string, unknown>): Watch => ({
  id:    String(o.id ?? ''),
  title: String(o.title ?? ''),
  note:  o.note ? String(o.note) : undefined,
  done:  Boolean(o.done ?? false),
});

/** The caller's OWN watches (own-scope). [] on unreachable / no owner. */
export async function resolveWatches(who: VerifiedSession | null): Promise<Watch[]> {
  const owner = who?.username;
  if (!GW || !who || !owner) return [];
  try {
    const res = await gatewayFetch(`${GW}/api/identity/alert/watch/${encodeURIComponent(owner)}`, { headers: gwHeaders(who), cache: 'no-store' });
    if (!res.ok) return [];
    const rows = (await res.json().catch(() => ({})))?.data?.watches;
    return Array.isArray(rows) ? rows.map((w) => toWatch(w as Record<string, unknown>)) : [];
  } catch { return []; }
}

export interface CreateResult { ok: boolean; status: number; watch?: Watch; error?: string; }

/** Create a watch (owner = session identity, passed by the BFF, never the client body). */
export async function createWatch(who: VerifiedSession, input: { title: string; note?: string }): Promise<CreateResult> {
  const owner = who.username;
  if (!owner) return { ok: false, status: 401, error: 'Sign in to add a watch.' };
  if (!GW) return { ok: false, status: 503, error: 'Alert is unavailable right now.' };
  try {
    const res = await gatewayFetch(`${GW}/api/identity/alert/watch`, {
      method: 'POST', headers: gwHeaders(who), body: JSON.stringify({ owner, ...input }), cache: 'no-store',
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) {
      const w = (json?.data as Record<string, unknown> | undefined)?.watch;
      return { ok: true, status: 201, watch: w ? toWatch(w as Record<string, unknown>) : undefined };
    }
    return { ok: false, status: res.status, error: res.status === 400 ? 'Please enter a title.' : 'Could not save. Please retry.' };
  } catch { return { ok: false, status: 503, error: 'Alert is unavailable right now.' }; }
}

/** Toggle a watch done/undone (owner-scoped). */
export async function setWatchDone(who: VerifiedSession, id: string, done: boolean): Promise<boolean> {
  const owner = who.username;
  if (!GW || !owner) return false;
  try {
    const res = await gatewayFetch(`${GW}/api/identity/alert/watch/${encodeURIComponent(owner)}/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: gwHeaders(who), body: JSON.stringify({ done }), cache: 'no-store',
    });
    return res.ok;
  } catch { return false; }
}

/** Delete the caller's OWN watch (owner-scoped). */
export async function deleteWatch(who: VerifiedSession, id: string): Promise<boolean> {
  const owner = who.username;
  if (!GW || !owner) return false;
  try {
    const res = await gatewayFetch(`${GW}/api/identity/alert/watch/${encodeURIComponent(owner)}/${encodeURIComponent(id)}`, {
      method: 'DELETE', headers: gwHeaders(who), cache: 'no-store',
    });
    return res.ok;
  } catch { return false; }
}

/** The caller's LIVE Alert-Pro entitlement — from commerce (Subscription owner, C-47).
 *  Alert never STORES billing (P5); it reflects it to lift the watch cap. It reads the
 *  answer through the shared fail-closed reader (readProState via pro-status), the same
 *  one the Pro card and Settings use, so the cap and the screens never disagree
 *  (GPT review, Tec-Alert #68). No token or any failure → false. */
export async function resolveProStatus(token: string | null): Promise<boolean> {
  if (!token) return false;
  return resolveSharedProStatus(token);
}
