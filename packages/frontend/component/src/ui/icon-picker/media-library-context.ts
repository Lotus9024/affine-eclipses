import { createContext, useContext } from 'react';

/**
 * EclipSes: the workspace media library ("Arquivos"), shared with pickers that
 * live in this package (icon picker) without depending on workspace services.
 */
export type MediaLibraryItem = {
  id: string;
  name: string;
  /** URL that loads the file in the browser (its public link). */
  url: string;
  type?: string;
  folder?: string;
};

export type MediaLibraryContextValue = {
  items: MediaLibraryItem[];
  /** Stores a file in the library; resolves with the new item. */
  add: (file: File, folder?: string) => Promise<MediaLibraryItem | null>;
};

export const MediaLibraryContext =
  createContext<MediaLibraryContextValue | null>(null);

export const useMediaLibraryContext = () => useContext(MediaLibraryContext);

export const isImageItem = (item: MediaLibraryItem) =>
  (item.type ?? '').startsWith('image/') ||
  /\.(png|jpe?g|gif|webp|svg)$/i.test(item.name);
