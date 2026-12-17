// EclipSes: settings of a "Pendências" page (gear button of the board). For
// each field of the base: show at the top of a ticket page, ask in "Nova
// pendência", required, and the order; new fields (text, link, select, date,
// checkbox) and the options of select fields (add, rename, remove an unused
// one). Responsável and Status are always shown, asked and required. The
// flags are saved in `docProperties.eclipsesPendencyConfig`; the columns and
// options in the database block itself (pendencias-panel.tsx applies both).
// EclipSes: "Voltar para" is a person field (no options to edit).
import {
  Button,
  Checkbox,
  IconButton,
  Input,
  Menu,
  MenuItem,
  Modal,
} from '@affine/component';
import {
  ArrowDownSmallIcon,
  ArrowUpSmallIcon,
  CloseIcon,
  PlusIcon,
} from '@blocksuite/icons/rc';
import { useMemo, useState } from 'react';

import * as form from '../employees/employee-block.css';
import * as styles from './pendencias-panel.css';
import {
  defaultConfig,
  type PendencyConfig,
  type PendencyField,
  resolveFields,
} from './pendency-config';
import {
  newOption,
  type PendencyBoard,
  type SelectOption,
} from './use-pendencias';

export type ColumnOps = {
  added: {
    tempId: string;
    name: string;
    type: string;
    options?: SelectOption[];
  }[];
  /** new option list of select columns that changed */
  options: Map<string, SelectOption[]>;
};

const TYPES: { type: string; label: string }[] = [
  { type: 'rich-text', label: 'Texto' },
  { type: 'link', label: 'Link' },
  { type: 'select', label: 'Seleção' },
  { type: 'date', label: 'Data' },
  { type: 'checkbox', label: 'Caixa de seleção' },
];

const TYPE_LABEL: Record<string, string> = {
  'rich-text': 'Texto',
  link: 'Link',
  select: 'Seleção',
  'multi-select': 'Seleção múltipla',
  date: 'Data',
  checkbox: 'Caixa',
  number: 'Número',
  image: 'Arquivo',
  progress: 'Progresso',
};

const isSelect = (type: string) => type === 'select' || type === 'multi-select';

type Draft = PendencyField & { options?: SelectOption[]; isNew?: boolean };

const optionsOf = (field: PendencyField): SelectOption[] | undefined =>
  // EclipSes: "Voltar para" picks a person; its options are not edited here
  field.role !== 'returnTo' &&
  isSelect(field.column.type) &&
  Array.isArray(field.column.data?.options)
    ? (field.column.data.options as SelectOption[]).filter(o => o && o.id)
    : undefined;

