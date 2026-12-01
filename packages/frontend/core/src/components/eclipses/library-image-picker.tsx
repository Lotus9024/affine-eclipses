// EclipSes: image picker for the database "Imagem" column. Picks from the
// media library ("Arquivos") or uploads into it, and returns the public link.
import {
  Button,
  isImageItem,
  type MediaLibraryItem,
  useMediaLibraryContext,
} from '@affine/component';
import { cssVarV2 } from '@toeverything/theme/v2';
import {
  type ChangeEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

export const LibraryImagePicker = ({
  onSelect,
}: {
  onSelect: (url: string) => void;
  onClose?: () => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'uploading' | 'failed' | null>(null);
  const [query, setQuery] = useState('');
  const library = useMediaLibraryContext();
  const images = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (library?.items ?? [])
      .filter(isImageItem)
      .filter(item => !term || item.name.toLowerCase().includes(term));
  }, [library?.items, query]);

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !library) return;
      setStatus('uploading');
      library
        .add(file)
        .then(item => {
          if (!item) throw new Error('upload returned nothing');
          setStatus(null);
          onSelect(item.url);
        })
        .catch(err => {
          console.error(err);
          setStatus('failed');
        });
    },
    [library, onSelect]
  );

  const pick = useCallback(
    (item: MediaLibraryItem) => onSelect(item.url),
    [onSelect]
  );

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 12,
        color: cssVarV2.text.secondary,
        fontSize: 13,
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        style={{ display: 'none' }}
        onChange={handleChange}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Buscar em Arquivos"
          autoFocus
          style={{
            flex: 1,
            minWidth: 0,
            height: 28,
            padding: '0 8px',
            borderRadius: 6,
            border: `1px solid ${cssVarV2.layer.insideBorder.border}`,
            background: 'transparent',
            color: cssVarV2.text.primary,
            fontSize: 13,
          }}
        />
        <Button
          variant="primary"
          disabled={!library || status === 'uploading'}
          onClick={() => inputRef.current?.click()}
        >
          {status === 'uploading' ? 'Enviando…' : 'Enviar'}
        </Button>
      </div>
      {status === 'failed' ? (
        <span>Não deu para enviar essa imagem.</span>
      ) : null}
      {!library ? (
        <span>A biblioteca não está disponível aqui.</span>
      ) : images.length === 0 ? (
        <span>
          {query
            ? 'Nenhuma imagem encontrada.'
            : 'Nenhuma imagem em Arquivos ainda.'}
        </span>
      ) : (
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))',
            gap: 6,
            alignContent: 'start',
          }}
        >
          {images.map(item => (
            <button
              key={item.id}
              type="button"
              title={item.name}
              onClick={() => pick(item)}
              style={{
                aspectRatio: '1',
                borderRadius: 6,
                border: `1px solid ${cssVarV2.layer.insideBorder.border}`,
                background: cssVarV2.layer.background.secondary,
                padding: 3,
                cursor: 'pointer',
              }}
            >
              <img
                src={item.url}
                alt={item.name}
                loading="lazy"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
