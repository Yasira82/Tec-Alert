import { NextRequest, NextResponse } from 'next/server';
import { setWatchDone, deleteWatch } from '@/lib/alert/watch';
import { verifiedSession } from '@/lib/auth/verified-session';

// PATCH / DELETE a single watch (C-111). Owner is the `tec_user` session identity
// server-side (P6 — the backend scopes every mutation to owner, so a caller can only
// ever touch their OWN row). CSRF is enforced in middleware only (C-12 §11).
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const who = await verifiedSession(req.cookies);
  if (!who?.username) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { done?: unknown };
  const ok = await setWatchDone(who, id, body.done === true);
  return NextResponse.json({ ok }, { status: ok ? 200 : 502 });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const who = await verifiedSession(req.cookies);
  if (!who?.username) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const ok = await deleteWatch(who, id);
  return NextResponse.json({ ok }, { status: ok ? 200 : 502 });
}