export const PendencyConfigDialog = ({
  open,
  board,
  fields,
  saved,
  onClose,
  onSave,
}: {
  open: boolean;
  board: PendencyBoard;
  fields: PendencyField[];
  /** a configuration is saved (otherwise the defaults are shown) */
  saved: boolean;
  onClose: () => void;
  onSave: (config: PendencyConfig, ops: ColumnOps) => void;
}) => {
  const [list, setList] = useState<Draft[]>(() =>
    fields.map(f => ({ ...f, options: optionsOf(f) }))
  );
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('rich-text');

  /** how many rows use each option (an option in use cannot be removed) */
  const usage = useMemo(() => {
    const count = new Map<string, number>();
    const cells = (board.model.props.cells ?? {}) as Record<
      string,
      Record<string, { value?: unknown }>
    >;
    for (const row of Object.values(cells)) {
      for (const cell of Object.values(row ?? {})) {
        const value = cell?.value;
        const ids = Array.isArray(value) ? value : [value];
        for (const id of ids) {
          if (typeof id === 'string') count.set(id, (count.get(id) ?? 0) + 1);
        }
      }
    }
    return count;
  }, [board]);

  const patch = (id: string, change: Partial<Draft>) =>
    setList(prev => prev.map(f => (f.id === id ? { ...f, ...change } : f)));

  const move = (index: number, delta: number) =>
    setList(prev => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const addField = () => {
    const name = newName.trim();
    if (!name) return;
    const id = `new:${Date.now()}`;
    setList(prev => [
      ...prev,
      {
        id,
        column: { id, name, type: newType, data: {} },
        locked: false,
        top: true,
        ask: true,
        required: false,
        options: isSelect(newType) ? [] : undefined,
        isNew: true,
      },
    ]);
    setNewName('');
  };

  const restoreDefaults = () => {
    const defaults = resolveFields(board.columns, defaultConfig(board.columns));
    setList(prev => {
      const byId = new Map(prev.map(f => [f.id, f]));
      const known: Draft[] = defaults.map(d => ({
        ...d,
        options: byId.get(d.id)?.options,
      }));
      return [...known, ...prev.filter(f => f.isNew)];
    });
  };

  const save = () => {
    const ops: ColumnOps = { added: [], options: new Map() };
    for (const f of list) {
      if (f.isNew) {
        ops.added.push({
          tempId: f.id,
          name: f.column.name,
          type: f.column.type,
          options: f.options
            ?.map(o => ({ ...o, value: o.value.trim() }))
            .filter(o => o.value),
        });
        continue;
      }
      if (!f.options) continue;
      const before = JSON.stringify(optionsOf(f) ?? []);
      const cleaned = f.options
        .map(o => ({ ...o, value: o.value.trim() }))
        .filter(o => o.value);
      if (JSON.stringify(cleaned) !== before) ops.options.set(f.id, cleaned);
    }
    onSave(
      {
        version: 1,
        fields: list.map(f => ({
          id: f.id,
          top: f.locked || f.top,
          ask: f.locked || f.ask,
          required: f.locked || f.required,
        })),
      },
      ops
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title="Configurar pendências"
      description={
        saved
          ? 'Campos de cada pendência desta página.'
          : 'Campos de cada pendência desta página (configuração padrão, ainda não salva).'
      }
      width={640}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={form.form}>
        <span className={form.hint}>
          Topo: aparece no início da página da pendência. Pedir ao criar:
          aparece em “Nova pendência”. Responsável e Status são sempre
          obrigatórios. Voltar para escolhe uma pessoa, como o Responsável.
        </span>
        <div className={styles.configList}>
          {list.map((f, index) => (
            <div key={f.id} className={styles.configRow}>
              <div className={styles.configHead}>
                <span className={styles.configName}>{f.column.name}</span>
                <span className={styles.configType}>
                  {f.isNew ? 'novo · ' : ''}
                  {f.role === 'returnTo'
                    ? 'Pessoa'
                    : (TYPE_LABEL[f.column.type] ?? f.column.type)}
                </span>
                <IconButton
                  size="16"
                  tooltip="Subir"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUpSmallIcon />
                </IconButton>
                <IconButton
                  size="16"
                  tooltip="Descer"
                  disabled={index === list.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDownSmallIcon />
                </IconButton>
              </div>
              <div className={styles.configFlags}>
                {(
                  [
                    ['top', 'Mostrar no topo'],
                    ['ask', 'Pedir ao criar'],
                    ['required', 'Obrigatório'],
                  ] as const
                ).map(([key, text]) => (
                  <label
                    key={key}
                    className={styles.configFlag}
                    data-disabled={f.locked}
                  >
                    <Checkbox
                      checked={f.locked || f[key]}
                      disabled={f.locked}
                      onChange={(_, checked) => {
                        if (f.locked) return;
                        // a required field is asked on create
                        if (key === 'required' && checked) {
                          patch(f.id, { required: true, ask: true });
                        } else if (key === 'ask' && !checked) {
                          patch(f.id, { ask: false, required: false });
                        } else {
                          patch(f.id, { [key]: checked });
                        }
                      }}
                    />
                    {text}
                  </label>
                ))}
              </div>
              {f.options ? (
                <div className={styles.configOptions}>
                  {f.options.map(option => {
                    const used = usage.get(option.id) ?? 0;
                    return (
                      <span
                        key={option.id}
                        className={styles.configOption}
                        style={{ background: option.color }}
                      >
                        <input
                          className={styles.configOptionInput}
                          value={option.value}
                          size={Math.max(option.value.length, 3)}
                          aria-label="Nome da opção"
                          onChange={event =>
                            patch(f.id, {
                              options: (f.options ?? []).map(o =>
                                o.id === option.id
                                  ? { ...o, value: event.target.value }
                                  : o
                              ),
                            })
                          }
                        />
                        <IconButton
                          size="12"
                          disabled={used > 0}
                          tooltip={
                            used > 0
                              ? `Em uso em ${used} pendência(s)`
                              : 'Remover opção'
                          }
                          onClick={() =>
                            patch(f.id, {
                              options: (f.options ?? []).filter(
                                o => o.id !== option.id
                              ),
                            })
                          }
                        >
                          <CloseIcon />
                        </IconButton>
                      </span>
                    );
                  })}
                  <Button
                    prefix={<PlusIcon />}
                    onClick={() =>
                      patch(f.id, {
                        options: [
                          ...(f.options ?? []),
                          newOption('Nova opção'),
                        ],
                      })
                    }
                  >
                    Opção
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
        <div className={styles.configNew}>
          <Input
            value={newName}
            placeholder="Nome do campo novo"
            onChange={setNewName}
            onEnter={addField}
          />
          <Menu
            items={TYPES.map(t => (
              <MenuItem
                key={t.type}
                selected={t.type === newType}
                onSelect={() => setNewType(t.type)}
              >
                {t.label}
              </MenuItem>
            ))}
          >
            <Button>{TYPE_LABEL[newType] ?? newType}</Button>
          </Menu>
          <Button
            prefix={<PlusIcon />}
            disabled={!newName.trim()}
            onClick={addField}
          >
            Adicionar campo
          </Button>
        </div>
        <div className={form.formActions}>
          <Button onClick={restoreDefaults}>Restaurar padrão</Button>
          <span style={{ flex: 1 }} />
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            Salvar
          </Button>
        </div>
      </div>
    </Modal>
  );
};
