// EclipSes: "Nova pendência" — title, client and the page's own select
// options (urgency, type), written as a new row of the page's database.
import { Button, Input, Modal } from '@affine/component';
import { useEffect, useState } from 'react';

import * as form from '../employees/employee-block.css';
import * as styles from './pendencias-panel.css';
import type {
  PendencyBoard,
  PendencyDraft,
  SelectOption,
} from './use-pendencias';

const Options = ({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: SelectOption[];
  value?: string;
  onChange: (id?: string) => void;
}) =>
  options.length ? (
    <div className={form.field}>
      {label}
      <div className={styles.chips}>
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            className={styles.chip}
            data-selected={option.id === value}
            style={{ background: option.color }}
            onClick={() =>
              onChange(option.id === value ? undefined : option.id)
            }
          >
            {option.value}
          </button>
        ))}
      </div>
    </div>
  ) : null;

export const PendenciaDialog = ({
  open,
  board,
  assignee,
  onClose,
  onCreate,
}: {
  open: boolean;
  board: PendencyBoard;
  /** who gets it (shown as a hint), empty = Sem resgate */
  assignee?: string;
  onClose: () => void;
  onCreate: (draft: PendencyDraft) => void;
}) => {
  const [title, setTitle] = useState('');
  const [client, setClient] = useState('');
  const [urgencyId, setUrgencyId] = useState<string>();
  const [typeId, setTypeId] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setClient('');
    setUrgencyId(undefined);
    setTypeId(undefined);
  }, [open]);

  const valid = !!title.trim();
  const save = () => {
    if (!valid) return;
    onCreate({ title: title.trim(), client: client.trim(), urgencyId, typeId });
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title="Nova pendência"
      width={460}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={form.form}>
        <label className={form.field}>
          Título
          <Input
            value={title}
            placeholder="Ex.: Reembolso do pedido"
            autoFocus
            onChange={setTitle}
            onEnter={save}
          />
        </label>
        <label className={form.field}>
          Cliente
          <Input
            value={client}
            placeholder="Nome ou usuário do cliente"
            onChange={setClient}
            onEnter={save}
          />
        </label>
        <Options
          label="Urgência"
          options={board.urgencyOptions}
          value={urgencyId}
          onChange={setUrgencyId}
        />
        <Options
          label="Tipo"
          options={board.typeOptions}
          value={typeId}
          onChange={setTypeId}
        />
        <span className={form.hint}>
          {assignee ? `Vai para ${assignee}.` : 'Vai para Sem resgate.'}
        </span>
        <div className={form.formActions}>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!valid}>
            Criar
          </Button>
        </div>
      </div>
    </Modal>
  );
};
