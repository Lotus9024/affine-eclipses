// EclipSes: defaults of the "Pendências" field configuration and the
// description markdown of a new pendência.
import { describe, expect, test } from 'vitest';

import {
  defaultConfig,
  parseConfig,
  type PendencyColumn,
  resolveFields,
} from '../pendency-config';
import { inlineDelta, parseMarkdownBlocks } from '../pendency-markdown';

const col = (name: string, type = 'rich-text'): PendencyColumn => ({
  id: name,
  name,
  type,
});

const buxx = [
  col('Resumo curto', 'title'),
  col('Urgência', 'select'),
  col('Tipo', 'select'),
  col('Usuário'),
  col('Funcionária'),
  col('Informações que temos'),
  col('O que preciso saber'),
  col('Pedido', 'link'),
  col('Responsável'),
  col('Status', 'select'),
  col('Ticket de suporte', 'link'),
  col('Voltar para', 'select'),
];
const mm = [
  col('Urgência', 'select'),
  col('Tipo', 'select'),
  col('Usuário'),
  col('Informações que temos'),
  col('Responsável'),
  col('Status', 'select'),
  col('Sub conta'),
  col('Ticket de suporte', 'link'),
  col('Transação', 'link'),
  col('Visto', 'checkbox'),
  col('Voltar para', 'select'),
];
const form = [
  col('Status', 'select'),
  col('Usuários'),
  col('Volumetria'),
  col('Transações'),
  col('Meds'),
  col('Outras infos'),
  col('Imagens', 'image'),
  col('Ticket de suporte', 'link'),
  col('Responsável'),
  col('Resolvida em', 'date'),
];

const top = (columns: PendencyColumn[]) =>
  resolveFields(columns, null)
    .filter(f => f.top)
    .map(f => f.column.name);

describe('pendency config defaults', () => {
  test('Buxx: only the main fields, in order', () => {
    expect(top(buxx)).toEqual([
      'Responsável',
      'Status',
      'Ticket de suporte',
      'Tipo',
      'Voltar para',
    ]);
  });

  test('MM / Pay suporte: also Transação and Sub conta', () => {
    expect(top(mm)).toEqual([
      'Responsável',
      'Status',
      'Ticket de suporte',
      'Tipo',
      'Voltar para',
      'Transação',
      'Sub conta',
    ]);
  });

  test('Pay formulários keeps the form fields', () => {
    expect(top(form)).toEqual([
      'Responsável',
      'Status',
      'Ticket de suporte',
      'Usuários',
      'Volumetria',
      'Transações',
      'Meds',
      'Outras infos',
      'Imagens',
    ]);
  });

  test('Responsável and Status are always required, even if saved off', () => {
    const saved = parseConfig(
      JSON.stringify({
        version: 1,
        fields: [
          { id: 'Status', top: false, ask: false, required: false },
          { id: 'Tipo', top: true, ask: true, required: true },
        ],
      })
    );
    const fields = resolveFields(mm, saved);
    const status = fields.find(f => f.id === 'Status');
    const responsible = fields.find(f => f.id === 'Responsável');
    expect(status).toMatchObject({ top: true, ask: true, required: true });
    expect(responsible).toMatchObject({ top: true, required: true });
    // saved order first, unknown columns last and hidden
    expect(fields[0].id).toBe('Status');
    expect(fields[1].id).toBe('Tipo');
    expect(fields.find(f => f.id === 'Urgência')?.top).toBe(false);
  });

  // EclipSes: "Voltar para" is a person picker, configurable (not locked)
  test('Voltar para is a person field that can be turned off', () => {
    const fields = resolveFields(buxx, null);
    const returnTo = fields.find(f => f.id === 'Voltar para');
    expect(returnTo).toMatchObject({
      role: 'returnTo',
      locked: false,
      top: true,
      required: false,
    });
    const saved = parseConfig(
      JSON.stringify({
        version: 1,
        fields: [
          { id: 'Voltar para', top: false, ask: false, required: false },
        ],
      })
    );
    expect(
      resolveFields(buxx, saved).find(f => f.id === 'Voltar para')
    ).toMatchObject({ role: 'returnTo', top: false, ask: false });
    // a rich-text "Voltar para" (new bases) is a person too
    expect(resolveFields([col('Voltar para')], null)[0]?.role).toBe('returnTo');
  });

  test('the title column is never a field', () => {
    expect(defaultConfig(buxx).fields.some(f => f.id === 'Resumo curto')).toBe(
      false
    );
  });
});

describe('pendency description markdown', () => {
  test('blocks', () => {
    expect(
      parseMarkdownBlocks('# Caso\n\ntexto\n- item\n1. um\n- [x] feito\n> nota')
    ).toEqual([
      { flavour: 'affine:paragraph', type: 'h1', text: 'Caso' },
      { flavour: 'affine:paragraph', type: 'text', text: 'texto' },
      { flavour: 'affine:list', type: 'bulleted', text: 'item' },
      { flavour: 'affine:list', type: 'numbered', text: 'um' },
      { flavour: 'affine:list', type: 'todo', checked: true, text: 'feito' },
      { flavour: 'affine:paragraph', type: 'quote', text: 'nota' },
    ]);
  });

  test('inline', () => {
    expect(inlineDelta('a **b** `c` [d](https://e.com)')).toEqual([
      { insert: 'a ' },
      { insert: 'b', attributes: { bold: true } },
      { insert: ' ' },
      { insert: 'c', attributes: { code: true } },
      { insert: ' ' },
      { insert: 'd', attributes: { link: 'https://e.com' } },
    ]);
  });
});
