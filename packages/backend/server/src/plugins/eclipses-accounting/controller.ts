// EclipSes: rotas da contabilidade geral. Só o dono (papel `owner`, não admin) do workspace privado
// configurado em ECLIPSES_ACCOUNTING_WORKSPACE_ID usa estas rotas; qualquer outro recebe 403.
import {
  Body,
  Controller,
  Get,
  Header,
  Logger,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { Response } from 'express';

import { ActionForbidden } from '../../base';
import { CurrentUser } from '../../core/auth';
import { PermissionAccess } from '../../core/permission';
import type { TransactionKind } from './emitter-client';
import { COMPANIES, type Company, isMonth } from './plan';
import { EclipsesAccountingRuntime } from './runtime';
import { AccountingError, EclipsesAccountingService } from './service';

const KINDS: readonly TransactionKind[] = [
  'TRADE',
  'DEPOSIT',
  'PAYOUT',
  'SUBSCRIPTION',
  'REFUND',
  'PARTNER_WITHDRAWAL',
  'EXPENSE',
  'OTHER',
];
const NOTE_STATUS = new Set([
  'PENDING',
  'SUBMITTING',
  'AMBIGUOUS',
  'ISSUED',
  'FAILED',
  'CANCELLED',
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isoOrUndefined(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

@Controller('/api/workspaces/:workspaceId/eclipses/accounting')
export class EclipsesAccountingController {
  private readonly logger = new Logger(EclipsesAccountingController.name);

  constructor(
    private readonly ac: PermissionAccess,
    private readonly db: PrismaClient,
    private readonly runtime: EclipsesAccountingRuntime,
    private readonly service: EclipsesAccountingService
  ) {}

  private async assertOwner(user: CurrentUser, workspaceId: string) {
    const allowed = this.runtime.workspaceId;
    if (!allowed || allowed !== workspaceId) throw new ActionForbidden();
    await this.ac.user(user.id).workspace(workspaceId).assert('Workspace.Read');
    const member = await this.db.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, state: 'active' },
      select: { role: true },
    });
    if (member?.role !== 'owner') throw new ActionForbidden();
  }

  /** Executa e traduz `AccountingError` para `{ error, message }` com o status certo. */
  private async run<T>(res: Response, fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AccountingError) {
        res.status(error.status);
        return { error: error.code, message: error.message, ...error.extra };
      }
      throw error;
    }
  }

  private send(
    res: Response,
    file: { filename: string; data: Buffer },
    type: string
  ) {
    res.setHeader('content-type', type);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader(
      'content-disposition',
      `attachment; filename="${file.filename.replace(/[^\w.-]/g, '_')}"`
    );
    res.send(file.data);
  }

  @Get('/overview')
  @Header('cache-control', 'no-store')
  async overview(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string
  ) {
    await this.assertOwner(user, workspaceId);
    return this.service.overview();
  }

  @Get('/transactions')
  @Header('cache-control', 'no-store')
  async transactions(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Query() query: Record<string, string | undefined>,
    @Res({ passthrough: true }) res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    const companies = (query.company ?? '')
      .split(',')
      .map(value => value.trim().toUpperCase())
      .filter((value): value is Company =>
        (COMPANIES as readonly string[]).includes(value)
      );
    const kind = (query.kind ?? '').toUpperCase();
    return this.run(res, () =>
      this.service.transactions({
        companies: companies.length ? companies : [...COMPANIES],
        kind: (KINDS as readonly string[]).includes(kind) ? kind : undefined,
        from: isoOrUndefined(query.from),
        to: isoOrUndefined(query.to),
        limit: clampInt(query.limit, 1, 200, 50),
        cursor: query.cursor || undefined,
      })
    );
  }

  @Post('/notes/preview')
  @Header('cache-control', 'no-store')
  async preview(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { month?: unknown },
    @Res({ passthrough: true }) res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    return this.run(res, () =>
      this.service.preview({
        workspaceId,
        userId: user.id,
        month: body?.month,
      })
    );
  }

  @Get('/notes/requests/current')
  @Header('cache-control', 'no-store')
  async currentRequest(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string
  ) {
    await this.assertOwner(user, workspaceId);
    return this.service.currentRequest();
  }

  @Get('/notes/requests/:requestId')
  @Header('cache-control', 'no-store')
  async requestStatus(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('requestId') requestId: string,
    @Res({ passthrough: true }) res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    return this.run(res, async () => {
      if (!UUID.test(requestId))
        throw new AccountingError('NOT_FOUND', 'Pedido não encontrado.', 404);
      return this.service.requestStatus(requestId);
    });
  }

  @Post('/notes/requests/:requestId/confirm')
  @Header('cache-control', 'no-store')
  async confirm(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('requestId') requestId: string,
    @Res({ passthrough: true }) res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    return this.run(res, async () => {
      if (!UUID.test(requestId))
        throw new AccountingError('NOT_FOUND', 'Pedido não encontrado.', 404);
      return this.service.confirm(requestId, user.id);
    });
  }

  @Post('/notes/requests/:requestId/cancel')
  @Header('cache-control', 'no-store')
  async cancel(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('requestId') requestId: string,
    @Res({ passthrough: true }) res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    return this.run(res, async () => {
      if (!UUID.test(requestId))
        throw new AccountingError('NOT_FOUND', 'Pedido não encontrado.', 404);
      return this.service.cancel(requestId, user.id);
    });
  }

  @Get('/notes')
  @Header('cache-control', 'no-store')
  async notes(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Query() query: Record<string, string | undefined>
  ) {
    await this.assertOwner(user, workspaceId);
    const status = (query.status ?? '').toUpperCase();
    return this.service.listNotes({
      month: isMonth(query.month) ? query.month : undefined,
      status: NOTE_STATUS.has(status) ? status : undefined,
      limit: clampInt(query.limit, 1, 200, 50),
      offset: clampInt(query.offset, 0, 1_000_000, 0),
    });
  }

  @Get('/withdrawals/pdf')
  async withdrawalsPdf(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Query('month') month: string,
    @Res() res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    const result = await this.run(res, () =>
      this.service.withdrawalsPdf(month)
    );
    if ('error' in result) return res.json(result);
    this.logger.log(`withdrawals pdf ${month} downloaded by ${user.id}`);
    return this.send(res, result, 'application/pdf');
  }

  // antes de `/notes/:noteId/xml` para `xml` não virar um id
  @Get('/notes/xml')
  async monthZip(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Query('month') month: string,
    @Res() res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    const result = await this.run(res, () => this.service.monthZip(month));
    if ('error' in result) return res.json(result);
    this.logger.log(`month zip ${month} downloaded by ${user.id}`);
    return this.send(res, result, 'application/zip');
  }

  @Get('/notes/:noteId/xml')
  async noteXml(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('noteId') noteId: string,
    @Res() res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    const result = await this.run(res, async () => {
      if (!UUID.test(noteId))
        throw new AccountingError('NOT_FOUND', 'Nota não encontrada.', 404);
      return this.service.noteXml(noteId);
    });
    if ('error' in result) return res.json(result);
    this.logger.log(`note ${noteId} xml downloaded by ${user.id}`);
    return this.send(res, result, 'application/xml; charset=utf-8');
  }

  @Get('/notes/:noteId/pdf')
  async notePdf(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('noteId') noteId: string,
    @Res() res: Response
  ) {
    await this.assertOwner(user, workspaceId);
    const result = await this.run(res, async () => {
      if (!UUID.test(noteId))
        throw new AccountingError('NOT_FOUND', 'Nota não encontrada.', 404);
      return this.service.notePdf(noteId);
    });
    if ('error' in result) return res.json(result);
    this.logger.log(`note ${noteId} pdf downloaded by ${user.id}`);
    return this.send(res, result, 'application/pdf');
  }
}
