// EclipSes: "Nova pendência" — the title, the fields configured as "pedir ao
// criar" (Responsável and Status always, already filled: the open tab's person
// or the viewer, and the first status) and a description written like a page
// (simple markdown that becomes the ticket page content). Written as a new row
// of the page's database by pendencias-panel.tsx. EclipSes: "Voltar para" is
// picked from the same people as Responsável (when asked on create).
import { Button, Checkbox, Input, Menu, Modal } from '@affine/component';
import { MemberIcon } from '@blocksuite/icons/rc';
import { useEffect, useMemo, useState } from 'react';

import * as form from '../employees/employee-block.css';
import * as styles from './pendencias-panel.css';
import type { PendencyField } from './pendency-config';
import {
  OwnerAvatar,
  PeopleMenuItems,
  type Target,
  targetOwner,
  type usePendencyPeople,
} from './pendency-people';
import type {
  PendencyBoard,
  PendencyDraft,
  SelectOption,
} from './use-pendencias';

export type NewPendency = PendencyDraft & {
  /** who gets it (Enviar para) */
  assignee: Target;
  /** markdown body of the ticket page */
  description: string;
  /** EclipSes: "Voltar para" (null: nobody) */
  returnTo: Target;
};

type People = ReturnType<typeof usePendencyPeople>;

const optionsOf = (field: PendencyField): SelectOption[] =>
  Array.isArray(field.column.data?.options)
    ? (field.column.data.options as SelectOption[]).filter(o => o && o.id)
    : [];

const Chips = ({
  options,
  value,
  multiple,
  onChange,
}: {
  options: SelectOption[];
  value: unknown;
  multiple?: boolean;
  onChange: (value: unknown) => void;
}) => {
  const selected = (id: string) =>
    multiple ? Array.isArray(value) && value.includes(id) : value === id;
  return options.length ? (
    <div className={styles.chips}>
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          className={styles.chip}
          data-selected={selected(option.id)}
          style={{ background: option.color }}
          onClick={() => {
            if (multiple) {
              const list = Array.isArray(value) ? (value as string[]) : [];
              onChange(
                list.includes(option.id)
                  ? list.filter(id => id !== option.id)
                  : [...list, option.id]
              );
            } else {
              onChange(selected(option.id) ? undefined : option.id);
            }
          }}
        >
          {option.value}
        </button>
      ))}
    </div>
  ) : (
    <span className={form.hint}>Sem opções (adicione nas configurações).</span>
  );
};

const isEmpty = (field: PendencyField, value: unknown) => {
  if (field.column.type === 'checkbox') return false;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'string') return !value.trim();
  return value === undefined || value === null;
};

