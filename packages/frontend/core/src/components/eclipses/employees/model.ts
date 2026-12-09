// EclipSes: employees — pure rules for the work cycle, hours and goal.
import type {
  Employee,
  EmployeeAgendaTask,
  EmployeeTimeEntry,
} from '@affine/core/modules/db';

export const DEFAULT_CYCLE_START = 6;
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];
export const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const DAY = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of a local date */
export const dayKey = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const parseDayKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * The cycle that contains `now`: from `startDay` of a month (00:00) until the
 * same day of the next month (exclusive). With 6: 6/11 … 5/12.
 */
export function cycleRange(now: Date, startDay = DEFAULT_CYCLE_START) {
  const day = Math.min(Math.max(Math.round(startDay) || 1, 1), 28);
  let start = new Date(now.getFullYear(), now.getMonth(), day);
  if (now < start) start = new Date(now.getFullYear(), now.getMonth() - 1, day);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, day);
  return { start, end };
}

export const workDaysOf = (employee: Pick<Employee, 'workDays'>) =>
  Array.isArray(employee.workDays) && employee.workDays.length
    ? employee.workDays
    : DEFAULT_WORK_DAYS;

/** Working days in [from, to) */
export function countWorkDays(from: Date, to: Date, workDays: number[]) {
  let count = 0;
  for (let d = startOfDay(from); d < to; d = new Date(d.getTime() + DAY)) {
    if (workDays.includes(d.getDay())) count++;
    // DST-safe step
    d = startOfDay(d);
  }
  return count;
}

/** Worked minutes of a record (an open record counts until `now`) */
export function entryMinutes(entry: EmployeeTimeEntry, now = Date.now()) {
  const end = entry.end ?? now;
  const minutes = (end - entry.start) / 60000 - (entry.pauseMinutes ?? 0);
  return Math.max(0, minutes);
}

export function openEntry(entries: EmployeeTimeEntry[]) {
  return entries
    .filter(e => e.end === undefined || e.end === null)
    .sort((a, b) => b.start - a.start)[0];
}

export type CycleSummary = {
  start: Date;
  end: Date;
  workedMinutes: number;
  targetMinutes: number;
  /** what should be done until today (inclusive), pro rata by work days */
  expectedMinutes: number;
  /** worked / expected, in % (null without a target) */
  goalPercent: number | null;
  /** worked / whole cycle target, in % */
  cyclePercent: number | null;
  workDaysTotal: number;
  workDaysElapsed: number;
  workDaysLeft: number;
  daysWorked: number;
};

export function cycleSummary(
  employee: Employee,
  entries: EmployeeTimeEntry[],
  now = new Date()
): CycleSummary {
  const { start, end } = cycleRange(
    now,
    employee.cycleStartDay ?? DEFAULT_CYCLE_START
  );
  const workDays = workDaysOf(employee);
  const inCycle = entries.filter(
    e => e.start >= start.getTime() && e.start < end.getTime()
  );
  const workedMinutes = inCycle.reduce(
    (sum, e) => sum + entryMinutes(e, now.getTime()),
    0
  );
  // the goal only counts from the employee's first work day
  const first =
    employee.startDate && /^\d{4}-\d{2}-\d{2}$/.test(employee.startDate)
      ? parseDayKey(employee.startDate)
      : null;
  const from = first && first > start ? first : start;
  const workDaysTotal = from < end ? countWorkDays(from, end, workDays) : 0;
  const tomorrow = new Date(startOfDay(now).getTime() + DAY);
  const until = tomorrow < end ? tomorrow : end;
  const workDaysElapsed =
    from < until ? countWorkDays(from, until, workDays) : 0;
  const daily = employee.dailyHours ?? 0;
  const targetMinutes =
    daily > 0
      ? daily * 60 * workDaysTotal
      : Math.max(0, (employee.monthlyHours ?? 0) * 60);
  const expectedMinutes =
    daily > 0
      ? daily * 60 * workDaysElapsed
      : workDaysTotal
        ? (targetMinutes * workDaysElapsed) / workDaysTotal
        : 0;
  const daysWorked = new Set(inCycle.map(e => dayKey(new Date(e.start)))).size;
  return {
    start,
    end,
    workedMinutes,
    targetMinutes,
    expectedMinutes,
    goalPercent:
      targetMinutes > 0 && expectedMinutes > 0
        ? (workedMinutes / expectedMinutes) * 100
        : null,
    cyclePercent:
      targetMinutes > 0 ? (workedMinutes / targetMinutes) * 100 : null,
    workDaysTotal,
    workDaysElapsed,
    workDaysLeft: Math.max(0, workDaysTotal - workDaysElapsed),
    daysWorked,
  };
}

/** Agenda tasks that apply to a day */
export function tasksForDay(tasks: EmployeeAgendaTask[], date: Date) {
  const key = dayKey(date);
  const weekday = date.getDay();
  return tasks
    .filter(t => !t.archived)
    .filter(t =>
      t.kind === 'once'
        ? t.date === key
        : (Array.isArray(t.weekdays) && t.weekdays.length
            ? t.weekdays
            : DEFAULT_WORK_DAYS
          ).includes(weekday)
    )
    .sort(
      (a, b) =>
        (a.time ?? '99:99').localeCompare(b.time ?? '99:99') ||
        (a.order ?? 0) - (b.order ?? 0)
    );
}

export const checkId = (taskId: string, date: string) => `${taskId}:${date}`;

export const formatMinutes = (minutes: number) => {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}h${String(m).padStart(2, '0')}`;
};

export const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });

export const formatDate = (date: Date) =>
  date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** "HH:MM" on the day of `base` → ms */
export function timeOnDay(base: Date, hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    h || 0,
    m || 0
  ).getTime();
}

const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/**
 * Reference moment of the cycle `offset` cycles away from the current one
 * (0 = now; -1 = the last instant of the previous cycle, so its goal counts
 * every work day).
 */
export function cycleRef(now: Date, startDay: number, offset: number) {
  if (offset === 0) return now;
  const { start } = cycleRange(now, startDay);
  const end = new Date(
    start.getFullYear(),
    start.getMonth() + offset + 1,
    start.getDate()
  );
  return new Date(end.getTime() - 1);
}

/** "Novembro/Dezembro" (or "Dezembro" when the cycle fits in one month) */
export function cycleMonthsText(start: Date, end: Date) {
  const last = new Date(end.getTime() - DAY);
  const a = MONTHS[start.getMonth()];
  const b = MONTHS[last.getMonth()];
  return a === b ? a : `${a}/${b}`;
}

/** The day `offset` days away from `now` (00:00, DST-safe) */
export const shiftDay = (now: Date, offset: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
