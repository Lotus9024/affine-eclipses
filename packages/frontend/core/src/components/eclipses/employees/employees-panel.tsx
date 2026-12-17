// EclipSes: panel of the brand's "Funcionários" page — register employees and
// show one block per employee (clock, hours, agenda, shift). EclipSes: the
// work folder (brand) is shown and chosen at the top (WorkFolderPicker).
import {
  Button,
  IconButton,
  IconType,
  MenuItem,
  MenuSeparator,
  notify,
  useConfirmModal,
} from '@affine/component';
import type { Employee } from '@affine/core/modules/db';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { DocsService } from '@affine/core/modules/doc';
import { ExplorerIconService } from '@affine/core/modules/explorer-icon/services/explorer-icon';
import { WorkbenchService } from '@affine/core/modules/workbench';
import {
  ArrowLeftSmallIcon,
  ArrowRightSmallIcon,
  DeleteIcon,
  EditIcon,
  OpenInNewIcon,
  PlusIcon,
} from '@blocksuite/icons/rc';
import {
  generateFractionalIndexingKeyBetween,
  useService,
} from '@toeverything/infra';
import { useCallback, useMemo, useState } from 'react';

import { useMediaLibrary } from '../use-media-library';
import { EmployeeBlock, useNow } from './employee-block';
import * as styles from './employee-block.css';
import {
  type EmployeeForm,
  EmployeesRegisterModal,
} from './employees-register-modal';
import { EMPTY } from './employees-shared';
import {
  cycleMonthsText,
  cycleRange,
  cycleRef,
  DEFAULT_CYCLE_START,
  DEFAULT_WORK_DAYS,
} from './model';
import { useEmployees, useSetPageKind, useViewer } from './use-employees';
import { useWorkFolder, WorkFolderPicker } from './work-folder';

/** Sidebar placement of a page: its link node and the brand (top folder) */
export const useSidebarPlace = () => {
  const dbService = useService(WorkspaceDBService);
  return useCallback(
    (docId: string) => {
      const folders = dbService.db.folders;
      const link = folders.find({ type: 'doc', data: docId })[0] ?? null;
      let brand: string | undefined;
      let current = link?.parentId ? folders.get(link.parentId) : null;
      const seen = new Set<string>();
      while (current && !seen.has(current.id)) {
        seen.add(current.id);
        if (current.type === 'folder') brand = current.data;
        current = current.parentId ? folders.get(current.parentId) : null;
      }
      return { link, brand };
    },
    [dbService]
  );
};

