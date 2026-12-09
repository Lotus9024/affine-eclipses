// EclipSes: one employee's block, used on the "Funcionários" page and on the
// employee's own page — header (photo, name, today), 3 small cards (clock,
// hours, % of the goal), the day's Agenda and a short Expediente summary.
// An AI employee only shows the Agenda (no clock, hours, goal or shift).
import {
  Button,
  Checkbox,
  IconButton,
  Menu,
  MenuItem,
  useConfirmModal,
} from '@affine/component';
import type {
  Employee,
  EmployeeAgendaTask,
  EmployeeTimeEntry,
} from '@affine/core/modules/db';
import {
  ArrowLeftSmallIcon,
  ArrowRightSmallIcon,
  DeleteIcon,
  EditIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SettingsIcon,
} from '@blocksuite/icons/rc';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import * as styles from './employee-block.css';
import { EmployeeConfigDialog } from './employee-config-dialog';
import {
  type EntryDialogMode,
  type EntryDialogResult,
  EmployeeEntryDialog,
} from './employee-entry-dialog';
import { Collapse, CollapseButton } from './employee-pickers';
import { EmployeeTaskDialog, type TaskDraft } from './employee-task-dialog';
import { AiBadge, EmployeePhoto } from './employees-shared';
import {
  checkId,
  cycleRef,
  cycleSummary,
  dayKey,
  DEFAULT_CYCLE_START,
  DEFAULT_WORK_DAYS,
  entryMinutes,
  formatDate,
  formatMinutes,
  formatTime,
  openEntry,
  shiftDay,
  tasksForDay,
  WEEKDAY_SHORT,
  workDaysOf,
} from './model';
import {
  useAgenda,
  useEmployees,
  useTimeEntries,
  useViewer,
} from './use-employees';

