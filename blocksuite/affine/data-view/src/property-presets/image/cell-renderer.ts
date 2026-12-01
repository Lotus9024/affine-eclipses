import {
  createPopup,
  menu,
  popMenu,
  popupTargetFromElement,
} from '@blocksuite/affine-components/context-menu';
import {
  type ImageLibraryService,
  ImageLibraryServiceIdentifier,
} from '@blocksuite/affine-shared/services';
import {
  AttachmentIcon,
  DeleteIcon,
  LinkIcon,
  OpenInNewIcon,
  UploadIcon,
} from '@blocksuite/icons/lit';
import { flip, offset, shift, size } from '@floating-ui/dom';
import { css, html, render } from 'lit';
import { state } from 'lit/decorators.js';

import { BaseCellRenderer } from '../../core/property/index.js';
import { createFromBaseCellRenderer } from '../../core/property/renderer.js';
import { createIcon } from '../../core/utils/uni-icon.js';
import { renderUniLit } from '../../core/utils/uni-component/index.js';
import { imagePropertyModelConfig } from './define.js';

// EclipSes: the column takes any file (images, videos, PDFs, zips...), like
// Notion's "Files & media". Images show a thumbnail, videos a preview frame,
// anything else a chip with the file name.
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
  // links without an extension (old image links) stay images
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

