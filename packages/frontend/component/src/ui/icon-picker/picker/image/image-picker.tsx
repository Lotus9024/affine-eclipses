import { cssVarV2 } from '@toeverything/theme/v2';
import { type ChangeEvent, useCallback, useRef, useState } from 'react';

import { Button } from '../../../button';

const SIZE = 96;

/**
 * EclipSes: reads an image file and turns it into a small square PNG data URL,
 * so a brand logo can be used as the icon of a folder or a page.
 */
async function toIconDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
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

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setError(false);
      toIconDataUrl(file)
        .then(url => onSelect?.(url))
        .catch(err => {
          console.error(err);
          setError(true);
        });
    },
    [onSelect]
  );

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 24,
        textAlign: 'center',
        color: cssVarV2.text.secondary,
        fontSize: 13,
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
      <Button variant="primary" onClick={() => inputRef.current?.click()}>
        Upload image
      </Button>
      <span>
        {error
          ? 'This file could not be read as an image.'
          : 'PNG, JPG, WebP, GIF or SVG. It is cropped to a square.'}
      </span>
    </div>
  );
};
