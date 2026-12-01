// EclipSes: panel of the brand's "Funcionários" page — register employees,
// list them as cards and configure each one (agenda, shift, account).
import { Button, IconType, notify, useConfirmModal } from '@affine/component';
import type { Employee } from '@affine/core/modules/db';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { DocsService } from '@affine/core/modules/doc';
import { ExplorerIconService } from '@affine/core/modules/explorer-icon/services/explorer-icon';
import { WorkbenchService } from '@affine/core/modules/workbench';
import {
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
import { EmployeesAgenda } from './employees-agenda';
import * as styles from './employees-panel.css';
import {
  type EmployeeForm,
  EmployeesRegisterModal,
} from './employees-register-modal';
import { EmployeesSchedule } from './employees-schedule';
import { EmployeePhoto, EMPTY } from './employees-shared';
import { DEFAULT_CYCLE_START, DEFAULT_WORK_DAYS, WEEKDAY_SHORT } from './model';
import { useEmployees, useSetPageKind, useViewer } from './use-employees';

/** Sidebar placement of a page: its link node and the brand (top folder) */
const useSidebarPlace = () => {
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

const workDaysText = (days: number[]) => {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join() === DEFAULT_WORK_DAYS.join()) return 'Seg a Sáb';
  if (sorted.join() === '1,2,3,4,5') return 'Seg a Sex';
  return sorted.map(d => WEEKDAY_SHORT[d]).join(', ');
};

const EmployeeCard = ({
  employee,
  open,
  onToggle,
  isManager,
  onUpdate,
  onEdit,
  onRemove,
  onOpenPage,
}: {
  employee: Employee;
  open: boolean;
  onToggle: () => void;
  isManager: boolean;
  onUpdate: (patch: Partial<Employee>) => void;
  onEdit: () => void;
  onRemove: () => void;
  onOpenPage: () => void;
}) => {
  const days = Array.isArray(employee.workDays) ? employee.workDays : [];
  const shift =
    employee.dayStart && employee.dayEnd
      ? `${employee.dayStart}–${employee.dayEnd}`
      : null;
  return (
    <div className={styles.card} data-open={open}>
      <button
        type="button"
        className={styles.cardHead}
        onClick={onToggle}
        aria-expanded={open}
      >
        <EmployeePhoto photo={employee.photo} name={employee.name} />
        <div className={styles.headText}>
          <span className={styles.name}>{employee.name}</span>
          <span className={styles.subtitle}>
            {[days.length ? workDaysText(days) : null, shift]
              .filter(Boolean)
              .join(' · ') || ' '}
          </span>
        </div>
      </button>
      {open ? (
        <div className={styles.body}>
          <div className={styles.actions}>
            <Button
              variant="primary"
              prefix={<OpenInNewIcon />}
              disabled={!employee.pageId}
              onClick={onOpenPage}
            >
              Abrir página
            </Button>
            {isManager ? (
              <>
                <Button prefix={<EditIcon />} onClick={onEdit}>
                  Editar foto e nome
                </Button>
                <Button
                  variant="error"
                  prefix={<DeleteIcon />}
                  onClick={onRemove}
                >
                  Remover funcionário
                </Button>
              </>
            ) : null}
          </div>
          {isManager ? (
            <>
              <EmployeesAgenda employeeId={employee.id} />
              <EmployeesSchedule employee={employee} onUpdate={onUpdate} />
            </>
          ) : null}
        </div>
      ) : null}
    </div>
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

  const [openId, setOpenId] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);

  const brand = useMemo(
    () => sidebarPlace(docId).brand,
    // recomputed when the list changes (cheap)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sidebarPlace, docId, employees.length]
  );

  const list = useMemo(() => {
    const own = employees.filter(e => e.listPageId === docId);
    if (own.length) return own;
    return brand ? employees.filter(e => e.brand === brand) : [];
  }, [brand, docId, employees]);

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
      setOpenId(employee.id);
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
      update(editing.id, { name: form.name, photo: form.photo ?? EMPTY });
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
          setOpenId(null);
        },
      });
    },
    [openConfirmModal, update]
  );

  const editInitial = useMemo<EmployeeForm | undefined>(
    () =>
      editing
        ? { name: editing.name, photo: editing.photo ?? undefined }
        : undefined,
    [editing]
  );

  return (
    <div className={styles.container}>
      <div className={styles.root} data-eclipses-employees-panel>
        <div className={styles.header}>
          <div className={styles.heading}>
            Funcionários
            {list.length ? (
              <span className={styles.count}>{list.length}</span>
            ) : null}
          </div>
          {isManager ? (
            <Button
              variant="primary"
              prefix={<PlusIcon />}
              onClick={() => setRegistering(true)}
            >
              Cadastrar funcionário
            </Button>
          ) : null}
        </div>

        {list.length ? (
          <div className={styles.grid}>
            {list.map(employee => (
              <EmployeeCard
                key={employee.id}
                employee={employee}
                open={openId === employee.id}
                onToggle={() =>
                  setOpenId(id => (id === employee.id ? null : employee.id))
                }
                isManager={isManager}
                onUpdate={patch => update(employee.id, patch)}
                onEdit={() => setEditing(employee)}
                onRemove={() => remove(employee)}
                onOpenPage={() =>
                  employee.pageId && workbench.openDoc(employee.pageId)
                }
              />
            ))}
          </div>
        ) : (
          <div className={styles.empty}>
            {isManager
              ? 'Nenhum funcionário ainda. Use "Cadastrar funcionário" para começar.'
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
