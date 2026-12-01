// EclipSes: special pages. A page marked as 'employees' (the brand's
// "Funcionários") or 'employee' (one employee) shows its panel under the title;
// the rest of the page stays a normal editable page. 'pendencias' shows a
// board built from the page's own database; 'contabilidade' shows the owner's
// general accounting panel (contabilidade/accounting-panel.tsx); 'pendencia' (a ticket page) and
// 'employee' also get a comments section after the content
// (comments/page-comments.tsx, mounted by the editor).
import { AffineErrorBoundary } from '@affine/core/components/affine/affine-error-boundary';
import type { Store } from '@blocksuite/affine/store';

import { AccountingPanel } from '../contabilidade/accounting-panel';
import { PendenciasPanel } from '../pendencias/pendencias-panel';
import { EmployeePanel } from './employee-panel';
import { EmployeesPanel } from './employees-panel';
import { usePageKind } from './use-employees';

export const EclipsesPageKind = ({
  docId,
  doc,
}: {
  docId: string;
  doc?: Store;
}) => {
  const { kind, employeeId } = usePageKind(docId);
  if (kind === 'contabilidade') {
    return (
      <AffineErrorBoundary>
        <AccountingPanel />
      </AffineErrorBoundary>
    );
  }
  if (kind === 'pendencias') {
    return (
      <AffineErrorBoundary>
        <PendenciasPanel docId={docId} doc={doc} />
      </AffineErrorBoundary>
    );
  }
  if (kind === 'employees') {
    return (
      <AffineErrorBoundary>
        <EmployeesPanel docId={docId} />
      </AffineErrorBoundary>
    );
  }
  if (kind === 'employee' && employeeId) {
    return (
      <AffineErrorBoundary>
        <EmployeePanel docId={docId} employeeId={employeeId} />
      </AffineErrorBoundary>
    );
  }
  return null;
};
