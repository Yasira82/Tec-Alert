import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gateway, KEY, nameCookie, SECRET, tokenFor } from './helpers/signed-in';
import { ACCESS_COOKIE } from '@/lib/session-refresh';

const cookies: Record<string, string> = {};
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (n in cookies ? { name: n, value: cookies[n]! } : undefined) }) }));

const visit = async (token: string | undefined, name: string) => {
  for (const k of Object.keys(cookies)) delete cookies[k];
  if (token) cookies[ACCESS_COOKIE] = token;
  cookies.tec_user = nameCookie(name);
};
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('API_GATEWAY_URL', 'https://gateway.example');
  vi.stubEnv('INTERNAL_SECRET', KEY);
  vi.stubEnv('JWT_SECRET', SECRET);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const open = async () => {
  const g = gateway(() => ({ data: { alert: { slug: 'a1', title: 'T' } } }), ['alice', 'mallory']);
  vi.stubGlobal('fetch', g.fetch);
  await (await import('@/app/alert/[id]/page')).default({ params: Promise.resolve({ id: 'a1' }) });
  return g;
};

it('the alert is asked for as the person in the session', async () => {
  await visit(await tokenFor('alice'), 'alice');
  expect((await open()).naming('alice')).toHaveLength(1);
});

it('the name cookie does not choose the viewer', async () => {
  await visit(undefined, 'alice');
  expect((await open()).naming('alice')).toEqual([]);
  await visit(await tokenFor('mallory'), 'alice');
  expect((await open()).naming('alice')).toEqual([]);
});
