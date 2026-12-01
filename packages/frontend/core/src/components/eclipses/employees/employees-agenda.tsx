// EclipSes: "Agenda" editor of an employee (recurring or one-day tasks).
import { Button, IconButton, Input } from '@affine/component';
import type { EmployeeAgendaTask } from '@affine/core/modules/db';
import { DeleteIcon, PlusIcon } from '@blocksuite/icons/rc';
import { useCallback, useMemo, useState } from 'react';

import * as styles from './employees-panel.css';
import { DraftInput, EMPTY, WeekdayChips } from './employees-shared';
import { dayKey, DEFAULT_WORK_DAYS, parseDayKey } from './model';
import { useAgenda } from './use-employees';

const weekdaysOf = (task: EmployeeAgendaTask) =>
  Array.isArray(task.weekdays) && task.weekdays.length
    ? task.weekdays
    : DEFAULT_WORK_DAYS;

const TaskRow = ({
  task,
  onUpdate,
  onRemove,
}: {
  task: EmployeeAgendaTask;
  onUpdate: (patch: Partial<EmployeeAgendaTask>) => void;
  onRemove: () => void;
}) => {
  const once = task.kind === 'once';
  const pastDay =
    once && task.date
      ? parseDayKey(task.date) < parseDayKey(dayKey(new Date()))
      : false;
  return (
    <div className={styles.task} style={pastDay ? { opacity: 0.6 } : undefined}>
      <div className={styles.taskTop}>
        <DraftInput
          className={styles.taskTitle}
          value={task.title}
          placeholder="Título da tarefa"
          onCommit={title => title.trim() && onUpdate({ title: title.trim() })}
        />
        <IconButton
          size="20"
          icon={<DeleteIcon />}
          tooltip="Remover tarefa"
          onClick={onRemove}
        />
      </div>
      <div className={styles.taskMeta}>
        <div className={styles.segmented}>
          <button
            type="button"
            className={styles.segment}
            data-active={!once}
            onClick={() =>
              once &&
              onUpdate({
                kind: 'recurring',
                weekdays: weekdaysOf(task),
                date: EMPTY,
              })
            }
          >
            Toda semana
          </button>
          <button
            type="button"
            className={styles.segment}
            data-active={once}
            onClick={() =>
              !once &&
              onUpdate({ kind: 'once', date: task.date || dayKey(new Date()) })
            }
          >
            Um dia só
          </button>
        </div>
        {once ? (
          <DraftInput
            className={styles.dateInput}
            type="date"
            value={task.date ?? ''}
            onCommit={date => date && onUpdate({ date })}
          />
        ) : (
          <WeekdayChips
            value={weekdaysOf(task)}
            onChange={weekdays => weekdays.length && onUpdate({ weekdays })}
          />
        )}
      </div>
      <div className={styles.taskMeta}>
        <label className={styles.row}>
          <span className={styles.label}>Horário</span>
          <DraftInput
            className={styles.timeInput}
            type="time"
            value={task.time ?? ''}
            onCommit={time => onUpdate({ time: time || EMPTY })}
          />
        </label>
        <label className={styles.row}>
          <span className={styles.label}>Tipo</span>
          <DraftInput
            className={styles.typeInput}
            value={task.type ?? ''}
            placeholder="Opcional"
            onCommit={type => onUpdate({ type: type.trim() || EMPTY })}
          />
        </label>
      </div>
    </div>
  );
};

export const EmployeesAgenda = ({ employeeId }: { employeeId: string }) => {
  const { tasks, addTask, updateTask, removeTask } = useAgenda(employeeId);
  const [title, setTitle] = useState('');

  const sorted = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        const ao = a.kind === 'once' ? 1 : 0;
        const bo = b.kind === 'once' ? 1 : 0;
        return (
          ao - bo ||
          (a.date ?? '').localeCompare(b.date ?? '') ||
          (a.time ?? '99:99').localeCompare(b.time ?? '99:99') ||
          (a.order ?? 0) - (b.order ?? 0)
        );
      }),
    [tasks]
  );

  const add = useCallback(
    (kind: 'recurring' | 'once') => {
      const text = title.trim();
      if (!text) return;
      addTask({
        title: text,
        kind,
        ...(kind === 'once'
          ? { date: dayKey(new Date()) }
          : { weekdays: [...DEFAULT_WORK_DAYS] }),
        order: Date.now(),
      });
      setTitle('');
    },
    [addTask, title]
  );

  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>
        <span>Agenda</span>
        <span className={styles.hint}>
          {tasks.length
            ? `${tasks.length} tarefa${tasks.length === 1 ? '' : 's'}`
            : 'Nenhuma tarefa ainda'}
        </span>
      </div>
      {sorted.length ? (
        <div className={styles.taskList}>
          {sorted.map(task => (
            <TaskRow
              key={task.id}
              task={task}
              onUpdate={patch => updateTask(task.id, patch)}
              onRemove={() => removeTask(task.id)}
            />
          ))}
        </div>
      ) : null}
      <div className={styles.row}>
        <Input
          value={title}
          onChange={setTitle}
          onEnter={() => add('recurring')}
          placeholder="Nova tarefa (ex.: Responder tickets)"
          style={{ flex: 1, minWidth: 200 }}
        />
        <Button
          prefix={<PlusIcon />}
          disabled={!title.trim()}
          onClick={() => add('recurring')}
        >
          Toda semana
        </Button>
        <Button disabled={!title.trim()} onClick={() => add('once')}>
          Só hoje
        </Button>
      </div>
    </div>
  );
};
