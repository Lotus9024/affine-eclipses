// EclipSes: "Config" of an employee's shift (only on "Funcionários", for
// managers) — cycle and goal, work days and usual hours, linked account and
// the records of a cycle to fix. Settings are saved with "Salvar"; records are
// fixed/removed right away (each with its own dialog).
import {
  Button,
  IconButton,
  Input,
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
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import * as styles from './employee-block.css';
import { DateField, TimeField } from './employee-pickers';
import {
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

const cycleText = (day: number) =>
  day <= 1 ? 'do dia 1 ao fim do mês' : `do dia ${day} ao dia ${day - 1}`;

/** "6" → 6 within [min, max]; empty → null; invalid → undefined */
const readNumber = (text: string, min: number, max: number) => {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, n));
};

const ConfigSection = ({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) => (
  <section className={styles.configSection}>
    <div className={styles.configTitle}>
      {title}
      {extra}
    </div>
    {children}
  </section>
);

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
            Voltar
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
        <span className={styles.muted}>Nenhuma conta vinculada</span>
      )}
      <Button onClick={() => setPicking(true)}>
        {userId ? 'Trocar' : 'Vincular'}
      </Button>
      {userId ? (
        <Button variant="plain" onClick={() => onChange(undefined)}>
          Desvincular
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
  onEdit,
  onRemove,
}: {
  employee: Employee;
  entries: EmployeeTimeEntry[];
  now: Date;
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
    <ConfigSection
      title="Registros do ciclo"
      extra={
        <div className={styles.nav}>
          <IconButton
            size="20"
            icon={<ArrowLeftSmallIcon />}
            onClick={() => setOffset(o => o - 1)}
            aria-label="Ciclo anterior"
          />
          <Button
            variant="plain"
            className={styles.navLabel}
            onClick={() => setOffset(0)}
            tooltip={offset ? 'Voltar para o ciclo atual' : undefined}
          >
            {formatDate(summary.start)} – {formatDate(lastDay)}
          </Button>
          <IconButton
            size="20"
            icon={<ArrowRightSmallIcon />}
            disabled={offset >= 0}
            onClick={() => setOffset(o => Math.min(0, o + 1))}
            aria-label="Próximo ciclo"
          />
        </div>
      }
    >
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
                    size="20"
                    icon={<MoreHorizontalIcon />}
                    aria-label="Ações do registro"
                  />
                </Menu>
              </div>
            );
          })
        ) : (
          <div className={styles.empty}>Nenhum registro neste ciclo.</div>
        )}
      </div>
    </ConfigSection>
  );
};

type Draft = {
  cycle: string;
  hours: string;
  daily: string;
  startDate: string;
  workDays: number[];
  dayStart: string;
  dayEnd: string;
  userId?: string;
};

const draftOf = (employee: Employee): Draft => ({
  cycle: String(employee.cycleStartDay ?? DEFAULT_CYCLE_START),
  hours: employee.monthlyHours == null ? '' : String(employee.monthlyHours),
  daily: employee.dailyHours == null ? '' : String(employee.dailyHours),
  startDate: employee.startDate ?? '',
  workDays: [...workDaysOf(employee)],
  dayStart: employee.dayStart ?? '',
  dayEnd: employee.dayEnd ?? '',
  userId: employee.userId ?? undefined,
});

