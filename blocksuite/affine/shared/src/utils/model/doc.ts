import {
  DEFAULT_PAGE_BLOCK_HEIGHT,
  DEFAULT_PAGE_BLOCK_WIDTH,
} from '@blocksuite/affine-model';
import type { Workspace } from '@blocksuite/store';
import { Text } from '@blocksuite/store';

// EclipSes: a page created from inside another one (slash menu, "@" menu,
// "[[name]]", "create linked doc"…). The app listens to give the new page the
// default sub-page icon of its parent page.
type SubpageCreatedHandler = (
  workspaceId: string,
  parentId: string,
  docId: string
) => void;
const subpageCreatedHandlers = new Set<SubpageCreatedHandler>();

/** EclipSes: listens to pages created from inside another; returns the unsubscribe */
export function onSubpageCreated(handler: SubpageCreatedHandler) {
  subpageCreatedHandlers.add(handler);
  return () => {
    subpageCreatedHandlers.delete(handler);
  };
}

/** EclipSes: tells the listeners that `docId` was created inside `parentId` */
export function notifySubpageCreated(
  workspaceId: string,
  parentId: string,
  docId: string
) {
  for (const handler of subpageCreatedHandlers) {
    try {
      handler(workspaceId, parentId, docId);
    } catch (error) {
      console.error(error);
    }
  }
}

export function createDefaultDoc(
  collection: Workspace,
  // EclipSes: parentId = the page the new one is created from
  options: { id?: string; title?: string; parentId?: string } = {}
) {
  const doc = collection.createDoc(options.id);
  doc.load();

  const store = doc.getStore();
  const title = options.title ?? '';
  const rootId = store.addBlock('affine:page', {
    title: new Text(title),
  });
  collection.meta.setDocMeta(doc.id, {
    title,
  });

  store.addBlock('affine:surface', {}, rootId);
  const noteId = store.addBlock(
    'affine:note',
    {
      xywh: `[0, 0, ${DEFAULT_PAGE_BLOCK_WIDTH}, ${DEFAULT_PAGE_BLOCK_HEIGHT}]`,
    },
    rootId
  );
  store.addBlock('affine:paragraph', {}, noteId);
  // To make sure the content of new doc would not be clear
  // By undo operation for the first time
  store.resetHistory();

  // EclipSes: default sub-page icon of the parent page
  if (options.parentId) {
    notifySubpageCreated(collection.id, options.parentId, doc.id);
  }

  return store;
}
