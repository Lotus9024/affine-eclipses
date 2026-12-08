// EclipSes: the page list of a workspace (`meta.pages` in the root doc),
// written with Yjs — the same library the app and the server merge use.
//
// The native (y-octo) writers `addDocToRootDoc` / `updateRootDocMetaTitle`
// produced title updates that Yjs did not keep: after `update_document_meta`
// the entry of "Joyce - Gerente" (ow0zInu1D9) still had no `title` key at all,
// so the sidebar showed "Untitled" until somebody opened the page in the app
// (the editor then copies the page title back into the list). Writing the
// entry here, with Yjs, keeps the title where every client reads it.
import * as Y from 'yjs';

function pagesOf(doc: Y.Doc): Y.Array<unknown> {
  const meta = doc.getMap<unknown>('meta');
  const pages = meta.get('pages');
  if (pages instanceof Y.Array) return pages;
  const created = new Y.Array<unknown>();
  meta.set('pages', created);
  return created;
}

function entryOf(pages: Y.Array<unknown>, docId: string) {
  return pages
    .toArray()
    .find(
      (page): page is Y.Map<unknown> =>
        page instanceof Y.Map && page.get('id') === docId
    );
}

function changeRootDoc(rootDocBin: Uint8Array, change: (doc: Y.Doc) => void) {
  const doc = new Y.Doc();
  try {
    if (rootDocBin.byteLength) Y.applyUpdate(doc, rootDocBin);
    const before = Y.encodeStateVector(doc);
    doc.transact(() => change(doc));
    return Y.encodeStateAsUpdate(doc, before);
  } finally {
    doc.destroy();
  }
}

/** Update that adds a page to the list (or only sets its title if listed). */
export function addDocToRootDocMeta(
  rootDocBin: Uint8Array,
  docId: string,
  title: string,
  now = Date.now()
): Uint8Array {
  return changeRootDoc(rootDocBin, doc => {
    const pages = pagesOf(doc);
    const existing = entryOf(pages, docId);
    if (existing) {
      if (existing.get('title') !== title) existing.set('title', title);
      return;
    }
    const entry = new Y.Map<unknown>();
    pages.push([entry]);
    entry.set('id', docId);
    entry.set('title', title);
    entry.set('createDate', now);
    entry.set('tags', new Y.Array<unknown>());
  });
}

/** Update that sets the title of a listed page (adds it when missing). */
export function setRootDocMetaTitle(
  rootDocBin: Uint8Array,
  docId: string,
  title: string
): Uint8Array {
  return addDocToRootDocMeta(rootDocBin, docId, title);
}
