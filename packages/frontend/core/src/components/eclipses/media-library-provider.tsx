import { MediaLibraryContext } from '@affine/component';
import { type PropsWithChildren, useMemo } from 'react';

import { useMediaLibrary } from './use-media-library';

/** Shares the workspace media library with the icon picker. */
export const MediaLibraryProvider = ({ children }: PropsWithChildren) => {
  const { items, add } = useMediaLibrary();
  const value = useMemo(() => ({ items, add }), [items, add]);
  return (
    <MediaLibraryContext.Provider value={value}>
      {children}
    </MediaLibraryContext.Provider>
  );
};
