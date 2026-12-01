import type { UniComponent } from '@blocksuite/affine-shared/types';
import { createIdentifier } from '@blocksuite/global/di';

/**
 * EclipSes: bridge to the workspace media library ("Arquivos") provided by the
 * app. Every image goes through the library, so it gets the public link that
 * Discord embeds can load.
 */
export interface ImageLibraryService {
  /** Grid of library images plus an upload button; `onSelect` gets the public URL. */
  pickerComponent: UniComponent<{
    onSelect: (url: string) => void;
    onClose?: () => void;
  }>;
  /** Stores a file in the library and resolves with its public URL. */
  upload: (file: File) => Promise<string | null>;
}

export const ImageLibraryServiceIdentifier =
  createIdentifier<ImageLibraryService>('EclipsesImageLibraryService');
