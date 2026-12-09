import { Tooltip } from '@affine/component';
import { useWorkspaceInfo } from '@affine/core/components/hooks/use-workspace-info';
import { WorkspaceAvatar } from '@affine/core/components/workspace-avatar';
import { AppSidebarService } from '@affine/core/modules/app-sidebar';
import { GlobalContextService } from '@affine/core/modules/global-context';
import {
  type WorkspaceMetadata,
  WorkspacesService,
} from '@affine/core/modules/workspace';
import { useLiveData, useService } from '@toeverything/infra';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';

import * as styles from './index.css';
import {
  pruneWarmWorkspaces,
  waitWorkspaceReady,
  warmWorkspace,
} from './warm-workspaces';

/** EclipSes: last page open in each workspace, to come back to it. */
const LAST_PATH_KEY = 'eclipses:last-path:';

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
  pending,
  onSelect,
  onWarm,
}: {
  meta: WorkspaceMetadata;
  active: boolean;
  pending: boolean;
  onSelect: (meta: WorkspaceMetadata) => void;
  onWarm: (meta: WorkspaceMetadata) => void;
}) => {
  const name = useWorkspaceInfo(meta)?.name ?? '';
  const handleClick = useCallback(() => onSelect(meta), [meta, onSelect]);
  const handleWarm = useCallback(() => onWarm(meta), [meta, onWarm]);

  return (
    <Tooltip content={name || 'Workspace'} side="right">
      <button
        type="button"
        className={styles.item}
        style={{ order: rankOf(name) }}
        data-active={active}
        data-pending={pending}
        data-testid="workspace-rail-item"
        aria-label={name || 'Workspace'}
        aria-current={active ? 'true' : undefined}
        onClick={handleClick}
        onPointerEnter={handleWarm}
        onFocus={handleWarm}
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
  const navigate = useNavigate();
  const location = useLocation();
  const sidebar = useService(AppSidebarService).sidebar;
  const sidebarOpen = useLiveData(sidebar.open$);
  const smallScreen = useLiveData(sidebar.smallScreenMode$);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const requestedId = useRef<string | null>(null);

  useEffect(() => {
    workspacesService.list.revalidate();
  }, [workspacesService]);

  useEffect(() => {
    pruneWarmWorkspaces(workspaces.map(({ id }) => id));
  }, [workspaces]);

  // The switch is done once the workspace on screen is the one asked for.
  useEffect(() => {
    if (currentWorkspaceId && currentWorkspaceId === requestedId.current) {
      requestedId.current = null;
      setPendingId(null);
    }
  }, [currentWorkspaceId]);

  // Remember where we are in each workspace, to come back to it later. The
  // workspace comes from the address itself, which changes before the rest.
  useEffect(() => {
    const id = location.pathname.match(/^\/workspace\/([^/]+)\/./)?.[1];
    if (id) {
      sessionStorage.setItem(
        LAST_PATH_KEY + id,
        location.pathname + location.search
      );
    }
  }, [location.pathname, location.search]);

  const handleWarm = useCallback(
    (meta: WorkspaceMetadata) => {
      if (meta.id !== currentWorkspaceId) {
        warmWorkspace(workspacesService, meta);
      }
    },
    [currentWorkspaceId, workspacesService]
  );

  const handleSelect = useCallback(
    (meta: WorkspaceMetadata) => {
      if (meta.id === currentWorkspaceId) {
        requestedId.current = null;
        setPendingId(null);
        return;
      }
      requestedId.current = meta.id;
      setPendingId(meta.id);
      // Load the next workspace while the current page stays on screen,
      // then change pages in one smooth step.
      const workspace = warmWorkspace(workspacesService, meta);
      waitWorkspaceReady(workspace)
        .catch(() => {})
        .then(() => {
          if (requestedId.current !== meta.id) return;
          const saved = sessionStorage.getItem(LAST_PATH_KEY + meta.id);
          const target = saved?.startsWith(`/workspace/${meta.id}/`)
            ? saved
            : `/workspace/${meta.id}/all`;
          const go = () => flushSync(() => navigate(target));
          if (document.startViewTransition) {
            document.startViewTransition(go);
          } else {
            go();
          }
        });
    },
    [currentWorkspaceId, navigate, workspacesService]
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
          pending={meta.id === pendingId}
          onSelect={handleSelect}
          onWarm={handleWarm}
        />
      ))}
    </nav>
  );
};

export { content as workspaceRailContent } from './index.css';
