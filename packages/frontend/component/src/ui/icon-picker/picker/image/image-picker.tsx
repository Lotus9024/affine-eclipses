import { cssVarV2 } from '@toeverything/theme/v2';
import {
  type ChangeEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Button } from '../../../button';
import {
  isImageItem,
  type MediaLibraryItem,
  useMediaLibraryContext,
} from '../../media-library-context';

const SIZE = 96;

/**
 * EclipSes: reads an image and turns it into a small square PNG data URL,
 * so a brand logo can be used as the icon of a folder or a page.
 */
async function toIconDataUrl(image: Blob): Promise<string> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is not available');
  }
  // cover: fill the square and crop the overflow around the center
  const scale = Math.max(SIZE / bitmap.width, SIZE / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  ctx.drawImage(bitmap, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
  bitmap.close();
  return canvas.toDataURL('image/png');
}

export const ImagePicker = ({
  onSelect,
}: {
  onSelect?: (url: string) => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const library = useMediaLibraryContext();
  const images = useMemo(
    () => (library?.items ?? []).filter(isImageItem),
    [library?.items]
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setError(false);
      // every uploaded icon also goes to the media library
      library?.add(file).catch(err => console.error(err));
      toIconDataUrl(file)
        .then(url => onSelect?.(url))
        .catch(err => {
          console.error(err);
          setError(true);
        });
    },
    [library, onSelect]
  );

  const pickFromLibrary = useCallback(
    (item: MediaLibraryItem) => {
      setError(false);
      setBusy(item.id);
      fetch(item.url)
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.blob();
        })
        .then(toIconDataUrl)
        .then(url => onSelect?.(url))
        .catch(err => {
          console.error(err);
          setError(true);
        })
        .finally(() => setBusy(null));
    },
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
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        style={{ display: 'none' }}
        data-testid="icon-image-input"
        onChange={handleChange}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Button variant="primary" onClick={() => inputRef.current?.click()}>
          Enviar imagem
        </Button>
        <span>
          {error
            ? 'Não deu para ler essa imagem.'
            : 'Fica quadrada e vai também para Arquivos.'}
        </span>
      </div>
      {library ? (
        <>
          <div style={{ fontWeight: 600, color: cssVarV2.text.primary }}>
            Da biblioteca
          </div>
          {images.length === 0 ? (
            <span>Nenhuma imagem em Arquivos ainda.</span>
          ) : (
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))',
                gap: 6,
                alignContent: 'start',
              }}
            >
              {images.map(item => (
                <button
                  key={item.id}
                  type="button"
                  title={item.name}
                  onClick={() => pickFromLibrary(item)}
                  disabled={busy !== null}
                  style={{
                    aspectRatio: '1',
                    borderRadius: 6,
                    border: `1px solid ${cssVarV2.layer.insideBorder.border}`,
                    background: cssVarV2.layer.background.secondary,
                    padding: 3,
                    cursor: 'pointer',
                    opacity: busy && busy !== item.id ? 0.5 : 1,
                  }}
                >
                  <img
                    src={item.url}
                    alt={item.name}
                    loading="lazy"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                    }}
                  />
                </button>
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
