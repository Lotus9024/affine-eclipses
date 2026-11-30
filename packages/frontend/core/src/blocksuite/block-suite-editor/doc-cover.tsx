// EclipSes: Notion-like page cover. The image is a workspace blob and its key
// is stored in the document properties as `cover`. Uploaded covers also enter
// the media library ("Arquivos"), and any library image can be picked as cover.
import { Popover } from '@affine/component';
import {
  type LibraryItem,
  useMediaLibrary,
} from '@affine/core/components/eclipses/use-media-library';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import {
  type ChangeEvent,
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import * as styles from './doc-cover.css';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

const isImage = (item: LibraryItem) =>
  (item.type ?? '').startsWith('image/') ||
  /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(item.name);

// a failure in the cover controls must never take the page down
class CoverErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('page cover failed', error, info);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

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
  const blobSync =
    useService(WorkspaceService).workspace.docCollection.blobSync;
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

const useSetCover = (docId: string) => {
  const dbService = useService(WorkspaceDBService);
  return useCallback(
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
};

/** Library thumbnail: public link first, local blob when the server lacks it. */
const LibraryThumb = ({ item }: { item: LibraryItem }) => {
  const [failed, setFailed] = useState(false);
  const localUrl = useBlobUrl(failed ? item.key : null);
  const src = failed ? localUrl : item.url;
  if (!src) return <span className={styles.thumbPlaceholder} />;
  return (
    <img
      className={styles.thumbImage}
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={failed ? undefined : () => setFailed(true)}
    />
  );
};

const LibraryGrid = ({
  items,
  current,
  onPick,
}: {
  items: LibraryItem[];
  current: string | null;
  onPick: (item: LibraryItem) => void;
}) => {
  const [query, setQuery] = useState('');
  const images = useMemo(() => items.filter(isImage), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return images;
    return images.filter(
      item =>
        item.name.toLowerCase().includes(q) ||
        (item.folder ?? '').toLowerCase().includes(q)
    );
  }, [images, query]);

  return (
    <div className={styles.picker} data-testid="doc-cover-library">
      <input
        className={styles.pickerSearch}
        type="search"
        placeholder="Buscar imagem..."
        value={query}
        onChange={event => setQuery(event.target.value)}
        aria-label="Buscar imagem na biblioteca"
      />
      {images.length === 0 ? (
        <div className={styles.pickerEmpty}>
          Nenhuma imagem em Arquivos ainda. Envie uma capa para ela aparecer
          aqui.
        </div>
      ) : shown.length === 0 ? (
        <div className={styles.pickerEmpty}>Nenhuma imagem encontrada.</div>
      ) : (
        <div className={styles.pickerGrid}>
          {shown.map(item => (
            <button
              key={item.id}
              type="button"
              className={styles.thumb}
              data-active={item.key === current}
              title={item.name}
              onClick={() => onPick(item)}
            >
              <LibraryThumb item={item} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** Upload / library / remove buttons, only rendered for editors. */
const CoverControls = ({
  docId,
  coverKey,
}: {
  docId: string;
  coverKey: string | null;
}) => {
  const setCover = useSetCover(docId);
  const { items, add } = useMediaLibrary();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const pickFile = useCallback(() => inputRef.current?.click(), []);

  const handleFile = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setUploading(true);
      add(file, '')
        .then(item => setCover(item.key))
        .catch(error => console.error('failed to upload page cover', error))
        .finally(() => setUploading(false));
    },
    [add, setCover]
  );

  const pickFromLibrary = useCallback(
    (item: LibraryItem) => {
      setCover(item.key);
      setLibraryOpen(false);
    },
    [setCover]
  );

  const hasCover = !!coverKey;
  const buttonClass = hasCover ? styles.coverButton : styles.addCoverButton;
  let uploadLabel = hasCover ? 'Trocar capa' : 'Adicionar capa';
  if (uploading) uploadLabel = hasCover ? 'Enviando...' : 'Enviando capa...';

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        style={{ display: 'none' }}
        onChange={handleFile}
        data-testid="doc-cover-input"
      />
      <button
        type="button"
        className={buttonClass}
        onClick={pickFile}
        disabled={uploading}
        data-testid={hasCover ? 'doc-cover-change' : 'doc-cover-add'}
      >
        {uploadLabel}
      </button>
      <Popover
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        content={
          libraryOpen ? (
            <LibraryGrid
              items={items}
              current={coverKey}
              onPick={pickFromLibrary}
            />
          ) : null
        }
        contentOptions={{
          align: hasCover ? 'end' : 'start',
          collisionPadding: 12,
        }}
      >
        <button
          type="button"
          className={buttonClass}
          data-open={libraryOpen}
          data-testid="doc-cover-library-button"
        >
          Da biblioteca
        </button>
      </Popover>
      {hasCover ? (
        <button
          type="button"
          className={styles.coverButton}
          onClick={() => setCover(null)}
        >
          Remover
        </button>
      ) : null}
    </>
  );
};

export const DocCover = ({
  docId,
  readonly,
}: {
  docId: string;
  readonly?: boolean;
}) => {
  const coverKey = useCoverKey(docId);
  const url = useBlobUrl(coverKey);

  if (!coverKey) {
    if (readonly) return null;
    return (
      <div className={styles.addCoverRow}>
        <CoverErrorBoundary>
          <CoverControls docId={docId} coverKey={null} />
        </CoverErrorBoundary>
      </div>
    );
  }

  return (
    <div className={styles.cover} data-testid="doc-cover">
      {url ? <img className={styles.coverImage} src={url} alt="" /> : null}
      {readonly ? null : (
        <div className={styles.coverActions}>
          <CoverErrorBoundary>
            <CoverControls docId={docId} coverKey={coverKey} />
          </CoverErrorBoundary>
        </div>
      )}
    </div>
  );
};
