// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { ACCESS_COOKIE } from '@/lib/session-refresh';
import { SECRET, tokenFor } from './helpers/signed-in';

// TEC Alert — watchlist BFF (C-111). The caller's OWN reminders. Identity is the session
// (P6 — never a client field). The FREE cap is enforced server-side from the live
// subscription (P5): a non-Pro at the cap is refused; a Pro is unlimited.
const GW = 'https://api.example.com';
process.env.API_GATEWAY_URL = GW;
process.env.INTERNAL_SECRET = 'secret';

const makeReq = (opts: { cookies?: Record<string, string>; body?: unknown; method?: string }) => {
  const cookieStr = opts.cookies ? Object.entries(opts.cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ') : '';
  const headers: Record<string, string> = {};
  if (cookieStr) headers['Cookie'] = cookieStr;
  return new NextRequest('http://localhost/api/bff/alert/watch', {
    method: opts.method ?? 'POST', headers, body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
};
const ok = (data: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => ({ data }) } as Response);

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  process.env.API_GATEWAY_URL = GW;
  process.env.INTERNAL_SECRET = 'secret';
  process.env.JWT_SECRET = SECRET;
});

describe('POST /api/bff/alert/watch (create, free-cap gated)', () => {
  it('401 without a session (identity from the cookie, P6)', async () => {
    const { POST } = await import('@/app/api/bff/alert/watch/route');
    const res = await POST(makeReq({ body: { title: 'Watch Pi' } }));
    expect(res.status).toBe(401);
  });

  it('400 on an empty title', async () => {
    const { POST } = await import('@/app/api/bff/alert/watch/route');
    const res = await POST(makeReq({ cookies: { [ACCESS_COOKIE]: await tokenFor('maya') }, body: { title: '   ' } }));
    expect(res.status).toBe(400);
  });

  it('403 for a non-Pro already at the free cap (P5 — no create)', async () => {
    const three = [1, 2, 3].map((i) => ({ id: String(i), title: `w${i}`, done: false }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(ok({ subscription: { plan: 'FREE', isActive: true } }))  // sub = not Pro
      .mockResolvedValueOnce(ok({ watches: three }));                                 // at cap (3)
    const { POST } = await import('@/app/api/bff/alert/watch/route');
    const res = await POST(makeReq({ cookies: { [ACCESS_COOKIE]: await tokenFor('maya') }, body: { title: 'One more' } }));
    const json = await res.json();
    expect(res.status).toBe(403);
    expect(json.capped).toBe(true);
    // create was never called (only sub + list)
    expect(fetchSpy.mock.calls.some(([u, init]) => String(u).endsWith('/api/identity/alert/watch') && (init as RequestInit)?.method === 'POST')).toBe(false);
    fetchSpy.mockRestore();
  });

  it('a live Pro creates past the cap (unlimited — unwraps { data: { subscription } })', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(ok({ subscription: { plan: 'PRO', isActive: true, isExpired: false, current_period_end: '2099-01-01T00:00:00.000Z' } }))  // sub = Pro
      .mockResolvedValueOnce(ok({ watch: { id: 'w9', title: 'One more', done: false } }, 201));         // create
    const { POST } = await import('@/app/api/bff/alert/watch/route');
    const res = await POST(makeReq({ cookies: { [ACCESS_COOKIE]: await tokenFor('maya') }, body: { title: 'One more', owner: 'HACKER' } }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    const create = fetchSpy.mock.calls.find(([u]) => String(u).endsWith('/api/identity/alert/watch'));
    expect(JSON.parse((create![1] as RequestInit).body as string).owner).toBe('maya'); // session, not body's HACKER
    fetchSpy.mockRestore();
  });
});

// The cap reads Pro the same fail-closed way as the Pro card and Settings (readProState,
// via lib/subscription/pro-status). A subscription answer missing `isActive` or its period
// end is not Pro here either (GPT review, Tec-Alert #68).
describe('POST /api/bff/alert/watch — the free cap uses the shared Pro reader', () => {
  const three = [1, 2, 3].map((i) => ({ id: String(i), title: `w${i}`, done: false }));
  const atCap = async (subscription: Record<string, unknown>) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(ok({ subscription }))       // sub
      .mockResolvedValueOnce(ok({ watches: three }));    // at cap (3)
    const { POST } = await import('@/app/api/bff/alert/watch/route');
    const res = await POST(makeReq({ cookies: { [ACCESS_COOKIE]: await tokenFor('maya') }, body: { title: 'One more' } }));
    const created = fetchSpy.mock.calls.some(([u, init]) => String(u).endsWith('/api/identity/alert/watch') && (init as RequestInit)?.method === 'POST');
    fetchSpy.mockRestore();
    return { status: res.status, created };
  };

  it('a paid plan with no isActive is not Pro: refused at the cap', async () => {
    const r = await atCap({ plan: 'PRO', isExpired: false, current_period_end: '2099-01-01T00:00:00.000Z' });
    expect(r.status).toBe(403);
    expect(r.created).toBe(false);
  });

  it('a paid plan with no period end is not Pro: refused at the cap', async () => {
    const r = await atCap({ plan: 'PRO', isActive: true, isExpired: false });
    expect(r.status).toBe(403);
    expect(r.created).toBe(false);
  });
});