export const EmployeesPanel = ({ docId }: { docId: string }) => {
  const { employees, create, update } = useEmployees();
  const { isManager } = useViewer();
  const docsService = useService(DocsService);
  const explorerIcon = useService(ExplorerIconService);
  const workbench = useService(WorkbenchService).workbench;
  const dbService = useService(WorkspaceDBService);
  const setPageKind = useSetPageKind();
  const sidebarPlace = useSidebarPlace();
  const library = useMediaLibrary();
  const { openConfirmModal } = useConfirmModal();

  const [registering, setRegistering] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  // cycle shown in every block (hours, goal, Expediente): current or a past one
  const [cycleOffset, setCycleOffset] = useState(0);
  const now = useNow();

  // EclipSes: the brand is the page's work folder (live: follows a move)
  const { brand } = useWorkFolder(docId);

  /** EclipSes: the employees registered here get the new folder's brand */
  const moveEmployees = useCallback(
    (next: string) => {
      for (const employee of employees) {
        if (employee.listPageId === docId && employee.brand !== next) {
          update(employee.id, { brand: next });
        }
      }
    },
    [docId, employees, update]
  );

  const list = useMemo(() => {
    const own = employees.filter(e => e.listPageId === docId);
    if (own.length) return own;
    return brand ? employees.filter(e => e.brand === brand) : [];
  }, [brand, docId, employees]);

  const cycleText = useMemo(() => {
    const startDay = list[0]?.cycleStartDay ?? DEFAULT_CYCLE_START;
    const { start, end } = cycleRange(
      cycleRef(now, startDay, cycleOffset),
      startDay
    );
    return cycleMonthsText(start, end);
  }, [cycleOffset, list, now]);

  const keepPhoto = useCallback(
    (file: File) => {
      library
        .add(file, brand ?? '')
        .catch(err => console.error('media library', err));
    },
    [brand, library]
  );

  const setPageIcon = useCallback(
    (pageId: string, photo?: string | null) => {
      explorerIcon.setIcon({
        where: 'doc',
        id: pageId,
        icon: photo ? { type: IconType.Image, url: photo } : undefined,
      });
    },
    [explorerIcon]
  );

  const register = useCallback(
    (form: EmployeeForm) => {
      const place = sidebarPlace(docId);
      const employee = create({
        name: form.name,
        photo: form.photo,
        brand: place.brand,
        listPageId: docId,
        userId: form.userId,
        ai: form.ai || undefined,
        noClock: form.noClock || undefined,
        noAgenda: form.noAgenda || undefined,
        cycleStartDay: DEFAULT_CYCLE_START,
        workDays: [...DEFAULT_WORK_DAYS],
      });
      const record = docsService.createDoc({ title: form.name });
      if (form.photo) setPageIcon(record.id, form.photo);
      setPageKind(record.id, 'employee', employee.id);
      update(employee.id, { pageId: record.id });

      // sidebar: right after the "Funcionários" page, in the same folder
      const link = place.link;
      if (link?.parentId) {
        const siblings = dbService.db.folders
          .find({ parentId: link.parentId })
          .map(node => node.index)
          .sort();
        const next = siblings.find(index => index > link.index) ?? null;
        dbService.db.folders.create({
          parentId: link.parentId,
          type: 'doc',
          data: record.id,
          index: generateFractionalIndexingKeyBetween(link.index, next),
        });
      }
      notify.success({ title: `${form.name} cadastrado(a)` });
    },
    [
      create,
      dbService,
      docId,
      docsService,
      setPageIcon,
      setPageKind,
      sidebarPlace,
      update,
    ]
  );

  const saveEdit = useCallback(
    (form: EmployeeForm) => {
      if (!editing) return;
      update(editing.id, {
        name: form.name,
        photo: form.photo ?? EMPTY,
        ai: !!form.ai,
        noClock: !!form.noClock,
        noAgenda: !!form.noAgenda,
      });
      if (editing.pageId) {
        if (form.photo !== editing.photo) {
          setPageIcon(editing.pageId, form.photo);
        }
        if (form.name !== editing.name) {
          docsService
            .changeDocTitle(editing.pageId, form.name)
            .catch(err => console.error(err));
        }
      }
    },
    [docsService, editing, setPageIcon, update]
  );

  const remove = useCallback(
    (employee: Employee) => {
      openConfirmModal({
        title: `Remover ${employee.name}?`,
        description:
          'O funcionário sai da lista e para de bater ponto. A página dele continua no workspace.',
        cancelText: 'Cancelar',
        confirmText: 'Remover',
        confirmButtonOptions: { variant: 'error' },
        onConfirm: () => {
          update(employee.id, { archived: true });
        },
      });
    },
    [openConfirmModal, update]
  );

  const editInitial = useMemo<EmployeeForm | undefined>(
    () =>
      editing
        ? {
            name: editing.name,
            photo: editing.photo ?? undefined,
            ai: !!editing.ai,
            noClock: !!editing.noClock,
            noAgenda: !!editing.noAgenda,
          }
        : undefined,
    [editing]
  );

  return (
    <div className={styles.container}>
      <div className={styles.root} data-eclipses-employees-panel>
        <WorkFolderPicker
          docId={docId}
          onMoved={moveEmployees}
          movedNote="Os funcionários cadastrados aqui passam a ser desta pasta."
        />
        <div className={styles.toolbar}>
          {list.length ? (
            <div className={styles.cycleNav}>
              <IconButton
                size="24"
                icon={<ArrowLeftSmallIcon />}
                onClick={() => setCycleOffset(o => o - 1)}
                aria-label="Ciclo anterior"
              />
              <Button
                variant="plain"
                className={styles.cycleLabel}
                onClick={() => setCycleOffset(0)}
                tooltip={cycleOffset ? 'Voltar para o ciclo atual' : undefined}
              >
                Ciclo {cycleText}
              </Button>
              <IconButton
                size="24"
                icon={<ArrowRightSmallIcon />}
                disabled={cycleOffset >= 0}
                onClick={() => setCycleOffset(o => Math.min(0, o + 1))}
                aria-label="Próximo ciclo"
              />
            </div>
          ) : null}
          {isManager ? (
            <Button prefix={<PlusIcon />} onClick={() => setRegistering(true)}>
              Cadastrar funcionário
            </Button>
          ) : null}
        </div>

        {list.length ? (
          list.map((employee, index) => (
            <EmployeeBlock
              key={employee.id}
              employee={employee}
              variant="list"
              defaultCollapsed={list.length > 2 && index > 0}
              cycleOffset={cycleOffset}
              menu={
                isManager ? (
                  <>
                    <MenuItem
                      prefixIcon={<OpenInNewIcon />}
                      disabled={!employee.pageId}
                      onSelect={() =>
                        employee.pageId && workbench.openDoc(employee.pageId)
                      }
                    >
                      Abrir página
                    </MenuItem>
                    <MenuItem
                      prefixIcon={<EditIcon />}
                      onSelect={() => setEditing(employee)}
                    >
                      Editar funcionário
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      type="danger"
                      prefixIcon={<DeleteIcon />}
                      onSelect={() => remove(employee)}
                    >
                      Remover
                    </MenuItem>
                  </>
                ) : null
              }
            />
          ))
        ) : (
          <div className={styles.empty}>
            {isManager
              ? 'Nenhum funcionário ainda.'
              : 'Nenhum funcionário cadastrado.'}
          </div>
        )}

        {isManager ? (
          <>
            <EmployeesRegisterModal
              open={registering}
              onOpenChange={setRegistering}
              title="Cadastrar funcionário"
              submitText="Cadastrar"
              withAccount
              onSubmit={register}
              onPhotoFile={keepPhoto}
            />
            <EmployeesRegisterModal
              open={!!editing}
              onOpenChange={open => !open && setEditing(null)}
              title="Editar funcionário"
              submitText="Salvar"
              initial={editInitial}
              onSubmit={saveEdit}
              onPhotoFile={keepPhoto}
            />
          </>
        ) : null}
      </div>
    </div>
  );
};
