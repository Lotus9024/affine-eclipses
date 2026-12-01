// EclipSes: small dialog to add or edit an agenda task (today, or repeated on
// some weekdays).
import { Button, Modal, Switch } from '@affine/component';
import type { EmployeeAgendaTask } from '@affine/core/modules/db';
import { useEffect, useState } from 'react';

import * as styles from './employee-block.css';
import { EMPTY, WeekdayChips } from './employees-shared';
import { dayKey, DEFAULT_WORK_DAYS } from './model';

export type TaskDraft = Pick<
  EmployeeAgendaTask,
  'title' | 'kind' | 'weekdays' | 'date' | 'time' | 'type'
>;

export const EmployeeTaskDialog = ({
  open,
  task,
  canRepeat,
  onClose,
  onSave,
}: {
  open: boolean;
  /** the task to edit (empty = new task) */
  task?: EmployeeAgendaTask | null;
  /** may make it repeat on weekdays (managers) */
  canRepeat: boolean;
  onClose: () => void;
  onSave: (draft: TaskDraft) => void;
}) => {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>(DEFAULT_WORK_DAYS);

  useEffect(() => {
    if (!open) return;
    const recurring = !!task && task.kind !== 'once';
    setTitle(task?.title ?? '');
    setTime(task?.time ?? '');
    setRepeat(recurring);
    setWeekdays(
      recurring && Array.isArray(task?.weekdays) && task.weekdays.length
        ? task.weekdays
        : [...DEFAULT_WORK_DAYS]
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  const valid = !!title.trim() && (!repeat || weekdays.length > 0);

  const save = () => {
    if (!valid) return;
    onSave({
      title: title.trim(),
      time: time || EMPTY,
      ...(repeat
        ? { kind: 'recurring', weekdays, date: EMPTY }
        : {
            kind: 'once',
            date:
              task?.kind === 'once' && task.date
                ? task.date
                : dayKey(new Date()),
          }),
    });
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title={task ? 'Editar tarefa' : 'Nova tarefa'}
      width={420}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <form
        className={styles.form}
        onSubmit={e => {
          e.preventDefault();
          save();
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            save();
          }
        }}
      >
        <div className={styles.fieldRow}>
          <label className={styles.field} style={{ flex: '1 1 200px' }}>
            Tarefa
            <input
              className={styles.input}
              value={title}
              placeholder="Ex.: Responder tickets"
              autoFocus
              onChange={e => setTitle(e.target.value)}
            />
          </label>
          <label className={styles.field} style={{ flex: '0 0 116px' }}>
            Horário
            <input
              className={styles.input}
              type="time"
              value={time}
              onChange={e => setTime(e.target.value)}
            />
          </label>
        </div>
        {canRepeat ? (
          <div className={styles.field}>
            <div className={styles.switchRow}>
              Repetir toda semana
              <Switch checked={repeat} onChange={setRepeat} />
            </div>
            {repeat ? (
              <WeekdayChips value={weekdays} onChange={setWeekdays} />
            ) : (
              <span className={styles.hint}>Só hoje.</span>
            )}
          </div>
        ) : null}
        <div className={styles.formActions}>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!valid}>
            {task ? 'Salvar' : 'Adicionar'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
