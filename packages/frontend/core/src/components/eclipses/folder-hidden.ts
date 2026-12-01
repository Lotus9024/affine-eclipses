// EclipSes: a folder whose pages are all hidden from the user (pages of
// another brand) is hidden as well, so a brand folder only shows to its team.
import { DocsService } from '@affine/core/modules/doc';
import type { FolderNode } from '@affine/core/modules/organize';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useMemo } from 'react';

const MAX_DEPTH = 32;

export const folderHidden$ = (
  node: FolderNode,
  docs: DocsService
): LiveData<boolean> =>
  LiveData.computed(get => {
    // (absent in test doubles of DocsService)
    const hidden$ = docs.hiddenDocIds$ as typeof docs.hiddenDocIds$ | undefined;
    const hidden = hidden$ ? get(hidden$) : undefined;
    if (!hidden?.size) return false;
    let hiddenDocs = 0;
    let visible = 0;
    const seen = new Set<string>();
    const walk = (folder: FolderNode, depth: number) => {
      if (depth > MAX_DEPTH || !folder.id || seen.has(folder.id)) return;
      seen.add(folder.id);
      for (const child of get(folder.children$)) {
        const type = get(child.type$);
        if (type === 'folder') {
          walk(child, depth + 1);
        } else if (type === 'doc') {
          const docId = get(child.data$);
          if (docId && hidden.has(docId)) hiddenDocs++;
          else visible++;
        } else if (type) {
          visible++;
        }
      }
    };
    walk(node, 0);
    return hiddenDocs > 0 && visible === 0;
  });

export const useFolderHidden = (node: FolderNode | null | undefined) => {
  const docs = useService(DocsService);
  return useLiveData(
    useMemo(
      () => (node ? folderHidden$(node, docs) : new LiveData(false)),
      [node, docs]
    )
  );
};
