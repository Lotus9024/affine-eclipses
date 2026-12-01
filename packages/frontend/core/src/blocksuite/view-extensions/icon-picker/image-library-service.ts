import { uniReactRoot } from '@affine/component';
import { getActiveMediaLibrary } from '@affine/core/components/eclipses/media-library-provider';
import { LibraryImagePicker } from '@affine/core/components/eclipses/library-image-picker';
import {
  type ImageLibraryService,
  ImageLibraryServiceIdentifier,
} from '@blocksuite/affine/shared/services';
import { type ExtensionType } from '@blocksuite/affine/store';
import type { Container } from '@blocksuite/global/di';

// EclipSes: one picker component for the whole app (it reads the library
// from the React context where uniReactRoot is mounted).
const imageLibraryService: ImageLibraryService = {
  pickerComponent: uniReactRoot.createUniComponent(LibraryImagePicker),
  upload: async file => {
    const library = getActiveMediaLibrary();
    if (!library) return null;
    const item = await library.add(file);
    return item?.url ?? null;
  },
};

/** Makes the "Arquivos" media library available to blocksuite (image column). */
export function patchImageLibraryService(): ExtensionType {
  return {
    setup: (di: Container) => {
      di.override(ImageLibraryServiceIdentifier, () => imageLibraryService);
    },
  };
}
