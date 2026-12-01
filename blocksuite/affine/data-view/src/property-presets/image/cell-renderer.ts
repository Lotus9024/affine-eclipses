import { css, html } from 'lit';

import { BaseCellRenderer } from '../../core/property/index.js';
import { createFromBaseCellRenderer } from '../../core/property/renderer.js';
import { createIcon } from '../../core/utils/uni-icon.js';
import { imagePropertyModelConfig } from './define.js';

export class ImageCell extends BaseCellRenderer<string, string> {
  static override styles = css`
    affine-database-image-cell {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
    }
    /* EclipSes: a readable thumbnail, like Notion */
    affine-database-image-cell img {
      height: 28px;
      max-width: 100%;
      width: auto;
      object-fit: contain;
      border-radius: 4px;
    }
  `;

  override render() {
    // EclipSes: empty cell shows nothing (no broken image icon)
    if (!this.value) return html``;
    return html`<img src=${this.value} loading="lazy" alt="" />`;
  }
}

export const imagePropertyConfig = imagePropertyModelConfig.createPropertyMeta({
  icon: createIcon('ImageIcon'),
  cellRenderer: {
    view: createFromBaseCellRenderer(ImageCell),
  },
});