const normalizeLink = (text: string) => {
  const value = text.trim();
  if (!value) return null;
  if (/^(https?:|data:image\/|blob:)/i.test(value)) return value;
  if (value.startsWith('/')) return new URL(value, location.origin).href;
  if (/^[\w-]+(\.[\w-]+)+\//.test(value)) return `https://${value}`;
  return null;
};

export class ImageCell extends BaseCellRenderer<string, string> {
  static override styles = css`
    affine-database-image-cell {
      width: 100%;
      height: 100%;
      min-height: 28px;
      display: flex;
      align-items: center;
    }
    /* EclipSes: a readable thumbnail, like Notion */
    affine-database-image-cell img,
    affine-database-image-cell video {
      height: 28px;
      max-width: 100%;
      width: auto;
      object-fit: contain;
      border-radius: 4px;
    }
    affine-database-image-cell .file-cell-chip {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      max-width: 100%;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 13px;
      color: var(--affine-text-primary-color);
      background: var(--affine-hover-color);
    }
    affine-database-image-cell .file-cell-chip svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    affine-database-image-cell .file-cell-chip span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    affine-database-image-cell .image-cell-hint {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 13px;
      color: var(--affine-text-secondary-color);
      opacity: 0;
      transition: opacity 0.12s;
      white-space: nowrap;
      overflow: hidden;
      pointer-events: none;
    }
    affine-database-image-cell .image-cell-hint svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    affine-database-image-cell:hover .image-cell-hint,
    affine-database-image-cell .image-cell-hint.visible {
      opacity: 1;
    }
    affine-database-image-cell.drop-over {
      outline: 2px dashed var(--affine-primary-color);
      outline-offset: -2px;
      border-radius: 4px;
    }
  `;

  @state()
  private accessor _status: 'uploading' | 'failed' | null = null;

  private _closeMenu?: () => void;

  private _closePicker?: () => void;

  private get _library(): ImageLibraryService | null {
    return this.view.serviceGet(ImageLibraryServiceIdentifier);
  }

  private readonly _setValue = (url: string | null) => {
    this.valueSetImmediate(url ?? undefined);
  };

  private readonly _finishEditing = () => {
    if (this.isEditing$.value) {
      this.selectCurrentCell(false);
    }
  };

  private readonly _upload = (file: File) => {
    const library = this._library;
    if (!library) return;
    this._status = 'uploading';
    library
      .upload(file)
      .then(url => {
        if (!url) throw new Error('upload returned no url');
        this._status = null;
        this._setValue(url);
      })
      .catch(error => {
        console.error('image cell upload failed', error);
        this._status = 'failed';
        setTimeout(() => {
          if (this._status === 'failed') this._status = null;
        }, 3000);
      });
  };

  private readonly _chooseFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) this._upload(file);
    });
    input.click();
  };

  private readonly _openLibrary = () => {
    const library = this._library;
    if (!library) return;
    const wrapper = document.createElement('div');
    Object.assign(wrapper.style, {
      position: 'absolute',
      width: '360px',
      height: '380px',
      background: 'var(--affine-background-overlay-panel-color)',
      boxShadow: 'var(--affine-menu-shadow)',
      borderRadius: '8px',
      overflow: 'hidden',
    });
    const close = () => {
      this._closePicker?.();
      this._closePicker = undefined;
    };
    wrapper.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    render(
      renderUniLit(library.pickerComponent, {
        onSelect: (url: string) => {
          this._setValue(url);
          close();
        },
        onClose: close,
      }),
      wrapper
    );
    this._closePicker = createPopup(popupTargetFromElement(this), wrapper, {
      placement: 'bottom-start',
      middleware: [
        offset(4),
        flip(),
        size({
          padding: 8,
          apply: ({ availableHeight }) => {
            wrapper.style.height = `${Math.max(200, Math.min(380, availableHeight))}px`;
          },
        }),
        shift({ padding: 8 }),
      ],
      onClose: () => {
        this._closePicker = undefined;
        render(html``, wrapper);
      },
    });
  };

  private readonly _openMenu = () => {
    const library = this._library;
    const value = this.value;
    const handler = popMenu(popupTargetFromElement(this), {
      options: {
        onClose: () => {
          this._closeMenu = undefined;
          this._finishEditing();
        },
        items: [
          menu.group({
            items: [
              menu.action({
                name: 'Enviar do computador',
                prefix: UploadIcon(),
                hide: () => !library,
                select: () => this._chooseFile(),
              }),
              menu.action({
                name: 'Da biblioteca',
                prefix: AttachmentIcon(),
                hide: () => !library,
                select: () => {
                  // after the menu closes, so its modal doesn't eat the clicks
                  requestAnimationFrame(this._openLibrary);
                },
              }),
            ],
          }),
          menu.input({
            prefix: LinkIcon({ width: '20px', height: '20px' }),
            placeholder: 'Colar link do arquivo e Enter',
            initialValue: value?.startsWith('data:') ? '' : (value ?? ''),
            disableAutoFocus: true,
            onComplete: text => {
              const url = normalizeLink(text);
              if (text.trim() && !url) return;
              this._setValue(url);
              this._closeMenu?.();
            },
          }),
          menu.group({
            items: value
              ? [
                  menu.action({
                    name: 'Ver',
                    prefix: OpenInNewIcon(),
                    select: () => {
                      window.open(value, '_blank', 'noopener');
                    },
                  }),
                  menu.action({
                    name: 'Remover',
                    prefix: DeleteIcon(),
                    class: { 'delete-item': true },
                    select: () => this._setValue(null),
                  }),
                ]
              : [],
          }),
        ],
      },
    });
    this._closeMenu = () => handler.close();
  };

  override beforeEnterEditMode() {
    return !this.readonly;
  }

  override afterEnterEditingMode() {
    if (!this._closeMenu) {
      this._openMenu();
    }
  }

  override beforeExitEditingMode() {
    const close = this._closeMenu;
    this._closeMenu = undefined;
    close?.();
  }

  override onPaste(e: ClipboardEvent) {
    const file = e.clipboardData?.files?.[0];
    if (file && this._library) {
      e.preventDefault();
      this._upload(file);
    }
  }

  override connectedCallback() {
    super.connectedCallback();
    const hasImage = (e: DragEvent) =>
      !this.readonly &&
      !!this._library &&
      Array.from(e.dataTransfer?.items ?? []).some(
        item => item.kind === 'file'
      );
    this._disposables.addFromEvent(this, 'dragover', (e: DragEvent) => {
      if (!hasImage(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.classList.add('drop-over');
    });
    this._disposables.addFromEvent(this, 'dragleave', () => {
      this.classList.remove('drop-over');
    });
    this._disposables.addFromEvent(this, 'drop', (e: DragEvent) => {
      this.classList.remove('drop-over');
      if (!hasImage(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer?.files?.[0];
      if (file) this._upload(file);
    });
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this._closePicker?.();
  }

  override render() {
    if (this._status) {
      return html`<div class="image-cell-hint visible">
        ${this._status === 'uploading' ? 'Enviando…' : 'Não deu para enviar'}
      </div>`;
    }
    if (this.value) {
      const kind = fileKind(this.value);
      if (kind === 'video') {
        return html`<video
          src=${this.value}
          preload="metadata"
          muted
          playsinline
        ></video>`;
      }
      if (kind === 'file') {
        const name = fileName(this.value);
        return html`<div class="file-cell-chip" title=${name}>
          ${AttachmentIcon()}<span>${name}</span>
        </div>`;
      }
      return html`<img src=${this.value} loading="lazy" alt="" />`;
    }
    // EclipSes: empty cell shows nothing, just a hint on hover/edit
    if (this.readonly) return html``;
    return html`<div
      class="image-cell-hint ${this.isEditing$.value ? 'visible' : ''}"
    >
      ${AttachmentIcon()} Adicionar arquivo
    </div>`;
  }
}

export const imagePropertyConfig = imagePropertyModelConfig.createPropertyMeta({
  icon: createIcon('ImageIcon'),
  cellRenderer: {
    view: createFromBaseCellRenderer(ImageCell),
  },
});
