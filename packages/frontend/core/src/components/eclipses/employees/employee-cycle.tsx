// EclipSes: the employee's work cycle — hours, % of the goal and records.
import { IconButton, useConfirmModal } from '@affine/component';
import type { Employee, EmployeeTimeEntry } from '@affine/core/modules/db';
import {
  ArrowLeftSmallIcon,
  ArrowRightSmallIcon,
  DeleteIcon,
  EditIcon,
} from '@blocksuite/icons/rc';
import { useMemo, useState } from 'react';

import * as styles from './employee-panel.css';
import {
  cycleRange,
  cycleSummary,
  DEFAULT_CYCLE_START,
  entryMinutes,
  formatDate,
  formatMinutes,
  formatTime,
  WEEKDAY_SHORT,
} from './model';

type Tone = 'bad' | 'warn' | 'good' | 'none';

const toneOf = (percent: number | null): Tone =>
  percent === null
    ? 'none'
    : percent >= 100
      ? 'good'
      : percent >= 90
        ? 'warn'
        : 'bad';

const hours = (minutes: number) => {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')}h`;
};

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

export const EmployeeCycle = ({
  employee,
  entries,
  now,
  isManager,
  onEdit,
  onRemove,
}: {
  employee: Employee;
  entries: EmployeeTimeEntry[];
  now: Date;
  isManager: boolean;
  onEdit: (entry: EmployeeTimeEntry) => void;
  onRemove: (id: string) => void;
}) => {
  const { openConfirmModal } = useConfirmModal();
  const [offset, setOffset] = useState(0);
  const startDay = employee.cycleStartDay ?? DEFAULT_CYCLE_START;

  // the reference moment of the selected cycle: now, or the last instant of a
  // past cycle (so its goal counts every work day)
  const ref = useMemo(() => {
    if (offset === 0) return now;
    const { start } = cycleRange(now, startDay);
    const end = new Date(
      start.getFullYear(),
      start.getMonth() + offset + 1,
      start.getDate()
    );
    return new Date(end.getTime() - 1);
  }, [now, offset, startDay]);

  const summary = useMemo(
    () => cycleSummary(employee, entries, ref),
    [employee, entries, ref]
  );
  const inCycle = useMemo(
    () =>
      entries.filter(
        e =>
          e.start >= summary.start.getTime() && e.start < summary.end.getTime()
      ),
    [entries, summary.start, summary.end]
  );

  const hasGoal = summary.targetMinutes > 0;
  const tone = toneOf(summary.goalPercent);
  const lastDay = new Date(summary.end.getTime() - 86400000);
  const label = `${formatDate(summary.start)} – ${formatDate(lastDay)}`;

  const askRemove = (entry: EmployeeTimeEntry) => {
    openConfirmModal({
      title: 'Excluir registro?',
      description: `${WEEKDAY_SHORT[new Date(entry.start).getDay()]} ${formatDate(
        new Date(entry.start)
      )}, ${formatTime(entry.start)}${
        entry.end ? ` – ${formatTime(entry.end)}` : ''
      }. Essa ação não pode ser desfeita.`,
      confirmText: 'Excluir',
      cancelText: 'Cancelar',
      confirmButtonOptions: { variant: 'error' },
      onConfirm: () => onRemove(entry.id),
    });
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h3 className={styles.sectionTitle}>Expediente</h3>
        <div className={styles.nav}>
          <IconButton
            size="20"
            onClick={() => setOffset(o => o - 1)}
            aria-label="Ciclo anterior"
          >
            <ArrowLeftSmallIcon />
          </IconButton>
          <button
            type="button"
            className={styles.navLabel}
            onClick={() => setOffset(0)}
            title="Voltar para o ciclo atual"
          >
            {label}
          </button>
          <IconButton
            size="20"
            disabled={offset >= 0}
            onClick={() => setOffset(o => Math.min(0, o + 1))}
            aria-label="Próximo ciclo"
          >
            <ArrowRightSmallIcon />
          </IconButton>
        </div>
      </div>

      {!hasGoal ? (
        <div className={styles.notice}>
          Sem meta de horas. Configure as horas do mês em Funcionários para ver
          a % da meta.
        </div>
      ) : null}

      <div className={styles.cards}>
        <div className={styles.card}>
          <span className={styles.cardLabel}>Horas no ciclo</span>
          <span className={styles.cardValue}>
            {formatMinutes(summary.workedMinutes)}
          </span>
          <span className={styles.cardSub}>
            {hasGoal ? `de ${hours(summary.targetMinutes)} no mês` : 'sem meta'}
          </span>
        </div>
        {hasGoal ? (
          <div className={styles.card}>
            <span className={styles.cardLabel}>% da meta</span>
            <span className={`${styles.cardValue} ${styles.tone[tone]}`}>
              {summary.goalPercent === null
                ? '—'
                : `${Math.round(summary.goalPercent)}%`}
            </span>
            <span className={styles.cardSub}>
              esperado {formatMinutes(summary.expectedMinutes)}
            </span>
          </div>
        ) : null}
        <div className={styles.card}>
          <span className={styles.cardLabel}>Dias trabalhados</span>
          <span className={styles.cardValue}>{summary.daysWorked}</span>
          <span className={styles.cardSub}>
            de {summary.workDaysElapsed} de expediente
          </span>
        </div>
        <div className={styles.card}>
          <span className={styles.cardLabel}>Dias restantes</span>
          <span className={styles.cardValue}>{summary.workDaysLeft}</span>
          <span className={styles.cardSub}>
            de {summary.workDaysTotal} no ciclo
          </span>
        </div>
      </div>

      {hasGoal ? (
        <>
          <div
            className={styles.progress}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(summary.cyclePercent ?? 0)}
          >
            <div
              className={`${styles.progressFill} ${styles.toneBg[tone]}`}
              style={{ width: `${Math.min(100, summary.cyclePercent ?? 0)}%` }}
            />
            <div
              className={styles.progressMark}
              title="Esperado até hoje"
              style={{
                left: `${Math.min(
                  100,
                  (summary.expectedMinutes / summary.targetMinutes) * 100
                )}%`,
              }}
            />
          </div>
          <div className={styles.progressLegend}>
            <span className={styles.hint}>
              {offset === 0
                ? 'Meta proporcional aos dias de expediente até hoje (marca na barra).'
                : 'Ciclo encerrado: meta de todos os dias de expediente.'}
            </span>
            <span className={styles.hint}>
              {Math.round(summary.cyclePercent ?? 0)}% do mês
            </span>
          </div>
        </>
      ) : null}

      <div className={styles.records}>
        <div className={styles.recordHead}>
          <span>Data</span>
          <span>Entrada</span>
          <span>Saída</span>
          <span>Pausa</span>
          <span style={{ textAlign: 'right' }}>Total</span>
          <span />
        </div>
        {inCycle.length ? (
          inCycle.map(entry => {
            const start = new Date(entry.start);
            const isOpen = entry.end === undefined || entry.end === null;
            return (
              <div key={entry.id} className={styles.record}>
                <span className={styles.area.date}>
                  {WEEKDAY_SHORT[start.getDay()]} {formatDate(start)}
                </span>
                <span className={styles.area.times}>
                  <span className={styles.area.in}>
                    <span className={styles.mobileLabel}>entrada</span>
                    {formatTime(entry.start)}
                  </span>
                  <span className={styles.area.out}>
                    <span className={styles.mobileLabel}>saída</span>
                    {isOpen ? (
                      <span className={styles.openText}>em aberto</span>
                    ) : (
                      <>
                        {formatTime(entry.end as number)}
                        {sameDay(entry.start, entry.end as number) ? null : (
                          <span className={styles.muted}>
                            {' '}
                            ({formatDate(new Date(entry.end as number))})
                          </span>
                        )}
                      </>
                    )}
                  </span>
                  <span className={styles.area.pause}>
                    <span className={styles.mobileLabel}>pausa</span>
                    {entry.pauseMinutes ? `${entry.pauseMinutes} min` : '—'}
                  </span>
                </span>
                <span className={styles.area.total}>
                  {formatMinutes(entryMinutes(entry, now.getTime()))}
                </span>
                <span className={styles.area.actions}>
                  {isManager ? (
                    <>
                      <IconButton
                        size="16"
                        onClick={() => onEdit(entry)}
                        aria-label="Corrigir registro"
                        tooltip="Corrigir"
                      >
                        <EditIcon />
                      </IconButton>
                      <IconButton
                        size="16"
                        onClick={() => askRemove(entry)}
                        aria-label="Excluir registro"
                        tooltip="Excluir"
                      >
                        <DeleteIcon />
                      </IconButton>
                    </>
                  ) : null}
                </span>
              </div>
            );
          })
        ) : (
          <div className={styles.empty}>Nenhum registro neste ciclo.</div>
        )}
      </div>
    </section>
  );
};
