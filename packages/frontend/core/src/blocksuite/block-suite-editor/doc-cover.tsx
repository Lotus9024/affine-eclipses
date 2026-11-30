// EclipSes: Notion-like page cover. The image is a workspace blob and its key
// is stored in the document properties as `cover`.
import { WorkspaceDBService } from '@affine/core/modules/db';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import * as styles from './doc-cover.css';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

const useCoverKey = (docId: string) => {
  const dbService = useService(WorkspaceDBService);
  const properties = useLiveData(
    useMemo(
      () => LiveData.from(dbService.db.docProperties.get$(docId), null),
      [dbService, docId]
    )
  );
  const key = properties?.cover;
  return typeof key === 'string' && key ? key : null;
};

const useBlobUrl = (key: string | null) => {
  const blobSync = useService(WorkspaceService).workspace.docCollection
    .blobSync;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!key) {
      setUrl(null);
      return;
    }
    let objectUrl: string | null = null;
    let canceled = false;
    blobSync
      .get(key)
      .then(blob => {
        if (!blob || canceled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(error => console.error('failed to load page cover', error));
    return () => {
      canceled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [blobSync, key]);
  return url;
};

export const DocCover = ({
  docId,
  readonly,
}: {
  docId: string;
  readonly?: boolean;
}) => {
  const dbService = useService(WorkspaceDBService);
  const blobSync = useService(WorkspaceService).workspace.docCollection
    .blobSync;
  const coverKey = useCoverKey(docId);
  const url = useBlobUrl(coverKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const setCover = useCallback(
    (key: string | null) => {
      const current = dbService.db.docProperties.get(docId);
      if (current) {
        // null clears the cover (undefined would be skipped by the ORM)
        dbService.db.docProperties.update(docId, {
          cover: (key ?? null) as unknown as string,
        });
      } else if (key) {
        dbService.db.docProperties.create({ id: docId, cover: key });
      }
    },
    [dbService, docId]
  );

  const pickFile = useCallback(() => inputRef.current?.click(), []);

  const handleFile = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setUploading(true);
      blobSync
        .set(file)
        .then(key => setCover(key))
        .catch(error => console.error('failed to upload page cover', error))
        .finally(() => setUploading(false));
    },
    [blobSync, setCover]
  );

  const input = readonly ? null : (
    <input
      ref={inputRef}
      type="file"
      accept={ACCEPT}
      style={{ display: 'none' }}
      onChange={handleFile}
      data-testid="doc-cover-input"
    />
  );

  if (!coverKey) {
    if (readonly) return null;
    return (
      <div className={styles.addCoverRow}>
        {input}
        <button
          type="button"
          className={styles.addCoverButton}
          onClick={pickFile}
          disabled={uploading}
          data-testid="doc-cover-add"
        >
          {uploading ? 'Enviando capa...' : 'Adicionar capa'}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.cover} data-testid="doc-cover">
      {url ? <img className={styles.coverImage} src={url} alt="" /> : null}
      {readonly ? null : (
        <div className={styles.coverActions}>
          {input}
          <button
            type="button"
            className={styles.coverButton}
            onClick={pickFile}
            disabled={uploading}
          >
            {uploading ? 'Enviando...' : 'Trocar capa'}
          </button>
          <button
            type="button"
            className={styles.coverButton}
            onClick={() => setCover(null)}
          >
            Remover
          </button>
        </div>
      )}
    </div>
  );
};
