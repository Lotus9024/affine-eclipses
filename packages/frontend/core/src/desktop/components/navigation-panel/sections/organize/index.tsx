import {
  type DropTargetDropEvent,
  type DropTargetOptions,
  IconButton,
  toast,
} from '@affine/component';
import { folderHidden$ } from '@affine/core/components/eclipses/folder-hidden';
import {
  sidebarEditMode$,
  type TopFolder,
  useSidebarDividers,
  visibleTopItems,
} from '@affine/core/components/eclipses/sidebar-config/dividers';
import {
  SidebarAddDivider,
  SidebarDivider,
  SidebarEditActionProvider,
  SidebarEditBar,
} from '@affine/core/components/eclipses/sidebar-config/sidebar-config';
import { DocsService } from '@affine/core/modules/doc';
import { NavigationPanelService } from '@affine/core/modules/navigation-panel';
import {
  type FolderNode,
  OrganizeService,
} from '@affine/core/modules/organize';
import type { AffineDNDData } from '@affine/core/types/dnd';
import { useI18n } from '@affine/i18n';
import { track } from '@affine/track';
import { AddOrganizeIcon } from '@blocksuite/icons/rc';
import { LiveData, useLiveData, useServices } from '@toeverything/infra';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { CollapsibleSection } from '../../layouts/collapsible-section';
import { NavigationPanelFolderNode } from '../../nodes/folder';
import { NavigationPanelTreeRoot } from '../../tree';
import { organizeChildrenDropEffect } from './dnd';
import { RootEmpty } from './empty';

export const NavigationPanelOrganize = () => {
  const { organizeService, navigationPanelService, docsService } = useServices({
    OrganizeService,
    NavigationPanelService,
    DocsService,
  });
  const path = useMemo(() => ['organize'], []);
  const collapsed = useLiveData(navigationPanelService.collapsed$(path));
  const [newFolderId, setNewFolderId] = useState<string | null>(null);
  const t = useI18n();

  const folderTree = organizeService.folderTree;
  const rootFolder = folderTree.rootFolder;

  const folders = useLiveData(rootFolder.sortedChildren$);
  const isLoading = useLiveData(folderTree.isLoading$);

  // EclipSes: the top folders with the lines between them; the lines can be
  // added, moved and deleted in the configuration mode (Others > Sidebar)
  const editing = useLiveData(sidebarEditMode$);
  const topFolders = useLiveData(
    useMemo(
      () =>
        LiveData.computed(get =>
          get(rootFolder.sortedChildren$).map((node): TopFolder => ({
            id: node.id as string,
            index: get(node.index$),
            hidden: get(folderHidden$(node, docsService)),
          }))
        ),
      [docsService, rootFolder]
    )
  );
  const dividers = useSidebarDividers(topFolders);
  const items = useMemo(
    () => (editing ? dividers.items : visibleTopItems(dividers.items)),
    [dividers.items, editing]
  );
  const folderById = useMemo(
    () => new Map(folders.map(folder => [folder.id as string, folder])),
    [folders]
  );
  useEffect(() => {
    if (editing) navigationPanelService.setCollapsed(path, false);
  }, [editing, navigationPanelService, path]);
  useEffect(() => () => sidebarEditMode$.next(false), []);

  const handleCreateFolder = useCallback(() => {
    const newFolderId = rootFolder.createFolder(
      'New Folder',
      rootFolder.indexAt('before')
    );
    track.$.navigationPanel.organize.createOrganizeItem({ type: 'folder' });
    setNewFolderId(newFolderId);
    navigationPanelService.setCollapsed(path, false);
    return newFolderId;
  }, [navigationPanelService, path, rootFolder]);

  const handleOnChildrenDrop = useCallback(
    (data: DropTargetDropEvent<AffineDNDData>, node?: FolderNode) => {
      if (!node || !node.id) {
        return; // never happens
      }
      if (
        data.treeInstruction?.type === 'reorder-above' ||
        data.treeInstruction?.type === 'reorder-below'
      ) {
        const at =
          data.treeInstruction?.type === 'reorder-below' ? 'after' : 'before';
        if (data.source.data.entity?.type === 'folder') {
          rootFolder.moveHere(
            data.source.data.entity.id,
            // EclipSes: next to the folder, on the same side of the lines
            dividers.indexAt(at, node.id) ?? rootFolder.indexAt(at, node.id)
          );
          track.$.navigationPanel.organize.moveOrganizeItem({ type: 'folder' });
        } else {
          toast(t['com.affine.rootAppSidebar.organize.root-folder-only']());
        }
      } else {
        return; // not supported
      }
    },
    [dividers, rootFolder, t]
  );

  const createFolderAndDrop = useCallback(
    (data: DropTargetDropEvent<AffineDNDData>) => {
      const newFolderId = handleCreateFolder();
      setNewFolderId(null);
      const newFolder$ = folderTree.folderNode$(newFolderId);

      const entity = data.source.data.entity;
      if (!entity) return;
      const { type, id } = entity;
      if (type !== 'doc' && type !== 'tag' && type !== 'collection') return;

      const folder = newFolder$.value;
      if (!folder) return;
      folder.createLink(type, id, folder.indexAt('after'));
    },
    [folderTree, handleCreateFolder]
  );

  const handleChildrenCanDrop = useMemo<
    DropTargetOptions<AffineDNDData>['canDrop']
  >(() => args => args.source.data.entity?.type === 'folder', []);

  useEffect(() => {
    if (collapsed) setNewFolderId(null); // reset new folder id to clear the renaming state
  }, [collapsed]);

  return (
    <CollapsibleSection
      path={path}
      title={t['com.affine.rootAppSidebar.organize']()}
      actions={
        <IconButton
          data-testid="navigation-panel-bar-add-organize-button"
          onClick={handleCreateFolder}
          size="16"
          tooltip={t[
            'com.affine.rootAppSidebar.explorer.organize-section-add-tooltip'
          ]()}
        >
          <AddOrganizeIcon />
        </IconButton>
      }
    >
      <NavigationPanelTreeRoot
        placeholder={
          <RootEmpty
            onClickCreate={handleCreateFolder}
            isLoading={isLoading}
            onDrop={createFolderAndDrop}
          />
        }
      >
        {editing ? <SidebarEditBar /> : null}
        {items.map((item, index) => {
          if (item.kind === 'divider') {
            return (
              <SidebarDivider
                key={item.id}
                editing={!!editing}
                canUp={index > 0}
                canDown={index < items.length - 1}
                onMove={direction => dividers.moveDivider(item.id, direction)}
                onDelete={() => dividers.removeDivider(item.id)}
              />
            );
          }
          const child = folderById.get(item.id);
          if (!child) return null;
          return (
            <SidebarEditActionProvider key={child.id} node={child}>
              <NavigationPanelFolderNode
                nodeId={child.id as string}
                defaultRenaming={child.id === newFolderId}
                onDrop={handleOnChildrenDrop}
                dropEffect={organizeChildrenDropEffect}
                canDrop={handleChildrenCanDrop}
                location={{
                  at: 'navigation-panel:organize:folder-node',
                  nodeId: child.id as string,
                }}
                parentPath={path}
              />
            </SidebarEditActionProvider>
          );
        })}
        {editing ? <SidebarAddDivider onAdd={dividers.addDivider} /> : null}
      </NavigationPanelTreeRoot>
    </CollapsibleSection>
  );
};
