// EclipSes: like Notion, a folder that holds a page with its own name *is*
// that page — clicking the folder opens it and the duplicate is not listed.
import { DocsService } from '@affine/core/modules/doc';
import type { FolderNode } from '@affine/core/modules/organize';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useMemo } from 'react';

const norm = (value: string) =>
  value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export type FolderPage = { nodeId: string; docId: string };

export const folderPage$ = (
  node: FolderNode,
  docs: DocsService
): LiveData<FolderPage | null> =>
  LiveData.computed(get => {
    const name = norm(get(node.name$) ?? '');
    if (!name) return null;
    for (const child of get(node.sortedChildren$)) {
      if (get(child.type$) !== 'doc') continue;
      const docId = get(child.data$);
      if (!docId || !child.id) continue;
      const doc = get(docs.list.doc$(docId));
      if (!doc || get(doc.trash$)) continue;
      if (norm(get(doc.title$) ?? '') === name) {
        return { nodeId: child.id, docId };
      }
    }
    return null;
  });

export const useFolderPage = (node: FolderNode) => {
  const docs = useService(DocsService);
  return useLiveData(useMemo(() => folderPage$(node, docs), [node, docs]));
};
