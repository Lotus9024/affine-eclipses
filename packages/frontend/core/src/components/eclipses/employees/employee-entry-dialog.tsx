// EclipSes: small dialog to clock in/out (time prefilled with "now", editable
// in case one forgot) and for a manager to fix a record.
import { Button, Modal } from '@affine/component';
import type { EmployeeTimeEntry } from '@affine/core/modules/db';
import { useEffect, useMemo, useState } from 'react';

import * as styles from './employee-panel.css';
import { dayKey, formatMinutes, parseDayKey, timeOnDay } from './model';

export type EntryDialogMode = 'start' | 'end' | 'edit';

export type EntryDialogResult = {
  start?: number;
  end?: number | null;
  pauseMinutes?: number;
};

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const toMs = (date: string, time: string) =>
  date && time ? timeOnDay(parseDayKey(date), time) : null;

const TITLES: Record<EntryDialogMode, string> = {
  start: 'Começar expediente',
  end: 'Acabar expediente',
  edit: 'Corrigir registro',
};

export const EmployeeEntryDialog = ({
  mode,
  entry,
  onClose,
  onSave,
}: {
  mode: EntryDialogMode | null;
  /** the open record ('end') or the record to fix ('edit') */
  entry?: EmployeeTimeEntry | null;
  onClose: () => void;
  onSave: (result: EntryDialogResult) => void;
}) => {
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endDate, setEndDate] = useState('');
  const [endTime, setEndTime] = useState('');
  const [pause, setPause] = useState('');

  // fill the fields every time the dialog opens
  useEffect(() => {
    if (!mode) return;
    const now = Date.now();
    const start = mode === 'start' ? now : (entry?.start ?? now);
    const end = mode === 'end' ? now : (entry?.end ?? null);
    setStartDate(dayKey(new Date(start)));
    setStartTime(hhmm(start));
    setEndDate(end ? dayKey(new Date(end)) : '');
    setEndTime(end ? hhmm(end) : '');
    setPause(entry?.pauseMinutes ? String(entry.pauseMinutes) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, entry?.id]);

  const startMs = toMs(startDate, startTime);
  const endMs = toMs(endDate || startDate, endTime);
  const pauseMinutes = Math.max(0, Math.round(Number(pause) || 0));

  const problem = useMemo(() => {
    if (!mode) return null;
    if (mode !== 'end' && !startMs) return 'Informe a data e o horário.';
    if (mode === 'end' && !endMs) return 'Informe o horário de saída.';
    if (endMs && startMs && endMs <= startMs) {
      return 'A saída precisa ser depois da entrada.';
    }
    if (endMs && startMs && (endMs - startMs) / 60000 <= pauseMinutes) {
      return 'A pausa é maior que o expediente.';
    }
    const latest = Date.now() + 5 * 60000;
    if ((startMs ?? 0) > latest || (endMs ?? 0) > latest) {
      return 'O horário não pode ser no futuro.';
    }
    return null;
  }, [mode, startMs, endMs, pauseMinutes]);

  const total =
    startMs && endMs && endMs > startMs
      ? (endMs - startMs) / 60000 - pauseMinutes
      : null;

  const save = () => {
    if (problem || !mode) return;
    if (mode === 'start') onSave({ start: startMs ?? Date.now() });
    else if (mode === 'end') onSave({ end: endMs ?? Date.now(), pauseMinutes });
    else
      onSave({
        start: startMs ?? undefined,
        end: endTime ? endMs : null,
        pauseMinutes,
      });
  };

  const showStart = mode !== 'end';
  const showEnd = mode !== 'start';

  return (
    <Modal
      open={!!mode}
      onOpenChange={(open: boolean) => !open && onClose()}
      title={mode ? TITLES[mode] : ''}
      width={420}
      description={
        mode === 'edit'
          ? 'Deixe a saída vazia para manter o expediente em aberto.'
          : 'Já vem com o horário de agora. Ajuste se esqueceu de bater na hora.'
      }
    >
      <div
        className={styles.form}
        onKeyDown={e => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            save();
          }
        }}
      >
        {showStart ? (
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              Data da entrada
              <input
                className={styles.input}
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Entrada
              <input
                className={styles.input}
                type="time"
                value={startTime}
                onChange={e => setStartTime(e.target.value)}
                autoFocus
              />
            </label>
          </div>
        ) : null}
        {showEnd ? (
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              Data da saída
              <input
                className={styles.input}
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Saída
              <input
                className={styles.input}
                type="time"
                value={endTime}
                onChange={e => setEndTime(e.target.value)}
                autoFocus={mode === 'end'}
              />
            </label>
          </div>
        ) : null}
        {showEnd ? (
          <label className={styles.field}>
            Pausa (minutos, opcional)
            <input
              className={styles.input}
              type="number"
              inputMode="numeric"
              min={0}
              step={5}
              placeholder="0"
              value={pause}
              onChange={e => setPause(e.target.value)}
            />
          </label>
        ) : null}
        {problem ? (
          <div className={styles.error}>{problem}</div>
        ) : total !== null ? (
          <div className={styles.muted}>Total: {formatMinutes(total)}</div>
        ) : null}
        <div className={styles.formActions}>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!!problem}>
            {mode === 'start'
              ? 'Começar'
              : mode === 'end'
                ? 'Acabar'
                : 'Salvar'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
