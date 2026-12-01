// EclipSes: the employee's agenda for one day (today by default).
import { Checkbox, IconButton } from '@affine/component';
import { ArrowLeftSmallIcon, ArrowRightSmallIcon } from '@blocksuite/icons/rc';
import { useMemo, useState } from 'react';

import * as styles from './employee-panel.css';
import { checkId, dayKey, tasksForDay, WEEKDAY_SHORT } from './model';
import { useAgenda } from './use-employees';

const shiftDay = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const dayLabel = (date: Date, today: Date) => {
  const diff = Math.round(
    (new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
      new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate()
      ).getTime()) /
      86400000
  );
  if (diff === 0) return 'Hoje';
  if (diff === -1) return 'Ontem';
  if (diff === 1) return 'Amanhã';
  return `${WEEKDAY_SHORT[date.getDay()]} ${date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  })}`;
};

export const EmployeeAgenda = ({
  employeeId,
  canEdit,
  now,
}: {
  employeeId: string;
  canEdit: boolean;
  now: Date;
}) => {
  const { tasks, checks, addTask, setDone } = useAgenda(employeeId);
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');

  const today = useMemo(
    () => new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    // only changes when the day changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayKey(now)]
  );
  const day = shiftDay(today, offset);
  const key = dayKey(day);
  const list = useMemo(() => tasksForDay(tasks, day), [tasks, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(
    () => new Set(checks.filter(c => c.done).map(c => c.id)),
    [checks]
  );
  const doneCount = list.filter(t => done.has(checkId(t.id, key))).length;

  const submit = () => {
    const name = title.trim();
    if (!name) return;
    addTask({
      title: name,
      kind: 'once',
      date: key,
      time: time || undefined,
      order: Date.now(),
    });
    setTitle('');
    setTime('');
    setAdding(false);
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h3 className={styles.sectionTitle}>
          Agenda
          {list.length ? (
            <span className={styles.muted}>
              {'  '}
              {doneCount}/{list.length}
            </span>
          ) : null}
        </h3>
        <div className={styles.nav}>
          <IconButton
            size="20"
            onClick={() => setOffset(o => o - 1)}
            aria-label="Dia anterior"
          >
            <ArrowLeftSmallIcon />
          </IconButton>
          <button
            type="button"
            className={styles.navLabel}
            onClick={() => setOffset(0)}
            title="Voltar para hoje"
          >
            {dayLabel(day, today)}
          </button>
          <IconButton
            size="20"
            onClick={() => setOffset(o => o + 1)}
            aria-label="Próximo dia"
          >
            <ArrowRightSmallIcon />
          </IconButton>
        </div>
      </div>

      {list.length ? (
        <div className={styles.taskList}>
          {list.map(task => {
            const isDone = done.has(checkId(task.id, key));
            return (
              <label key={task.id} className={styles.task}>
                <Checkbox
                  checked={isDone}
                  disabled={!canEdit}
                  onChange={(_, checked) => setDone(task.id, key, checked)}
                />
                <span className={styles.taskTime}>{task.time ?? ''}</span>
                <span
                  className={
                    isDone
                      ? `${styles.taskTitle} ${styles.taskDone}`
                      : styles.taskTitle
                  }
                  title={task.note ?? task.title}
                >
                  {task.title}
                </span>
                {task.type ? (
                  <span className={styles.tag}>{task.type}</span>
                ) : null}
              </label>
            );
          })}
        </div>
      ) : (
        <div className={styles.empty}>Nenhuma tarefa neste dia.</div>
      )}

      {canEdit ? (
        adding ? (
          <form
            className={styles.addRow}
            onSubmit={e => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              className={`${styles.input} ${styles.addTitle}`}
              placeholder="Nova tarefa"
              value={title}
              autoFocus
              onChange={e => setTitle(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') setAdding(false);
              }}
            />
            <input
              className={`${styles.input} ${styles.addTime}`}
              type="time"
              value={time}
              onChange={e => setTime(e.target.value)}
              aria-label="Horário (opcional)"
            />
            <button type="submit" className={styles.addButton}>
              Adicionar
            </button>
            <button
              type="button"
              className={styles.addButton}
              onClick={() => setAdding(false)}
            >
              Cancelar
            </button>
          </form>
        ) : (
          <button
            type="button"
            className={styles.addButton}
            onClick={() => setAdding(true)}
          >
            {offset === 0 ? '+ tarefa de hoje' : '+ tarefa neste dia'}
          </button>
        )
      ) : null}
    </section>
  );
};
