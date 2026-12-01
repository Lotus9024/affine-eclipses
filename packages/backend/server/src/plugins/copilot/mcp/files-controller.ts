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

  // One shared load of the library doc: a page with many images asks for
  // dozens of files at once, and parallel loads of the same doc fail in Postgres
  // ("Too many concurrent writings"), which turned into random 404s.
  private library?: {
    workspaceId: string;
    doc: Awaited<ReturnType<WorkspaceMcpData['load']>>;
    at: number;
  };
  private readonly loading = new Map<
    string,
    Promise<Awaited<ReturnType<WorkspaceMcpData['load']>>>
  >();

  private loadLibrary(workspaceId: string, maxAgeMs: number) {
    const lib = this.library;
    if (
      lib &&
      lib.workspaceId === workspaceId &&
      Date.now() - lib.at < maxAgeMs
    ) {
      return Promise.resolve(lib.doc);
    }
    const pending = this.loading.get(workspaceId);
    if (pending) return pending;
    const load = (async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const doc = await this.data.load(
            workspaceId,
            this.data.tableDocId(workspaceId, MEDIA_LIBRARY_TABLE)
          );
          this.library = { workspaceId, doc, at: Date.now() };
          return doc;
        } catch (error) {
          lastError = error;
          await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
        }
      }
      throw lastError;
    })().finally(() => this.loading.delete(workspaceId));
    this.loading.set(workspaceId, load);
    return load;
  }

  private async findRow(workspaceId: string, id: string) {
    const cacheKey = `${workspaceId}/${id}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.row;
    this.cache.delete(cacheKey);
    const pick = (doc: Awaited<ReturnType<WorkspaceMcpData['load']>>) => {
      const row = doc ? (tableRow(doc, id) as MediaLibraryRow | null) : null;
      return row && typeof row.key === 'string' ? row : null;
    };
    let valid = pick(await this.loadLibrary(workspaceId, CACHE_MS));
    // a file added a moment ago: read the library again (shared, at most every 2s)
    if (!valid) valid = pick(await this.loadLibrary(workspaceId, 2_000));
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
