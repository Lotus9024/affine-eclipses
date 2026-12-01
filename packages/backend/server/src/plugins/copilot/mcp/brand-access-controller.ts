// EclipSes: the pages of the workspace the signed-in user cannot read (brand
// pages of another team), so the app leaves them out of the sidebar, the
// docs list and the search.
import { Controller, Get, Header, Param } from '@nestjs/common';

import { CurrentUser } from '../../../core/auth';
import { PermissionAccess } from '../../../core/permission';
import { EclipsesBrandAccess } from './brand-access';

@Controller('/api/workspaces/:workspaceId/eclipses')
export class EclipsesBrandAccessController {
  constructor(
    private readonly ac: PermissionAccess,
    private readonly brandAccess: EclipsesBrandAccess
  ) {}

  @Get('/hidden-docs')
  @Header('cache-control', 'no-store')
  async hiddenDocs(
    @CurrentUser() user: CurrentUser,
    @Param('workspaceId') workspaceId: string
  ) {
    await this.ac.user(user.id).workspace(workspaceId).assert('Workspace.Read');
    return {
      docIds: await this.brandAccess.hiddenDocIds(workspaceId, user.id),
    };
  }
}
