import test from 'ava';

import {
  DocReadCache,
  isWorkspaceSharedDoc,
  KeyedSerialQueue,
} from '../../core/sync/doc-readers';

test('root doc and data tables are shared with the workspace', t => {
  t.true(isWorkspaceSharedDoc('ws', 'ws'));
  t.true(isWorkspaceSharedDoc('ws', 'db$ws$folders'));
  t.false(isWorkspaceSharedDoc('ws', 'page-1'));
});

test('read cache reuses answers until the TTL or a workspace clear', async t => {
  const cache = new DocReadCache(1000);
  let calls = 0;
  const load = async () => {
    calls++;
    return calls > 1;
  };

  t.false(await cache.get('ws', 'doc', 'user', load, 0));
  t.false(await cache.get('ws', 'doc', 'user', load, 500));
  t.is(calls, 1);

  t.true(await cache.get('ws', 'doc', 'user', load, 1500));
  t.is(calls, 2);

  cache.clearWorkspace('ws');
  t.is(cache.size, 0);
});

test('read cache does not keep failed checks', async t => {
  const cache = new DocReadCache(1000);
  t.false(
    await cache.get('ws', 'doc', 'user', () => Promise.reject(new Error('x')))
  );
  t.is(cache.size, 0);
});

test('serial queue keeps the order per key', async t => {
  const queue = new KeyedSerialQueue();
  const order: number[] = [];
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  await Promise.all([
    queue.run('a', async () => {
      await wait(30);
      order.push(1);
    }),
    queue.run('a', async () => {
      order.push(2);
    }),
  ]);
  t.deepEqual(order, [1, 2]);
});
