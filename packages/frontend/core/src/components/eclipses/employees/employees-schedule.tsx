// EclipSes: "Expediente" settings of an employee (cycle, goal, work days,
// shift, linked account) and a summary of the current cycle.
import { Button } from '@affine/component';
import type { Employee } from '@affine/core/modules/db';
import { useEffect, useMemo, useState } from 'react';

import * as styles from './employees-panel.css';
import {
  DraftInput,
  EMPTY,
  MemberLine,
  MemberPicker,
  useWorkspaceMembers,
  WeekdayChips,
} from './employees-shared';
import {
  cycleSummary,
  DEFAULT_CYCLE_START,
  formatDate,
  formatMinutes,
  workDaysOf,
} from './model';
import { useTimeEntries } from './use-employees';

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
      className={styles.smallInput}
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
  day <= 1
    ? 'do dia 1 ao último dia do mês'
    : `do dia ${day} ao dia ${day - 1}`;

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
    <div className={styles.row}>
      {userId ? (
        member ? (
          <MemberLine member={member} />
        ) : (
          <span className={styles.hint}>
            {isLoading ? 'Carregando…' : 'Conta que não está mais no workspace'}
          </span>
        )
      ) : (
        <span className={styles.hint}>Nenhuma conta vinculada</span>
      )}
      <Button onClick={() => setPicking(true)}>
        {userId ? 'Trocar' : 'Vincular conta'}
      </Button>
      {userId ? (
        <Button variant="plain" onClick={() => onChange(undefined)}>
          Remover
        </Button>
      ) : null}
    </div>
  );
};

const CycleSummaryView = ({ employee }: { employee: Employee }) => {
  const { entries } = useTimeEntries(employee.id);
  const summary = useMemo(
    () => cycleSummary(employee, entries),
    [employee, entries]
  );
  const lastDay = new Date(summary.end.getTime() - 12 * 60 * 60 * 1000);
  const cyclePercent = summary.cyclePercent;
  return (
    <div className={styles.field}>
      <span className={styles.label}>
        Ciclo atual: {formatDate(summary.start)} a {formatDate(lastDay)}
      </span>
      <div className={styles.summary}>
        <div className={styles.stat}>
          <span className={styles.hint}>Horas feitas</span>
          <span className={styles.statValue}>
            {formatMinutes(summary.workedMinutes)}
            {summary.targetMinutes ? (
              <span className={styles.hint}>
                {' '}
                / {formatMinutes(summary.targetMinutes)}
              </span>
            ) : null}
          </span>
        </div>
        <div className={styles.stat}>
          <span className={styles.hint}>Da meta do mês</span>
          <span className={styles.statValue}>
            {cyclePercent === null ? '—' : `${Math.round(cyclePercent)}%`}
          </span>
        </div>
        <div className={styles.stat}>
          <span className={styles.hint}>Esperado até hoje</span>
          <span className={styles.statValue}>
            {summary.targetMinutes
              ? formatMinutes(summary.expectedMinutes)
              : '—'}
            {summary.goalPercent !== null ? (
              <span className={styles.hint}>
                {' '}
                ({Math.round(summary.goalPercent)}%)
              </span>
            ) : null}
          </span>
        </div>
        <div className={styles.stat}>
          <span className={styles.hint}>Dias trabalhados</span>
          <span className={styles.statValue}>
            {summary.daysWorked}
            <span className={styles.hint}>
              {' '}
              / {summary.workDaysTotal} úteis
            </span>
          </span>
        </div>
      </div>
      {cyclePercent !== null ? (
        <div className={styles.progress}>
          <div
            className={styles.progressBar}
            style={{ width: `${Math.min(100, Math.max(0, cyclePercent))}%` }}
          />
        </div>
      ) : (
        <span className={styles.hint}>
          Defina as horas do mês para ver a porcentagem da meta.
        </span>
      )}
    </div>
  );
};

export const EmployeesSchedule = ({
  employee,
  onUpdate,
}: {
  employee: Employee;
  onUpdate: (patch: Partial<Employee>) => void;
}) => {
  const cycleDay = employee.cycleStartDay ?? DEFAULT_CYCLE_START;
  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>
        <span>Expediente</span>
      </div>
      <div className={styles.fields}>
        <label className={styles.field}>
          <span className={styles.label}>Início do ciclo (dia do mês)</span>
          <div className={styles.row}>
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
          <span className={styles.label}>Horas do mês (meta)</span>
          <div className={styles.row}>
            <NumberInput
              value={employee.monthlyHours}
              min={0}
              max={744}
              placeholder="—"
              onCommit={hours => onUpdate({ monthlyHours: hours ?? EMPTY })}
            />
            <span className={styles.hint}>horas por ciclo</span>
          </div>
        </label>
        <div className={styles.field}>
          <span className={styles.label}>Horário habitual (opcional)</span>
          <div className={styles.row}>
            <DraftInput
              className={styles.timeInput}
              type="time"
              value={employee.dayStart ?? ''}
              onCommit={v => onUpdate({ dayStart: v || EMPTY })}
            />
            <span className={styles.hint}>às</span>
            <DraftInput
              className={styles.timeInput}
              type="time"
              value={employee.dayEnd ?? ''}
              onCommit={v => onUpdate({ dayEnd: v || EMPTY })}
            />
          </div>
        </div>
        <div className={styles.field} style={{ gridColumn: '1 / -1' }}>
          <span className={styles.label}>Dias de trabalho</span>
          <WeekdayChips
            value={workDaysOf(employee)}
            onChange={workDays => workDays.length && onUpdate({ workDays })}
          />
        </div>
      </div>
      <div className={styles.field}>
        <span className={styles.label}>Conta do AFFiNE vinculada</span>
        <LinkedAccount
          userId={employee.userId}
          onChange={userId => onUpdate({ userId: userId ?? EMPTY })}
        />
        <span className={styles.hint}>
          Só a conta vinculada bate o ponto na página do funcionário.
        </span>
      </div>
      <CycleSummaryView employee={employee} />
    </div>
  );
};
