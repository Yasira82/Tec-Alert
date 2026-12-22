import { NextRequest, NextResponse } from 'next/server';
import { resolveWatches, createWatch, resolveProStatus, FREE_WATCH_CAP } from '@/lib/alert/watch';
import { verifiedSession } from '@/lib/auth/verified-session';

// The caller's OWN Alert watchlist (C-111). Identity is the signed session token
// server-side — NEVER a client field (P6). GET returns the watches + the caller's Pro
// status + the free cap. POST creates a watch; the FREE cap is enforced HERE from the
// live subscription (P5 — Alert never stores billing): a non-Pro at the cap is refused.
export async function GET(req: NextRequest) {
  const who = await verifiedSession(req.cookies);
  if (!who?.username) return NextResponse.json({ watches: [], isPro: false, cap: FREE_WATCH_CAP }, { status: 401 });
  const [watches, isPro] = await Promise.all([
    resolveWatches(who),
    resolveProStatus(who.token),
  ]);
  return NextResponse.json({ watches, isPro, cap: FREE_WATCH_CAP }, { headers: { 'Cache-Control': 'private, max-age=15' } });
}

export async function POST(req: NextRequest) {
  const who = await verifiedSession(req.cookies);
  if (!who?.username) return NextResponse.json({ error: 'Sign in to add a watch.' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { title?: unknown; note?: unknown };
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return NextResponse.json({ error: 'Please enter a title.' }, { status: 400 });

  // FREE cap enforced server-side from the live subscription (P5).
  const isPro = await resolveProStatus(who.token);
  if (!isPro) {
    const current = await resolveWatches(who);
    if (current.length >= FREE_WATCH_CAP) {
      return NextResponse.json(
        { error: `Free plan is ${FREE_WATCH_CAP} watches. Alert Pro = unlimited.`, capped: true },
        { status: 403 },
      );
    }
  }

  const r = await createWatch(who, { title, note: typeof body.note === 'string' ? body.note : undefined });
  if (!r.ok) return NextResponse.json({ error: r.error ?? 'Could not save.' }, { status: r.status });
  return NextResponse.json({ ok: true, watch: r.watch });
}
