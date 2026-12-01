import {
  MediaLibraryContext,
  type MediaLibraryContextValue,
} from '@affine/component';
import { type PropsWithChildren, useEffect, useMemo } from 'react';

import { useMediaLibrary } from './use-media-library';

let activeLibrary: MediaLibraryContextValue | null = null;

/** The media library of the open workspace, for code outside React (blocksuite). */
export const getActiveMediaLibrary = () => activeLibrary;

/** Shares the workspace media library with the icon picker. */
export const MediaLibraryProvider = ({ children }: PropsWithChildren) => {
  const { items, add } = useMediaLibrary();
  const value = useMemo(() => ({ items, add }), [items, add]);
  useEffect(() => {
    activeLibrary = value;
    return () => {
      if (activeLibrary === value) activeLibrary = null;
    };
  }, [value]);
  return (
    <MediaLibraryContext.Provider value={value}>
      {children}
    </MediaLibraryContext.Provider>
  );
};
