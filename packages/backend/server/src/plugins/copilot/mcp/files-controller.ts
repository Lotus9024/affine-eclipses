// EclipSes: public secret links of the media library. Anyone with the link can
// read the file (that is what embeds need); the link cannot be guessed because
// it carries the random row ID, and deleting the file revokes it.
import { Controller, Get, Logger, Param, Res } from '@nestjs/common';
import type { Response } from 'express';

import { Public } from '../../../core/auth';
import { WorkspaceBlobStorage } from '../../../core/storage';
import { MEDIA_LIBRARY_TABLE, type MediaLibraryRow } from './media-library';
import { tableRow, WorkspaceMcpData } from './workspace-data';

const CACHE_MS = 60_000;
const ID_PATTERN = /^[\w-]{16,64}$/;

@Controller('/api/files')
export class EclipsesFilesController {
  private readonly logger = new Logger(EclipsesFilesController.name);
  private readonly cache = new Map<
    string,
    { row: MediaLibraryRow | null; at: number }
  >();

  constructor(
    private readonly data: WorkspaceMcpData,
    private readonly blobs: WorkspaceBlobStorage
  ) {}

  private async findRow(workspaceId: string, id: string) {
    const cacheKey = `${workspaceId}/${id}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.row;
    this.cache.delete(cacheKey);
    const doc = await this.data.load(
      workspaceId,
      this.data.tableDocId(workspaceId, MEDIA_LIBRARY_TABLE)
    );
    const row = doc ? (tableRow(doc, id) as MediaLibraryRow | null) : null;
    const valid = row && typeof row.key === 'string' ? row : null;
    // only hits are cached: a file added a moment ago must not stay missing
    if (valid) {
      if (this.cache.size > 2000) this.cache.clear();
      this.cache.set(cacheKey, { row: valid, at: Date.now() });
    }
    return valid;
  }

  @Public()
  @Get(['/:workspaceId/:id', '/:workspaceId/:id/:name'])
  async file(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Res() res: Response
  ): Promise<unknown> {
    // never let a CDN keep a 404 (the file may exist a moment later)
    const notFound = () =>
      res
        .status(404)
        .setHeader('cache-control', 'no-store')
        .send('Arquivo não encontrado');
    if (!ID_PATTERN.test(id) || !/^[\w-]{1,64}$/.test(workspaceId)) {
      return notFound();
    }
    try {
      const row = await this.findRow(workspaceId, id);
      if (!row) return notFound();
      const { body, metadata } = await this.blobs.get(workspaceId, row.key);
      if (!body) return notFound();
      const type =
        row.type || metadata?.contentType || 'application/octet-stream';
      // never let a stored HTML/SVG run scripts on our domain
      const safe = /^(image\/(?!svg)|video\/|audio\/|application\/pdf)/.test(
        type
      );
      res.setHeader('content-type', safe ? type : 'application/octet-stream');
      if (metadata?.contentLength) {
        res.setHeader('content-length', metadata.contentLength);
      }
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('cache-control', 'public, max-age=86400');
      res.setHeader(
        'content-disposition',
        `${safe ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name || 'arquivo')}`
      );
      body.pipe(res);
      return undefined;
    } catch (error) {
      this.logger.error(`failed to serve file ${workspaceId}/${id}`, error);
      if (!res.headersSent) return notFound();
      return undefined;
    }
  }
}
