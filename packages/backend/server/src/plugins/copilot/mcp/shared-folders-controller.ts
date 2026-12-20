// EclipSes: shared folders between workspaces (see shared-folders.ts). The
// app lists the links of the open workspace (sync icon on the folder), the
// workspaces a folder can be shared with, and creates or stops a link.
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';

import { CurrentUser } from '../../../core/auth';
import { PermissionAccess } from '../../../core/permission';
import { Models } from '../../../models';
import { EclipsesSharedFolders, SharedFolderLink } from './shared-folders';

@Controller('/api/workspaces/:workspaceId/eclipses/shared-folders')
export class EclipsesSharedFoldersController {
  constructor(
    private readonly ac: PermissionAccess,
    private readonly models: Models,
    private readonly shared: EclipsesSharedFolders
  ) {}

  private async view(link: SharedFolderLink, workspaceId: string) {
    const source = link.sourceWorkspaceId === workspaceId;
    const partnerId = source ? link.targetWorkspaceId : link.sourceWorkspaceId;
    return {
      id: link.id,
      folderId: link.folderId,
      role: source ? 'source' : 'target',
      partner: {
        id: partnerId,
        name: await this.shared.workspaceName(partnerId),
      },
    };
  }

  private async canManage(userId: string, workspaceId: string) {
    return this.ac
      .user(userId)
      .workspace(workspaceId)
      .can('Workspace.Settings.Update');
  }

  @Get('/')
  @Header('cache-control', 'no-store')
  async list(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string
  ) {
    await this.ac.user(user.id).workspace(workspaceId).assert('Workspace.Read');
    const links = await this.shared.linksOf(workspaceId);
    return {
      links: await Promise.all(links.map(l => this.view(l, workspaceId))),
    };
  }

  @Get('/partners')
  @Header('cache-control', 'no-store')
  async partners(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string
  ) {
    await this.ac
      .user(user.id)
      .workspace(workspaceId)
      .assert('Workspace.Settings.Update');
    const ids = await this.models.workspaceUser.getUserWorkspaceIds(user.id);
    const workspaces: { id: string; name: string }[] = [];
    for (const id of ids) {
      if (id === workspaceId) continue;
      if (!(await this.canManage(user.id, id))) continue;
      workspaces.push({ id, name: await this.shared.workspaceName(id) });
    }
    workspaces.sort((a, b) => a.name.localeCompare(b.name));
    return { workspaces };
  }

  @Post('/')
  async create(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { folderId?: string; targetWorkspaceId?: string }
  ) {
    const folderId = String(body?.folderId ?? '');
    const targetWorkspaceId = String(body?.targetWorkspaceId ?? '');
    if (!folderId || !targetWorkspaceId) {
      throw new BadRequestException({
        message: 'Pasta e workspace são obrigatórios',
      });
    }
    await this.ac
      .user(user.id)
      .workspace(workspaceId)
      .assert('Workspace.Settings.Update');
    await this.ac
      .user(user.id)
      .workspace(targetWorkspaceId)
      .assert('Workspace.Settings.Update');
    try {
      const link = await this.shared.create(
        workspaceId,
        folderId,
        targetWorkspaceId,
        user.id
      );
      return { link: await this.view(link, workspaceId) };
    } catch (error) {
      throw new BadRequestException({ message: (error as Error).message });
    }
  }

  @Delete('/:linkId')
  async remove(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string,
    @Param('linkId') linkId: string
  ) {
    const link = await this.shared.getLink(linkId);
    if (
      !link ||
      (link.sourceWorkspaceId !== workspaceId &&
        link.targetWorkspaceId !== workspaceId)
    ) {
      throw new NotFoundException({ message: 'Sincronização não encontrada' });
    }
    await this.ac
      .user(user.id)
      .workspace(workspaceId)
      .assert('Workspace.Settings.Update');
    await this.shared.remove(linkId);
    return { ok: true };
  }
}
