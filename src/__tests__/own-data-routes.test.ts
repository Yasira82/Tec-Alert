import { ownDataRoutes } from './helpers/own-data';

ownDataRoutes([
  { name: 'GET alert/feed', load: async () => (await import('@/app/api/bff/alert/feed/route')).GET, publicHalf: true },
  { name: 'GET alert/watch', load: async () => (await import('@/app/api/bff/alert/watch/route')).GET },
  { name: 'POST alert/watch', method: 'POST', body: { title: 'x' }, load: async () => (await import('@/app/api/bff/alert/watch/route')).POST },
  { name: 'PATCH alert/watch/[id]', method: 'PATCH', body: { done: true }, params: { id: 'w1' }, load: async () => (await import('@/app/api/bff/alert/watch/[id]/route')).PATCH },
  { name: 'DELETE alert/watch/[id]', method: 'DELETE', params: { id: 'w1' }, load: async () => (await import('@/app/api/bff/alert/watch/[id]/route')).DELETE },
], () => ({ data: { feed: [], watches: [], watch: { id: 'w1', title: 'x' } } }));