export const EmployeeConfigDialog = ({
  open,
  onClose,
  employee,
  entries,
  now,
  onUpdate,
  onEditEntry,
  onRemoveEntry,
}: {
  open: boolean;
  onClose: () => void;
  employee: Employee;
  entries: EmployeeTimeEntry[];
  now: Date;
  onUpdate: (patch: Partial<Employee>) => void;
  onEditEntry: (entry: EmployeeTimeEntry) => void;
  onRemoveEntry: (id: string) => void;
}) => {
  const [draft, setDraft] = useState<Draft>(() => draftOf(employee));
  // a fresh copy every time it opens
  useEffect(() => {
    if (open) setDraft(draftOf(employee));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employee.id]);
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  const cycle = readNumber(draft.cycle, 1, 28);
  const hours = readNumber(draft.hours, 0, 744);
  const daily = readNumber(draft.daily, 0, 24);
  const problem =
    cycle == null
      ? 'Informe o dia de início do ciclo (1 a 28).'
      : hours === undefined
        ? 'Horas do mês inválidas.'
        : daily === undefined
          ? 'Horas por dia inválidas (0 a 24).'
          : !draft.workDays.length
            ? 'Escolha ao menos um dia de expediente.'
            : !!draft.dayStart !== !!draft.dayEnd
              ? 'Informe o início e o fim do horário (ou nenhum).'
              : null;

  const save = () => {
    if (problem || cycle == null) return;
    const patch: Partial<Employee> = {};
    const cycleDay = Math.round(cycle);
    if (cycleDay !== (employee.cycleStartDay ?? DEFAULT_CYCLE_START)) {
      patch.cycleStartDay = cycleDay;
    }
    const monthly = hours ?? undefined;
    if (monthly !== (employee.monthlyHours ?? undefined)) {
      patch.monthlyHours = monthly ?? EMPTY;
    }
    const perDay = daily ?? undefined;
    if (perDay !== (employee.dailyHours ?? undefined)) {
      patch.dailyHours = perDay ?? EMPTY;
    }
    if (draft.startDate !== (employee.startDate ?? '')) {
      patch.startDate = draft.startDate || EMPTY;
    }
    if (draft.workDays.join() !== workDaysOf(employee).join()) {
      patch.workDays = draft.workDays;
    }
    if (draft.dayStart !== (employee.dayStart ?? '')) {
      patch.dayStart = draft.dayStart || EMPTY;
    }
    if (draft.dayEnd !== (employee.dayEnd ?? '')) {
      patch.dayEnd = draft.dayEnd || EMPTY;
    }
    if ((draft.userId ?? null) !== (employee.userId ?? null)) {
      patch.userId = draft.userId ?? EMPTY;
    }
    if (Object.keys(patch).length) onUpdate(patch);
    onClose();
  };

  const cycleDay = cycle == null ? DEFAULT_CYCLE_START : Math.round(cycle);

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title={`Expediente de ${employee.name}`}
      width={560}
      contentOptions={{
        style: {
          maxWidth: 'calc(100vw - 32px)',
          maxHeight: '86vh',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >
      <div className={styles.configBody}>
        <ConfigSection title="Ciclo e meta">
          <div className={styles.configGrid}>
            <label className={styles.field}>
              Dia de início do ciclo
              <Input
                value={draft.cycle}
                inputMode="numeric"
                maxLength={2}
                onChange={v => set({ cycle: v.replace(/\D/g, '') })}
                endFix={
                  <span className={styles.inputSuffix}>
                    {cycleText(cycleDay)}
                  </span>
                }
              />
            </label>
            <label className={styles.field}>
              Horas por dia
              <Input
                value={draft.daily}
                inputMode="decimal"
                placeholder="—"
                onChange={v => set({ daily: v.replace(/[^\d.,]/g, '') })}
                endFix={
                  <span className={styles.inputSuffix}>
                    h por dia de expediente
                  </span>
                }
              />
            </label>
            <label className={styles.field}>
              Horas do mês {draft.daily ? '(usa as horas por dia)' : ''}
              <Input
                disabled={!!draft.daily}
                value={draft.hours}
                inputMode="decimal"
                placeholder="Sem meta"
                onChange={v => set({ hours: v.replace(/[^\d.,]/g, '') })}
                endFix={<span className={styles.inputSuffix}>h por ciclo</span>}
              />
            </label>
          </div>
        </ConfigSection>

        <ConfigSection title="Início">
          <div className={styles.field}>
            Primeiro dia de expediente (a meta conta a partir dele)
            <DateField
              value={draft.startDate}
              onChange={startDate => set({ startDate })}
              placeholder="Desde o início do ciclo"
            />
          </div>
        </ConfigSection>

        <ConfigSection title="Dias e horário">
          <div className={styles.field}>
            Dias de expediente
            <WeekdayChips
              value={draft.workDays}
              onChange={workDays => set({ workDays })}
            />
          </div>
          <div className={styles.field}>
            Horário habitual
            <div className={styles.timeRange}>
              <TimeField
                value={draft.dayStart}
                onChange={dayStart => set({ dayStart })}
                allowClear
                label="Início"
              />
              <span>às</span>
              <TimeField
                value={draft.dayEnd}
                onChange={dayEnd => set({ dayEnd })}
                allowClear
                label="Fim"
              />
            </div>
          </div>
        </ConfigSection>

        <ConfigSection title="Conta">
          <span className={styles.hint}>
            Só a conta vinculada e os gestores batem o ponto.
          </span>
          <LinkedAccount
            userId={draft.userId}
            onChange={userId => set({ userId })}
          />
        </ConfigSection>

        <Records
          employee={employee}
          entries={entries}
          now={now}
          onEdit={onEditEntry}
          onRemove={onRemoveEntry}
        />
      </div>
      <div className={styles.configFooter}>
        {problem ? <span className={styles.footerError}>{problem}</span> : null}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={save} disabled={!!problem}>
          Salvar
        </Button>
      </div>
    </Modal>
  );
};
