// EclipSes: "Config" of an employee's shift — cycle, goal, work days, usual
// hours, linked account and (for managers) the records of a cycle to fix.
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  Modal,
  useConfirmModal,
} from '@affine/component';
import type { Employee, EmployeeTimeEntry } from '@affine/core/modules/db';
import {
  ArrowLeftSmallIcon,
  ArrowRightSmallIcon,
  DeleteIcon,
  EditIcon,
  MoreHorizontalIcon,
} from '@blocksuite/icons/rc';
import { useEffect, useMemo, useState } from 'react';

import * as styles from './employee-block.css';
import {
  DraftInput,
  EMPTY,
  MemberLine,
  MemberPicker,
  useWorkspaceMembers,
  WeekdayChips,
} from './employees-shared';
import {
  cycleRange,
  cycleSummary,
  DEFAULT_CYCLE_START,
  entryMinutes,
  formatDate,
  formatMinutes,
  formatTime,
  WEEKDAY_SHORT,
  workDaysOf,
} from './model';

const NumberInput = ({
  value,
  onCommit,
  min,
  max,
  placeholder,
  step,
}: {
  value: number | null | undefined;
  onCommit: (value: number | undefined) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  step?: number;
}) => {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  useEffect(() => setDraft(value == null ? '' : String(value)), [value]);
  const commit = () => {
    const trimmed = draft.trim().replace(',', '.');
    if (!trimmed) return onCommit(undefined);
    let n = Number(trimmed);
    if (!Number.isFinite(n))
      return setDraft(value == null ? '' : String(value));
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    if (n !== value) onCommit(n);
    setDraft(String(n));
  };
  return (
    <input
      className={styles.inputSmall}
      type="number"
      inputMode="decimal"
      value={draft}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
};

const cycleText = (day: number) =>
  day <= 1 ? 'do dia 1 ao fim do mês' : `do dia ${day} ao dia ${day - 1}`;

const LinkedAccount = ({
  userId,
  onChange,
}: {
  userId?: string | null;
  onChange: (userId: string | undefined) => void;
}) => {
  const [picking, setPicking] = useState(false);
  const { members, isLoading } = useWorkspaceMembers();
  const member = members.find(m => m.id === userId);
  if (picking) {
    return (
      <div className={styles.field}>
        <MemberPicker
          value={userId}
          onChange={id => {
            onChange(id);
            setPicking(false);
          }}
        />
        <div>
          <Button variant="plain" onClick={() => setPicking(false)}>
            Cancelar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.inline}>
      {userId ? (
        member ? (
          <MemberLine member={member} />
        ) : (
          <span className={styles.hint}>
            {isLoading ? 'Carregando…' : 'Conta que não está mais no workspace'}
          </span>
        )
      ) : (
        <span className={styles.muted}>Nenhuma</span>
      )}
      <Button onClick={() => setPicking(true)}>
        {userId ? 'Trocar' : 'Vincular'}
      </Button>
      {userId ? (
        <Button variant="plain" onClick={() => onChange(undefined)}>
          Remover
        </Button>
      ) : null}
    </div>
  );
};

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

const Records = ({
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
  const lastDay = new Date(summary.end.getTime() - 86400000);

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
    <div className={styles.configGroup}>
      <div className={styles.configTitle}>
        Registros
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
            {formatDate(summary.start)} – {formatDate(lastDay)}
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
      <span className={styles.muted}>
        {formatMinutes(summary.workedMinutes)}
        {summary.targetMinutes
          ? ` de ${formatMinutes(summary.targetMinutes)}`
          : ''}{' '}
        · {summary.daysWorked} de {summary.workDaysTotal} dias de expediente
      </span>
      <div className={styles.records}>
        {inCycle.length ? (
          inCycle.map(entry => {
            const start = new Date(entry.start);
            const isOpen = entry.end === undefined || entry.end === null;
            return (
              <div key={entry.id} className={styles.record}>
                <div className={styles.recordMain}>
                  <span className={styles.recordDate}>
                    {WEEKDAY_SHORT[start.getDay()]} {formatDate(start)}
                  </span>
                  <span className={styles.recordTimes}>
                    {formatTime(entry.start)} –{' '}
                    {isOpen ? (
                      <span className={styles.openText}>em aberto</span>
                    ) : (
                      <>
                        {formatTime(entry.end as number)}
                        {sameDay(entry.start, entry.end as number)
                          ? ''
                          : ` (${formatDate(new Date(entry.end as number))})`}
                      </>
                    )}
                    {entry.pauseMinutes
                      ? ` · pausa ${entry.pauseMinutes} min`
                      : ''}
                  </span>
                </div>
                <span className={styles.recordTotal}>
                  {formatMinutes(entryMinutes(entry, now.getTime()))}
                </span>
                {isManager ? (
                  <Menu
                    items={
                      <>
                        <MenuItem
                          prefixIcon={<EditIcon />}
                          onSelect={() => onEdit(entry)}
                        >
                          Corrigir
                        </MenuItem>
                        <MenuItem
                          type="danger"
                          prefixIcon={<DeleteIcon />}
                          onSelect={() => askRemove(entry)}
                        >
                          Excluir
                        </MenuItem>
                      </>
                    }
                  >
                    <IconButton
                      size="16"
                      icon={<MoreHorizontalIcon />}
                      aria-label="Ações do registro"
                    />
                  </Menu>
                ) : (
                  <span />
                )}
              </div>
            );
          })
        ) : (
          <div className={styles.empty}>Nenhum registro neste ciclo.</div>
        )}
      </div>
    </div>
  );
};

export const EmployeeConfigDialog = ({
  open,
  onClose,
  employee,
  entries,
  now,
  isManager,
  onUpdate,
  onEditEntry,
  onRemoveEntry,
}: {
  open: boolean;
  onClose: () => void;
  employee: Employee;
  entries: EmployeeTimeEntry[];
  now: Date;
  isManager: boolean;
  onUpdate: (patch: Partial<Employee>) => void;
  onEditEntry: (entry: EmployeeTimeEntry) => void;
  onRemoveEntry: (id: string) => void;
}) => {
  const cycleDay = employee.cycleStartDay ?? DEFAULT_CYCLE_START;
  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title={isManager ? `Expediente de ${employee.name}` : 'Registros'}
      width={560}
      contentOptions={{
        style: { maxWidth: 'calc(100vw - 32px)', maxHeight: '86vh' },
      }}
    >
      <div className={styles.configBody} style={{ overflowY: 'auto' }}>
        {isManager ? (
          <>
            <div className={styles.configGrid}>
              <label className={styles.field}>
                Início do ciclo
                <div className={styles.inline}>
                  <NumberInput
                    value={cycleDay}
                    min={1}
                    max={28}
                    step={1}
                    onCommit={day =>
                      onUpdate({
                        cycleStartDay: Math.round(day ?? DEFAULT_CYCLE_START),
                      })
                    }
                  />
                  <span className={styles.hint}>{cycleText(cycleDay)}</span>
                </div>
              </label>
              <label className={styles.field}>
                Horas do mês
                <div className={styles.inline}>
                  <NumberInput
                    value={employee.monthlyHours}
                    min={0}
                    max={744}
                    placeholder="—"
                    onCommit={hours =>
                      onUpdate({ monthlyHours: hours ?? EMPTY })
                    }
                  />
                  <span className={styles.hint}>meta por ciclo</span>
                </div>
              </label>
              <div className={styles.field}>
                Horário habitual
                <div className={styles.inline}>
                  <DraftInput
                    className={styles.inputTime}
                    type="time"
                    value={employee.dayStart ?? ''}
                    onCommit={v => onUpdate({ dayStart: v || EMPTY })}
                  />
                  <span className={styles.hint}>às</span>
                  <DraftInput
                    className={styles.inputTime}
                    type="time"
                    value={employee.dayEnd ?? ''}
                    onCommit={v => onUpdate({ dayEnd: v || EMPTY })}
                  />
                </div>
              </div>
            </div>
            <div className={styles.field}>
              Dias de expediente
              <WeekdayChips
                value={workDaysOf(employee)}
                onChange={workDays => workDays.length && onUpdate({ workDays })}
              />
            </div>
            <div className={styles.field}>
              Conta vinculada (só ela e os gestores batem o ponto)
              <LinkedAccount
                userId={employee.userId}
                onChange={userId => onUpdate({ userId: userId ?? EMPTY })}
              />
            </div>
          </>
        ) : null}
        <Records
          employee={employee}
          entries={entries}
          now={now}
          isManager={isManager}
          onEdit={onEditEntry}
          onRemove={onRemoveEntry}
        />
      </div>
    </Modal>
  );
};