/** The current time, refreshed at every minute change */
export const useNow = () => {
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

// ---- collapsed parts, kept per employee in this browser
const storageKey = (employeeId: string) =>
  `eclipses:employee-block:${employeeId}`;

const readCollapsed = (employeeId: string): Record<string, boolean> => {
  try {
    const raw = localStorage.getItem(storageKey(employeeId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const useCollapsed = (employeeId: string, part: string, fallback: boolean) => {
  const [collapsed, setCollapsed] = useState(
    () => readCollapsed(employeeId)[part] ?? fallback
  );
  const toggle = useCallback(() => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(
        storageKey(employeeId),
        JSON.stringify({ ...readCollapsed(employeeId), [part]: next })
      );
    } catch {
      // private mode / blocked storage: only this session remembers
    }
  }, [collapsed, employeeId, part]);
  return [collapsed, toggle] as const;
};

// ---- small helpers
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

export const workDaysText = (days: number[]) => {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join() === DEFAULT_WORK_DAYS.join()) return 'Seg a Sáb';
  if (sorted.join() === '1,2,3,4,5') return 'Seg a Sex';
  if (sorted.join() === '0,1,2,3,4,5,6') return 'Todos os dias';
  return sorted.map(d => WEEKDAY_SHORT[d]).join(', ');
};

const todayText = (now: Date) =>
  now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

const Section = ({
  employeeId,
  part,
  title,
  extra,
  children,
}: {
  employeeId: string;
  part: string;
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) => {
  const [collapsed, toggle] = useCollapsed(employeeId, part, false);
  return (
    <section>
      <div className={styles.sectionHead} onClick={toggle}>
        <span className={styles.sectionTitle}>
          {title}
          {extra ? <span className={styles.sectionCount}>{extra}</span> : null}
        </span>
        <CollapseButton
          collapsed={collapsed}
          onClick={toggle}
          label={collapsed ? `Mostrar ${title}` : `Recolher ${title}`}
        />
      </div>
      <Collapse collapsed={collapsed} className={styles.sectionBody}>
        {children}
      </Collapse>
    </section>
  );
};

// ---- agenda of today
const TaskRow = ({
  task,
  done,
  canCheck,
  canManage,
  onCheck,
  onEdit,
  onRemove,
}: {
  task: EmployeeAgendaTask;
  done: boolean;
  canCheck: boolean;
  canManage: boolean;
  onCheck: (done: boolean) => void;
  onEdit: () => void;
  onRemove: () => void;
}) => {
  const meta = [task.type, task.time].filter(Boolean).join(' · ');
  return (
    <div className={styles.task}>
      <Checkbox
        checked={done}
        disabled={!canCheck}
        onChange={(_, checked) => onCheck(checked)}
      />
      <span
        className={
          done ? `${styles.taskTitle} ${styles.taskDone}` : styles.taskTitle
        }
        title={task.note ?? task.title}
        onClick={() => canCheck && onCheck(!done)}
      >
        {task.title}
      </span>
      {meta ? <span className={styles.taskMeta}>{meta}</span> : null}
      {canManage ? (
        <Menu
          items={
            <>
              <MenuItem prefixIcon={<EditIcon />} onSelect={onEdit}>
                Editar
              </MenuItem>
              <MenuItem
                type="danger"
                prefixIcon={<DeleteIcon />}
                onSelect={onRemove}
              >
                Remover
              </MenuItem>
            </>
          }
        >
          <IconButton
            className={styles.taskMenu}
            size="16"
            icon={<MoreHorizontalIcon />}
            aria-label="Ações da tarefa"
          />
        </Menu>
      ) : null}
    </div>
  );
};

const AgendaSection = ({
  employeeId,
  now,
  isToday = true,
  canAct,
  isManager,
}: {
  employeeId: string;
  /** the day shown (today, or a past day picked on the employee's page) */
  now: Date;
  isToday?: boolean;
  canAct: boolean;
  isManager: boolean;
}) => {
  const { tasks, checks, addTask, updateTask, removeTask, setDone } =
    useAgenda(employeeId);
  const { openConfirmModal } = useConfirmModal();
  const [dialog, setDialog] = useState<{
    task: EmployeeAgendaTask | null;
  } | null>(null);

  const key = dayKey(now);
  const list = useMemo(
    () => tasksForDay(tasks, now),
    // only changes with the tasks or the day
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, key]
  );
  const done = useMemo(
    () => new Set(checks.filter(c => c.done).map(c => c.id)),
    [checks]
  );
  const doneCount = list.filter(t => done.has(checkId(t.id, key))).length;

  const save = (draft: TaskDraft) => {
    if (dialog?.task) updateTask(dialog.task.id, draft);
    else addTask({ ...draft, order: Date.now() });
    setDialog(null);
  };

  const askRemove = (task: EmployeeAgendaTask) =>
    openConfirmModal({
      title: 'Remover tarefa?',
      description:
        task.kind === 'once'
          ? `"${task.title}" sai da agenda.`
          : `"${task.title}" sai da agenda de todos os dias.`,
      confirmText: 'Remover',
      cancelText: 'Cancelar',
      confirmButtonOptions: { variant: 'error' },
      onConfirm: () => removeTask(task.id),
    });

  return (
    <Section
      employeeId={employeeId}
      part="agenda"
      title="Agenda"
      extra={list.length ? `${doneCount}/${list.length}` : null}
    >
      {list.length ? (
        <div className={styles.taskList}>
          {list.map(task => (
            <TaskRow
              key={task.id}
              task={task}
              done={done.has(checkId(task.id, key))}
              canCheck={canAct}
              canManage={isManager}
              onCheck={value => setDone(task.id, key, value)}
              onEdit={() => setDialog({ task })}
              onRemove={() => askRemove(task)}
            />
          ))}
        </div>
      ) : null}
      <div className={styles.sectionFoot}>
        <span className={styles.empty}>
          {list.length
            ? ''
            : isToday
              ? 'Nenhuma tarefa hoje.'
              : 'Nenhuma tarefa neste dia.'}
        </span>
        {canAct ? (
          <Button
            prefix={<PlusIcon />}
            onClick={() => setDialog({ task: null })}
          >
            Nova
          </Button>
        ) : null}
      </div>
      <EmployeeTaskDialog
        open={!!dialog}
        task={dialog?.task}
        canRepeat={isManager}
        day={key}
        onClose={() => setDialog(null)}
        onSave={save}
      />
    </Section>
  );
};

// ---- the block
export const EmployeeBlock = ({
  employee,
  variant,
  defaultCollapsed = false,
  cycleOffset = 0,
  menu,
}: {
  employee: Employee;
  /** 'list' = on "Funcionários" (photo + name); 'page' = on its own page */
  variant: 'list' | 'page';
  defaultCollapsed?: boolean;
  /** cycle picked on "Funcionários" (0 = current, -1 = previous…) */
  cycleOffset?: number;
  /** items of the header's "⋯" menu */
  menu?: ReactNode;
}) => {
  const employeeId = employee.id;
  const { entries, add, update, remove } = useTimeEntries(employeeId);
  const { update: updateEmployee } = useEmployees();
  const viewer = useViewer();
  const now = useNow();
  const [collapsed, toggle] = useCollapsed(
    employeeId,
    variant === 'page' ? 'page' : 'block',
    defaultCollapsed
  );

  const [dialog, setDialog] = useState<EntryDialogMode | null>(null);
  const [editing, setEditing] = useState<EmployeeTimeEntry | null>(null);
  const [config, setConfig] = useState(false);
  // the shift settings live only on "Funcionários", for managers
  const isAi = !!employee.ai;
  // AI employees and people marked "Sem ponto": no clock, hours, goal or shift
  const noClock = isAi || !!employee.noClock;
  const canConfig = variant === 'list' && viewer.isManager && !noClock;

  // day shown on the employee's own page: today, or a past day to check off
  // the agenda later (a shift that ends at 1h is often marked the next day)
  const [dayOffset, setDayOffset] = useState(0);
  const day = useMemo(
    () => (dayOffset ? shiftDay(now, dayOffset) : now),
    [now, dayOffset]
  );

  const current = useMemo(() => openEntry(entries), [entries]);
  const summary = useMemo(
    () =>
      cycleSummary(
        employee,
        entries,
        cycleRef(
          now,
          employee.cycleStartDay ?? DEFAULT_CYCLE_START,
          cycleOffset
        )
      ),
    [cycleOffset, employee, entries, now]
  );
  const isSelf = !!employee.userId && employee.userId === viewer.userId;
  const canAct = isSelf || viewer.isManager;
  const hasGoal = summary.targetMinutes > 0;
  const tone = toneOf(summary.goalPercent);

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

  const last = entries[0];
  const lastDay = new Date(summary.end.getTime() - 86400000);
  const days = workDaysText(workDaysOf(employee));
  const shift =
    employee.dayStart && employee.dayEnd
      ? `${employee.dayStart}–${employee.dayEnd}`
      : null;
  const left = summary.workDaysLeft;
  const today = todayText(now);

  return (
    <div
      className={styles.block}
      data-framed={variant === 'list'}
      data-eclipses-employee-block={employeeId}
    >
      <div className={styles.head} onClick={toggle}>
        {variant === 'list' ? (
          <EmployeePhoto
            photo={employee.photo}
            name={employee.name}
            className={styles.photo}
          />
        ) : null}
        {variant === 'list' ? (
          <div className={styles.headText}>
            <span className={styles.nameLine}>
              <span className={styles.name}>{employee.name}</span>
              {isAi ? <AiBadge large /> : null}
            </span>
            <span className={styles.date}>{today}</span>
          </div>
        ) : (
          <div className={styles.headText}>
            <span
              className={styles.nameLine}
              onClick={e => e.stopPropagation()}
            >
              <IconButton
                size="24"
                icon={<ArrowLeftSmallIcon />}
                onClick={() => setDayOffset(o => o - 1)}
                aria-label="Dia anterior"
              />
              <span className={styles.name}>Dia {day.getDate()}</span>
              <IconButton
                size="24"
                icon={<ArrowRightSmallIcon />}
                disabled={dayOffset >= 0}
                onClick={() => setDayOffset(o => Math.min(0, o + 1))}
                aria-label="Próximo dia"
              />
              {isAi ? <AiBadge large /> : null}
            </span>
            <span className={styles.date}>
              {dayOffset === 0 ? `Hoje, ${today}` : todayText(day)}
              {dayOffset ? (
                <button
                  type="button"
                  className={styles.backToday}
                  onClick={e => {
                    e.stopPropagation();
                    setDayOffset(0);
                  }}
                >
                  Voltar para hoje
                </button>
              ) : null}
            </span>
          </div>
        )}
        <div className={styles.headActions} onClick={e => e.stopPropagation()}>
          {menu ? (
            <Menu items={menu}>
              <IconButton
                size="24"
                icon={<MoreHorizontalIcon />}
                aria-label="Mais ações"
              />
            </Menu>
          ) : null}
          <CollapseButton
            size="24"
            collapsed={collapsed}
            onClick={toggle}
            label={collapsed ? 'Mostrar' : 'Recolher'}
          />
        </div>
      </div>

      <Collapse collapsed={collapsed} className={styles.body}>
        {noClock ? null : (
          <>
            <div className={styles.cards}>
              <div className={styles.card}>
                <span className={styles.cardLabel}>Ponto</span>
                <span className={styles.cardValue}>
                  <span
                    className={
                      current ? `${styles.dot} ${styles.dotLive}` : styles.dot
                    }
                  />
                  <span className={styles.cardStatus}>
                    {current ? 'Ativo' : 'Fora'}
                  </span>
                </span>
                <span className={styles.cardSub}>
                  {current
                    ? `desde ${formatTime(current.start)} · ${formatMinutes(
                        entryMinutes(current, now.getTime())
                      )}`
                    : last?.end
                      ? `último ${formatDate(new Date(last.start))}`
                      : 'sem registros'}
                </span>
                {/* clocking in/out only on the employee's own page */}
                {canAct && variant === 'page' ? (
                  <Button
                    variant="primary"
                    className={styles.clockButton}
                    onClick={() => setDialog(current ? 'end' : 'start')}
                  >
                    {current ? 'Acabar' : 'Começar'}
                  </Button>
                ) : null}
              </div>
              <div className={styles.card}>
                <span className={styles.cardLabel}>Horas</span>
                <span className={styles.cardValue}>
                  {formatMinutes(summary.workedMinutes)}
                </span>
                <span className={styles.cardSub}>
                  {hasGoal ? `de ${hours(summary.targetMinutes)}` : 'sem meta'}
                </span>
              </div>
              <div className={styles.card}>
                <span className={styles.cardLabel}>Meta</span>
                <span className={`${styles.cardValue} ${styles.tone[tone]}`}>
                  {summary.goalPercent === null
                    ? '—'
                    : `${Math.round(summary.goalPercent)}%`}
                </span>
                <span className={styles.cardSub}>
                  {hasGoal
                    ? `esperado ${Math.round(summary.expectedMinutes / 60)}h`
                    : 'sem meta'}
                </span>
              </div>
            </div>

            <div className={styles.divider} />
          </>
        )}
        {employee.noAgenda ? null : (
          <AgendaSection
            employeeId={employeeId}
            now={day}
            isToday={dayOffset === 0}
            canAct={canAct}
            isManager={viewer.isManager}
          />
        )}

        {noClock ? null : (
          <>
            {employee.noAgenda ? null : <div className={styles.divider} />}
            <Section employeeId={employeeId} part="shift" title="Expediente">
              <div className={styles.sectionFoot}>
                <div className={styles.lines}>
                  <span>
                    <span className={styles.lineStrong}>
                      Ciclo {formatDate(summary.start)} – {formatDate(lastDay)}
                    </span>
                    {' · '}
                    {cycleOffset < 0
                      ? `ciclo encerrado · ${summary.daysWorked} ${
                          summary.daysWorked === 1
                            ? 'dia trabalhado'
                            : 'dias trabalhados'
                        }`
                      : left === 1
                        ? '1 dia de expediente restante'
                        : `${left} dias de expediente restantes`}
                  </span>
                  <span>
                    {shift ? (
                      <>
                        Turno habitual{' '}
                        <span className={styles.lineStrong}>{shift}</span> ·{' '}
                        {days}
                      </>
                    ) : (
                      <>Expediente {days}</>
                    )}
                  </span>
                  {viewer.isManager && !employee.userId ? (
                    <span className={styles.warnText}>Sem conta vinculada</span>
                  ) : null}
                </div>
                {canConfig ? (
                  <Button
                    prefix={<SettingsIcon />}
                    onClick={() => setConfig(true)}
                  >
                    Config
                  </Button>
                ) : null}
              </div>
            </Section>
          </>
        )}
      </Collapse>

      {canConfig ? (
        <EmployeeConfigDialog
          open={config}
          onClose={() => setConfig(false)}
          employee={employee}
          entries={entries}
          now={now}
          onUpdate={patch => updateEmployee(employeeId, patch)}
          onEditEntry={entry => {
            setEditing(entry);
            setDialog('edit');
          }}
          onRemoveEntry={remove}
        />
      ) : null}
      {noClock ? null : (
        <EmployeeEntryDialog
          mode={dialog}
          entry={
            dialog === 'edit' ? editing : dialog === 'end' ? current : null
          }
          onClose={closeDialog}
          onSave={onSave}
        />
      )}
    </div>
  );
};
