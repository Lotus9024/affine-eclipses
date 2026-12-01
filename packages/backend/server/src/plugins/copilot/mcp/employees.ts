// EclipSes: employees report for the MCP (same rules as the app:
// packages/frontend/core/src/components/eclipses/employees/model.ts).
const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];

export type EmployeeRow = {
  id: string;
  name?: string;
  brand?: string;
  pageId?: string;
  userId?: string;
  cycleStartDay?: number;
  monthlyHours?: number;
  dailyHours?: number;
  startDate?: string;
  workDays?: number[];
  archived?: boolean;
  /** an AI employee profile (account used by AI agents through the MCP) */
  ai?: boolean;
  /** a person without time clock, shift, hours or goal */
  noClock?: boolean;
};

export type TimeEntryRow = {
  id: string;
  employeeId: string;
  start: number;
  end?: number;
  pauseMinutes?: number;
};

/**
 * Local time of the business (Brazil, UTC-3), so cycles and days match what
 * the team sees in the app.
 */
const OFFSET = -3 * 60 * 60 * 1000;
const local = (ms: number) => new Date(ms + OFFSET);
const fromLocal = (y: number, m: number, d: number) =>
  Date.UTC(y, m, d) - OFFSET;

export function cycleRange(now: number, startDay = 6) {
  const day = Math.min(Math.max(Math.round(startDay) || 1, 1), 28);
  const n = local(now);
  let start = fromLocal(n.getUTCFullYear(), n.getUTCMonth(), day);
  if (now < start)
    start = fromLocal(n.getUTCFullYear(), n.getUTCMonth() - 1, day);
  const s = local(start);
  const end = fromLocal(s.getUTCFullYear(), s.getUTCMonth() + 1, day);
  return { start, end };
}

function countWorkDays(from: number, to: number, workDays: number[]) {
  let count = 0;
  for (let t = from; t < to; t += DAY) {
    if (workDays.includes(local(t).getUTCDay())) count++;
  }
  return count;
}

export function employeeReport(
  employee: EmployeeRow,
  entries: TimeEntryRow[],
  now = Date.now(),
  cyclesBack = 0
) {
  let { start, end } = cycleRange(now, employee.cycleStartDay ?? 6);
  for (let i = 0; i < cyclesBack; i++) {
    ({ start, end } = cycleRange(start - 1, employee.cycleStartDay ?? 6));
  }
  const workDays =
    Array.isArray(employee.workDays) && employee.workDays.length
      ? employee.workDays
      : DEFAULT_WORK_DAYS;
  const mine = entries.filter(
    e => e.employeeId === employee.id && e.start >= start && e.start < end
  );
  const minutes = (e: TimeEntryRow) =>
    Math.max(0, ((e.end ?? now) - e.start) / 60000 - (e.pauseMinutes ?? 0));
  const worked = mine.reduce((sum, e) => sum + minutes(e), 0);
  const firstDay = /^\d{4}-\d{2}-\d{2}$/.test(employee.startDate ?? '')
    ? (() => {
        const [y, m, d] = (employee.startDate as string).split('-').map(Number);
        return fromLocal(y, m - 1, d);
      })()
    : 0;
  const from = Math.max(start, firstDay);
  const total = from < end ? countWorkDays(from, end, workDays) : 0;
  const today = local(now);
  const tomorrow = Math.min(
    end,
    fromLocal(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() + 1
    )
  );
  const elapsed = from < tomorrow ? countWorkDays(from, tomorrow, workDays) : 0;
  const daily = employee.dailyHours ?? 0;
  const target =
    daily > 0
      ? daily * 60 * total
      : Math.max(0, (employee.monthlyHours ?? 0) * 60);
  const expected =
    daily > 0 ? daily * 60 * elapsed : total ? (target * elapsed) / total : 0;
  const hours = (m: number) => Math.round((m / 60) * 100) / 100;
  return {
    employee_id: employee.id,
    name: employee.name,
    brand: employee.brand,
    ai: employee.ai === true,
    no_clock: employee.noClock === true,
    page_id: employee.pageId,
    cycle_start: new Date(start).toISOString(),
    cycle_end: new Date(end).toISOString(),
    hours_worked: hours(worked),
    hours_target: hours(target),
    hours_expected_until_today: hours(expected),
    goal_percent:
      target > 0 && expected > 0
        ? Math.round((worked / expected) * 1000) / 10
        : null,
    cycle_percent:
      target > 0 ? Math.round((worked / target) * 1000) / 10 : null,
    work_days_total: total,
    work_days_elapsed: elapsed,
    days_worked: new Set(
      mine.map(e => local(e.start).toISOString().slice(0, 10))
    ).size,
    open_shift_since: (() => {
      const open = entries.find(
        e =>
          e.employeeId === employee.id &&
          (e.end === undefined || e.end === null)
      );
      return open ? new Date(open.start).toISOString() : null;
    })(),
    records: mine
      .sort((a, b) => a.start - b.start)
      .map(e => ({
        id: e.id,
        start: new Date(e.start).toISOString(),
        end: e.end ? new Date(e.end).toISOString() : null,
        pause_minutes: e.pauseMinutes ?? 0,
        hours: hours(minutes(e)),
      })),
  };
}
