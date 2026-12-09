// EclipSes: "Tipo de página" in the page's "⋯" menu (only for managers):
// Normal, Funcionários, Pendências or Pendência (one ticket page; new
// pendências get it automatically). Contabilidade only for the owner.
import { MenuItem, MenuSub } from '@affine/component';
import { WorkspaceDBService } from '@affine/core/modules/db';
import { DoneIcon, PageIcon } from '@blocksuite/icons/rc';
import { useService } from '@toeverything/infra';

import { usePageKind, useSetPageKind, useViewer } from './use-employees';

const KINDS: { kind: string | null; label: string; ownerOnly?: boolean }[] = [
  { kind: null, label: 'Normal' },
  { kind: 'employees', label: 'Funcionários' },
  { kind: 'pendencias', label: 'Pendências' },
  { kind: 'pendencia', label: 'Pendência' },
  { kind: 'contabilidade', label: 'Contabilidade', ownerOnly: true },
];

/** Kinds that use the whole width of the page. */
const FULL_WIDTH_KINDS = new Set(['employees', 'pendencias', 'contabilidade']);

export const PageKindMenu = ({ docId }: { docId: string }) => {
  const { isManager, isOwner } = useViewer();
  const { kind } = usePageKind(docId);
  const setPageKind = useSetPageKind();
  const dbService = useService(WorkspaceDBService);
  if (!isManager) return null;
  // an employee's own page keeps its kind (it is tied to the employee)
  if (kind === 'employee') return null;
  return (
    <MenuSub
      triggerOptions={{ prefixIcon: <PageIcon /> }}
      items={KINDS.filter(item => !item.ownerOnly || isOwner).map(item => (
        <MenuItem
          key={item.label}
          prefixIcon={(kind ?? null) === item.kind ? <DoneIcon /> : <span />}
          onSelect={() => {
            setPageKind(docId, item.kind);
            // Funcionários, the board and the accounting panel use the whole screen
            if (item.kind && FULL_WIDTH_KINDS.has(item.kind)) {
              dbService.db.docProperties.update(docId, {
                pageWidth: 'fullWidth',
              });
            }
          }}
        >
          {item.label}
        </MenuItem>
      ))}
    >
      Tipo de página
    </MenuSub>
  );
};