const toDateInput = (value: unknown) => {
  if (typeof value !== 'number') return '';
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** column types the dialog can fill (others stay for the database) */
const SUPPORTED = new Set([
  'select',
  'multi-select',
  'rich-text',
  'link',
  'number',
  'date',
  'checkbox',
]);

export const PendenciaDialog = ({
  open,
  board,
  fields,
  people,
  defaultAssignee,
  onClose,
  onCreate,
}: {
  open: boolean;
  board: PendencyBoard;
  fields: PendencyField[];
  people: People;
  /** the open tab's person, or the viewer */
  defaultAssignee: Target;
  onClose: () => void;
  onCreate: (draft: NewPendency) => void;
}) => {
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [assignee, setAssignee] = useState<Target>(defaultAssignee);
  const [returnTo, setReturnTo] = useState<Target>(null);
  const [statusChoice, setStatusChoice] = useState<string>();
  const [description, setDescription] = useState('');
  const [tried, setTried] = useState(false);

  const firstStatus = useMemo(
    () =>
      board.statusOptions.find(o => o.value.trim().toLowerCase() === 'nova') ??
      board.statusOptions[0],
    [board.statusOptions]
  );

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setValues({});
    setAssignee(defaultAssignee);
    setReturnTo(null);
    setStatusChoice(undefined);
    setDescription('');
    setTried(false);
    // reset only when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const asked = useMemo(
    () => fields.filter(f => f.ask && (f.role || SUPPORTED.has(f.column.type))),
    [fields]
  );
  const statusId = statusChoice ?? firstStatus?.id;

  const missing = useMemo(() => {
    const list: string[] = [];
    if (!title.trim()) list.push('Título');
    for (const f of asked) {
      if (!f.required) continue;
      if (f.role === 'responsible') {
        if (!assignee) list.push(f.column.name);
      } else if (f.role === 'returnTo') {
        if (!returnTo) list.push(f.column.name);
      } else if (f.role === 'status') {
        if (!statusId) list.push(f.column.name);
      } else if (isEmpty(f, values[f.id])) {
        list.push(f.column.name);
      }
    }
    return list;
  }, [asked, assignee, returnTo, statusId, title, values]);

  const save = () => {
    setTried(true);
    if (missing.length) return;
    const cells: Record<string, unknown> = {};
    for (const f of asked) {
      if (f.role) continue;
      const value = values[f.id];
      if (isEmpty(f, value)) continue;
      if (f.column.type === 'number') {
        cells[f.id] = Number(value);
      } else {
        cells[f.id] = typeof value === 'string' ? value.trim() : value;
      }
    }
    onCreate({
      title: title.trim(),
      statusId,
      cells,
      assignee,
      description,
      returnTo,
    });
  };

  const set = (id: string, value: unknown) =>
    setValues(prev => ({ ...prev, [id]: value }));

  const personLabel = (target: Target, empty: string) => {
    if (!target) return empty;
    if ('me' in target) return `${people.myName} (você)`;
    if ('employee' in target) return target.employee.name;
    return target.user.name;
  };

  /** EclipSes: Responsável and "Voltar para" — the same people picker */
  const personPicker = (
    f: PendencyField,
    target: Target,
    onSelect: (target: Target) => void,
    empty: string,
    clearLabel?: string
  ) => {
    const owner = targetOwner(target, people);
    return (
      <div key={f.id} className={form.field}>
        {label(f)}
        <Menu
          contentOptions={{ align: 'start' }}
          items={
            <PeopleMenuItems
              team={people.team}
              managers={people.managers}
              // anyone creating can keep it for themselves
              meOption={!people.myEmployee}
              owner={owner}
              mine={!!target && 'me' in target}
              onSelect={onSelect}
              clearLabel={clearLabel}
            />
          }
        >
          <Button
            prefix={owner ? <OwnerAvatar owner={owner} /> : <MemberIcon />}
          >
            {personLabel(target, empty)}
          </Button>
        </Menu>
      </div>
    );
  };

  const label = (f: PendencyField) => (
    <span>
      {f.column.name}
      {f.required ? <span className={styles.required}> *</span> : null}
    </span>
  );

  const renderField = (f: PendencyField) => {
    if (f.role === 'responsible') {
      return personPicker(f, assignee, setAssignee, 'Escolher responsável');
    }
    if (f.role === 'returnTo') {
      return personPicker(
        f,
        returnTo,
        setReturnTo,
        'Ninguém',
        'Tirar "Voltar para"'
      );
    }
    if (f.role === 'status') {
      return (
        <div key={f.id} className={form.field}>
          {label(f)}
          <Chips
            options={board.statusOptions}
            value={statusId}
            onChange={v =>
              setStatusChoice(typeof v === 'string' ? v : firstStatus?.id)
            }
          />
        </div>
      );
    }
    const value = values[f.id];
    switch (f.column.type) {
      case 'select':
      case 'multi-select':
        return (
          <div key={f.id} className={form.field}>
            {label(f)}
            <Chips
              options={optionsOf(f)}
              value={value}
              multiple={f.column.type === 'multi-select'}
              onChange={v => set(f.id, v)}
            />
          </div>
        );
      case 'checkbox':
        return (
          <label key={f.id} className={form.inline}>
            <Checkbox
              checked={value === true}
              onChange={(_, checked) => set(f.id, checked)}
            />
            {label(f)}
          </label>
        );
      case 'date':
        return (
          <label key={f.id} className={form.field}>
            {label(f)}
            <Input
              type="date"
              value={toDateInput(value)}
              onChange={v => {
                const [y, m, d] = v.split('-').map(Number);
                set(
                  f.id,
                  y && m && d ? new Date(y, m - 1, d, 12).getTime() : undefined
                );
              }}
            />
          </label>
        );
      default:
        return (
          <label key={f.id} className={form.field}>
            {label(f)}
            <Input
              value={typeof value === 'string' ? value : ''}
              type={f.column.type === 'number' ? 'number' : 'text'}
              placeholder={f.column.type === 'link' ? 'https://…' : ''}
              onChange={v => set(f.id, v)}
            />
          </label>
        );
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title="Nova pendência"
      width={560}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={form.form}>
        <div className={styles.dialogBody}>
          <label className={form.field}>
            <span>
              Título<span className={styles.required}> *</span>
            </span>
            <Input
              value={title}
              placeholder="Ex.: Reembolso do pedido"
              autoFocus
              onChange={setTitle}
            />
          </label>
          {asked.map(renderField)}
          <label className={form.field}>
            Descrição
            <textarea
              className={styles.textarea}
              value={description}
              placeholder={
                'Escreva como numa página: o que aconteceu, o que já sabemos…\n# título, - lista, 1. lista numerada, - [ ] tarefa, > citação, **negrito**'
              }
              onChange={event => setDescription(event.target.value)}
            />
          </label>
        </div>
        {tried && missing.length ? (
          <span className={form.error}>Preencha: {missing.join(', ')}.</span>
        ) : null}
        <div className={form.formActions}>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            Criar
          </Button>
        </div>
      </div>
    </Modal>
  );
};
