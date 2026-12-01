// EclipSes: panel under the title of an employee's page — clock in/out, the
// day's agenda and the work cycle (hours, % of the goal, records).
import { Button } from '@affine/component';
import type { EmployeeTimeEntry } from '@affine/core/modules/db';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { EmployeeAgenda } from './employee-agenda';
import { EmployeeCycle } from './employee-cycle';
import {
  type EntryDialogMode,
  type EntryDialogResult,
  EmployeeEntryDialog,
} from './employee-entry-dialog';
import * as styles from './employee-panel.css';
import { entryMinutes, formatMinutes, formatTime, openEntry } from './model';
import { useEmployee, useTimeEntries, useViewer } from './use-employees';

/** The current time, refreshed at every minute change */
const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    };
    timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    return () => clearTimeout(timer);
  }, []);
  return now;
};

export const EmployeePanel = ({
  employeeId,
}: {
  docId: string;
  employeeId: string;
}) => {
  const { employee } = useEmployee(employeeId);
  const { entries, add, update, remove } = useTimeEntries(employeeId);
  const viewer = useViewer();
  const now = useNow();

  const [dialog, setDialog] = useState<EntryDialogMode | null>(null);
  const [editing, setEditing] = useState<EmployeeTimeEntry | null>(null);

  const current = useMemo(() => openEntry(entries), [entries]);
  const isSelf = !!employee?.userId && employee.userId === viewer.userId;
  const canAct = isSelf || viewer.isManager;

  const closeDialog = useCallback(() => {
    setDialog(null);
    setEditing(null);
  }, []);

  const onSave = useCallback(
    (result: EntryDialogResult) => {
      const by = viewer.userId ?? undefined;
      if (dialog === 'start' && result.start) {
        add({ employeeId, start: result.start, createdBy: by });
      } else if (dialog === 'end' && current && result.end) {
        update(current.id, {
          end: result.end,
          pauseMinutes: result.pauseMinutes ?? 0,
          editedBy: by,
        });
      } else if (dialog === 'edit' && editing) {
        update(editing.id, {
          start: result.start ?? editing.start,
          end: (result.end ?? null) as unknown as number | undefined,
          pauseMinutes: result.pauseMinutes ?? 0,
          editedBy: by,
        });
      }
      closeDialog();
    },
    [add, closeDialog, current, dialog, editing, employeeId, update, viewer]
  );

  if (!employee) {
    return (
      <div className={styles.container}>
        <div className={styles.root}>
          <div className={styles.notice}>
            Funcionário não encontrado. Ele pode ter sido arquivado em
            Funcionários.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container} data-eclipses-employee-panel>
      <div className={styles.root}>
        <section className={styles.section}>
          {!employee.userId && viewer.isManager ? (
            <div className={styles.notice}>
              Este funcionário não tem conta vinculada. Vincule a conta em
              Funcionários para ele bater o próprio ponto. Até lá, você pode
              bater por ele.
            </div>
          ) : null}
          <div className={styles.clockCard}>
            <div className={styles.clockInfo}>
              <span
                className={
                  current ? `${styles.dot} ${styles.dotLive}` : styles.dot
                }
              />
              <div className={styles.clockText}>
                {current ? (
                  <>
                    <span className={styles.clockMain}>
                      Em expediente desde {formatTime(current.start)}
                    </span>
                    <span className={styles.muted}>
                      {formatMinutes(entryMinutes(current, now.getTime()))} até
                      agora
                    </span>
                  </>
                ) : (
                  <>
                    <span className={styles.clockMain}>Fora do expediente</span>
                    <span className={styles.muted}>
                      {entries[0]?.end
                        ? `Último: ${formatTime(entries[0].start)} – ${formatTime(
                            entries[0].end
                          )} (${new Date(entries[0].start).toLocaleDateString(
                            'pt-BR',
                            { day: '2-digit', month: '2-digit' }
                          )})`
                        : 'Nenhum registro ainda'}
                    </span>
                  </>
                )}
              </div>
            </div>
            {canAct ? (
              <Button
                size="large"
                variant={current ? 'secondary' : 'primary'}
                className={styles.clockButton}
                onClick={() => setDialog(current ? 'end' : 'start')}
              >
                {current ? 'Acabar expediente' : 'Começar expediente'}
              </Button>
            ) : null}
          </div>
        </section>

        <EmployeeAgenda employeeId={employeeId} canEdit={canAct} now={now} />

        <EmployeeCycle
          employee={employee}
          entries={entries}
          now={now}
          isManager={viewer.isManager}
          onEdit={entry => {
            setEditing(entry);
            setDialog('edit');
          }}
          onRemove={remove}
        />
      </div>

      <EmployeeEntryDialog
        mode={dialog}
        entry={dialog === 'edit' ? editing : dialog === 'end' ? current : null}
        onClose={closeDialog}
        onSave={onSave}
      />
    </div>
  );
};
