// EclipSes: "Anexar arquivo" (image/files column) on the doc page, so a task
// page can take any file: images show a preview, videos a player, other files
// a link with the name. Uploads go to the "Arquivos" media library.
import { Button, PropertyValue } from '@affine/component';
import { getActiveMediaLibrary } from '@affine/core/components/eclipses/media-library-provider';
import { useLiveData } from '@toeverything/infra';
import { cssVarV2 } from '@toeverything/theme/v2';
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useRef,
  useState,
} from 'react';

import type { DatabaseCellRendererProps } from '../../../types';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;

const urlPath = (url: string) => {
  try {
    return new URL(url, location.origin).pathname;
  } catch {
    return url;
  }
};

const fileKind = (url: string): 'image' | 'video' | 'file' => {
  if (/^data:image\//i.test(url)) return 'image';
  const path = urlPath(url);
  if (VIDEO_EXT.test(path)) return 'video';
  if (IMAGE_EXT.test(path)) return 'image';
  return /\.[a-z0-9]{2,5}$/i.test(path) ? 'file' : 'image';
};

const fileName = (url: string) => {
  const last = urlPath(url).split('/').filter(Boolean).pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

const previewStyle = {
  display: 'block',
  maxWidth: '100%',
  maxHeight: 220,
  borderRadius: 6,
} as const;

export const FileCell = ({
  cell,
  rowId,
  dataSource,
  onChange,
}: DatabaseCellRendererProps) => {
  const value = useLiveData(cell.value$) as string | undefined;
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'uploading' | 'failed' | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const setValue = useCallback(
    (url: string | undefined) => {
      dataSource.cellValueChange(rowId, cell.property.id, url);
      onChange?.(url);
    },
    [dataSource, rowId, cell.property.id, onChange]
  );

  const upload = useCallback(
    (file: File) => {
      const library = getActiveMediaLibrary();
      if (!library) {
        setStatus('failed');
        return;
      }
      setStatus('uploading');
      library
        .add(file)
        .then(item => {
          if (!item?.url) throw new Error('upload returned nothing');
          setStatus(null);
          setValue(item.url);
        })
        .catch(err => {
          console.error('file cell upload failed', err);
          setStatus('failed');
        });
    },
    [setValue]
  );

  const onPick = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) upload(file);
    },
    [upload]
  );

  const choose = useCallback(() => inputRef.current?.click(), []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      e.preventDefault();
      e.stopPropagation();
      upload(file);
    },
    [upload]
  );

  const kind = value ? fileKind(value) : null;

  return (
    <PropertyValue
      isEmpty={!value && !status}
      onClick={value ? undefined : choose}
      onDragOver={e => {
        if (!Array.from(e.dataTransfer.items).some(i => i.kind === 'file'))
          return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      style={
        dragOver
          ? {
              outline: `2px dashed ${cssVarV2.button.primary}`,
              outlineOffset: -2,
            }
          : undefined
      }
    >
      <input
        ref={inputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={onPick}
      />
      {status === 'uploading' ? (
        <span>Enviando…</span>
      ) : !value ? (
        <span>
          {status === 'failed'
            ? 'Não deu para enviar. Clique para tentar de novo'
            : 'Clique ou arraste um arquivo'}
        </span>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            minWidth: 0,
            width: '100%',
          }}
        >
          {kind === 'image' ? (
            <a href={value} target="_blank" rel="noopener noreferrer">
              <img src={value} alt="" loading="lazy" style={previewStyle} />
            </a>
          ) : kind === 'video' ? (
            <video
              src={value}
              controls
              preload="metadata"
              playsInline
              style={previewStyle}
            />
          ) : (
            <a
              href={value}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: cssVarV2.text.link,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              📎 {fileName(value)}
            </a>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <Button size="default" onClick={choose}>
              Trocar
            </Button>
            <Button size="default" onClick={() => setValue(undefined)}>
              Remover
            </Button>
          </div>
        </div>
      )}
    </PropertyValue>
  );
};
