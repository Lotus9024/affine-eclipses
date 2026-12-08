import test from 'ava';
import * as Y from 'yjs';

import { addDocToRootDocMeta, setRootDocMetaTitle } from '../root-meta';

/** A root doc as the app writes it (DocsStore.createDoc + setMeta). */
function appRootDoc() {
  const doc = new Y.Doc();
  const pages = new Y.Array<unknown>();
  doc.getMap('meta').set('pages', pages);
  const entry = new Y.Map<unknown>([
    ['id', 'page-a'],
    ['title', ''],
    ['createDate', 1],
    ['tags', new Y.Array()],
  ]);
  pages.push([entry]);
  entry.set('title', 'Joyce');
  entry.set('updatedDate', 2);
  return doc;
}

function entry(doc: Y.Doc, id: string) {
  const pages = doc.getMap('meta').get('pages') as Y.Array<Y.Map<unknown>>;
  return pages.toArray().find(p => p.get('id') === id)?.toJSON();
}

function replica(of: Y.Doc) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(of));
  return doc;
}

test('sets the title of a listed page, seen by every replica', t => {
  const server = appRootDoc();
  const client = replica(server);

  const update = setRootDocMetaTitle(
    Y.encodeStateAsUpdate(server),
    'page-a',
    'Joyce - Gerente'
  );
  Y.applyUpdate(server, update);
  Y.applyUpdate(client, update);

  for (const doc of [server, client]) {
    t.like(entry(doc, 'page-a'), {
      id: 'page-a',
      title: 'Joyce - Gerente',
      updatedDate: 2,
    });
  }
});

test('puts back a title key that was lost', t => {
  const server = appRootDoc();
  const pages = server.getMap('meta').get('pages') as Y.Array<Y.Map<unknown>>;
  pages.get(0).delete('title');
  const client = replica(server);
  t.false('title' in entry(client, 'page-a')!);

  const update = setRootDocMetaTitle(
    Y.encodeStateAsUpdate(server),
    'page-a',
    'Joyce - Gerente'
  );
  Y.applyUpdate(client, update);

  t.is(entry(client, 'page-a')?.title, 'Joyce - Gerente');
});

test('adds a new page with its title once', t => {
  const server = appRootDoc();
  const client = replica(server);

  const update = addDocToRootDocMeta(
    Y.encodeStateAsUpdate(server),
    'page-b',
    'Nova página',
    5
  );
  Y.applyUpdate(client, update);

  t.deepEqual(entry(client, 'page-b'), {
    id: 'page-b',
    title: 'Nova página',
    createDate: 5,
    tags: [],
  });

  // already listed: nothing new is added
  const again = addDocToRootDocMeta(
    Y.encodeStateAsUpdate(client),
    'page-b',
    'Nova página'
  );
  Y.applyUpdate(client, again);
  const pages = client.getMap('meta').get('pages') as Y.Array<Y.Map<unknown>>;
  t.is(pages.toArray().filter(p => p.get('id') === 'page-b').length, 1);
});

test('creates the page list when the root doc is empty', t => {
  const update = addDocToRootDocMeta(new Uint8Array(), 'page-c', 'C', 7);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  t.is(entry(doc, 'page-c')?.title, 'C');
});
