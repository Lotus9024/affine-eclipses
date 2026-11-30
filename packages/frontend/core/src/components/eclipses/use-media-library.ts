// EclipSes: media library ("Arquivos"). Files are workspace blobs listed in the
// `mediaLibrary` table; the random row ID is the secret of the public link.
import type { MediaLibraryItem } from '@affine/component';
import { ServerService } from '@affine/core/modules/cloud';
import {
  type MediaLibraryFile,
  WorkspaceDBService,
} from '@affine/core/modules/db';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

export type LibraryItem = MediaLibraryItem & {
  key: string;
  size?: number;
  createdAt?: number;
};

const secretId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

export const useMediaLibrary = () => {
  const dbService = useService(WorkspaceDBService);
  const workspace = useService(WorkspaceService).workspace;
  const baseUrl = useService(ServerService).server.baseUrl;

  const rows = useLiveData(
    useMemo(
      () =>
        LiveData.from(
          dbService.db.mediaLibrary.find$(),
          [] as MediaLibraryFile[]
        ),
      [dbService]
    )
  );

  const publicUrl = useCallback(
    (row: Pick<MediaLibraryFile, 'id' | 'name'>) =>
      `${baseUrl}/api/files/${workspace.id}/${row.id}/${encodeURIComponent(
        row.name || 'arquivo'
      )}`,
    [baseUrl, workspace.id]
  );

  const items = useMemo<LibraryItem[]>(
    () =>
      (rows ?? [])
        .filter(row => row && row.key)
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
        .map(row => ({
          id: row.id,
          key: row.key,
          name: row.name,
          type: row.type ?? undefined,
          size: row.size ?? undefined,
          folder: row.folder ?? '',
          createdAt: row.createdAt ?? undefined,
          url: publicUrl(row),
        })),
    [rows, publicUrl]
  );

  const add = useCallback(
    async (file: File, folder = ''): Promise<LibraryItem> => {
      const key = await workspace.docCollection.blobSync.set(file);
      // the public link only works once the server has the file
      await workspace.engine.blob
        .upload(key)
        .catch(error => console.error('media library upload failed', error));
      const row = {
        id: secretId(),
        key,
        name: file.name || 'arquivo',
        type: file.type || undefined,
        size: file.size,
        folder,
        createdAt: Date.now(),
      };
      dbService.db.mediaLibrary.create(row);
      return { ...row, url: publicUrl(row) };
    },
    [dbService, publicUrl, workspace]
  );

  const update = useCallback(
    (id: string, patch: { name?: string; folder?: string }) => {
      dbService.db.mediaLibrary.update(id, patch);
    },
    [dbService]
  );

  const remove = useCallback(
    (id: string) => {
      dbService.db.mediaLibrary.delete(id);
    },
    [dbService]
  );

  return { items, add, update, remove, publicUrl };
};
