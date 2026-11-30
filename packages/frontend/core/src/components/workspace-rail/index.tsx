import { Tooltip } from '@affine/component';
import { useNavigateHelper } from '@affine/core/components/hooks/use-navigate-helper';
import { useWorkspaceInfo } from '@affine/core/components/hooks/use-workspace-info';
import { WorkspaceAvatar } from '@affine/core/components/workspace-avatar';
import { AppSidebarService } from '@affine/core/modules/app-sidebar';
import { GlobalContextService } from '@affine/core/modules/global-context';
import {
  type WorkspaceMetadata,
  WorkspacesService,
} from '@affine/core/modules/workspace';
import { useLiveData, useService } from '@toeverything/infra';
import { useCallback, useEffect } from 'react';

import * as styles from './index.css';

/**
 * EclipSes: order of the brand workspaces in the rail. Workspaces with other
 * names come after these, in the order the server lists them.
 */
const BRAND_ORDER = [
  'eclipses',
  'eclipsebuxx',
  'eclipse mm',
  'eclipse pay',
  'eclipse trades',
];

const rankOf = (name: string) => {
  const index = BRAND_ORDER.indexOf(name.trim().toLowerCase());
  return index === -1 ? BRAND_ORDER.length : index;
};

const RailItem = ({
  meta,
  active,
  onSelect,
}: {
  meta: WorkspaceMetadata;
  active: boolean;
  onSelect: (meta: WorkspaceMetadata) => void;
}) => {
  const name = useWorkspaceInfo(meta)?.name ?? '';
  const handleClick = useCallback(() => onSelect(meta), [meta, onSelect]);

  return (
    <Tooltip content={name || 'Workspace'} side="right">
      <button
        type="button"
        className={styles.item}
        style={{ order: rankOf(name) }}
        data-active={active}
        data-testid="workspace-rail-item"
        aria-label={name || 'Workspace'}
        aria-current={active ? 'true' : undefined}
        onClick={handleClick}
      >
        <WorkspaceAvatar
          meta={meta}
          size={36}
          rounded={9}
          name={name}
          colorfulFallback
        />
      </button>
    </Tooltip>
  );
};

/**
 * EclipSes: a narrow rail on the far left with one logo per workspace.
 * Clicking a logo switches to that workspace.
 */
export const WorkspaceRail = () => {
  const workspacesService = useService(WorkspacesService);
  const globalContextService = useService(GlobalContextService);
  const workspaces = useLiveData(workspacesService.list.workspaces$);
  const currentWorkspaceId = useLiveData(
    globalContextService.globalContext.workspaceId.$
  );
  const { jumpToPage } = useNavigateHelper();
  const sidebar = useService(AppSidebarService).sidebar;
  const sidebarOpen = useLiveData(sidebar.open$);
  const smallScreen = useLiveData(sidebar.smallScreenMode$);

  useEffect(() => {
    workspacesService.list.revalidate();
  }, [workspacesService]);

  const handleSelect = useCallback(
    (meta: WorkspaceMetadata) => {
      if (meta.id !== currentWorkspaceId) {
        jumpToPage(meta.id, 'all');
      }
    },
    [currentWorkspaceId, jumpToPage]
  );

  // The rail belongs to the sidebar: it hides when the sidebar is collapsed
  // and on small screens, where the sidebar floats over the page.
  if (!sidebarOpen || smallScreen) {
    return null;
  }

  return (
    <nav
      className={styles.rail}
      aria-label="Workspaces"
      data-testid="workspace-rail"
    >
      {workspaces.map(meta => (
        <RailItem
          key={meta.id}
          meta={meta}
          active={meta.id === currentWorkspaceId}
          onSelect={handleSelect}
        />
      ))}
    </nav>
  );
};

export { content as workspaceRailContent } from './index.css';
