// EclipSes: contabilidade geral — assinatura HMAC do contrato, agrupamento das notas (porte do
// `planGrouped` da MM), junção das transações e ZIP do mês.
import { createHash, createHmac } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

import test from 'ava';

import {
  EmitterClient,
  emitterSignature,
  type EmitterTransaction,
  type FetchLike,
  signedHeaders,
} from '../emitter-client';
import { FieldCrypto, noteAad, parseEncryptionKey } from '../field-crypto';
import {
  type BillableItem,
  groupedDescription,
  lastDayOfMonth,
  monthStatus,
  noteDescription,
  planGrouped,
  validTaker,
} from '../plan';
import { decodeCursor, encodeCursor, mergePages } from '../transactions';
import { buildZip, crc32 } from '../zip';

const SECRET = 's'.repeat(40);

// ------------------------------------------------------------------ HMAC

test('assinatura segue o contrato: METHOD, caminho com query, timestamp, nonce e hash do corpo', t => {
  const body = '{"noteId":"n1","itemIds":["a"]}';
  const expected = createHmac('sha256', SECRET)
    .update(
      [
        'POST',
        '/internal/emitter/v1/claims',
        '1764547200000',
        'abcdefghijklmnopqrstuvwx',
        createHash('sha256').update(body).digest('hex'),
      ].join('\n')
    )
    .digest('hex');
  t.is(
    emitterSignature({
      secret: SECRET,
      method: 'post',
      pathWithQuery: '/internal/emitter/v1/claims',
      timestamp: '1764547200000',
      nonce: 'abcdefghijklmnopqrstuvwx',
      body,
    }),
    expected
  );
  // GET: corpo vazio = sha256 da string vazia
  const get = signedHeaders({
    secret: SECRET,
    method: 'GET',
    pathWithQuery: '/internal/emitter/v1/summary',
    body: '',
    now: 1764547200000,
    nonce: 'n'.repeat(24),
  });
  t.is(get['x-emitter-timestamp'], '1764547200000');
  t.is(get['x-emitter-timestamp'].length, 13);
  t.is(
    get['x-emitter-signature'],
    createHmac('sha256', SECRET)
      .update(
        `GET\n/internal/emitter/v1/summary\n1764547200000\n${'n'.repeat(24)}\n${createHash('sha256').update('').digest('hex')}`
      )
      .digest('hex')
  );
  const nonce = signedHeaders({
    secret: SECRET,
    method: 'GET',
    pathWithQuery: '/',
    body: '',
  })['x-emitter-nonce'];
  t.regex(nonce, /^[A-Za-z0-9_-]{24,100}$/);
});

test('cliente assina o caminho exato com a query e os bytes exatos do corpo', async t => {
  const calls: Array<{ url: string; init: Parameters<FetchLike>[1] }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/billable'))
      return {
        status: 200,
        text: async () =>
          JSON.stringify({
            company: 'MM',
            month: '2026-11',
            serviceCode: '100501',
            items: [
              {
                itemId: 'i1',
                occurredAt: '2026-11-02T10:00:00Z',
                feeCents: 120,
                groupKey: 'discord:1',
                taker: null,
                invoiced: false,
              },
            ],
          }),
      };
    return {
      status: 200,
      text: async () => JSON.stringify({ claimed: ['i1'], conflicts: [] }),
    };
  };
  const client = new EmitterClient(
    'MM',
    'https://mm.example.com/',
    SECRET,
    fetchImpl
  );
  const billable = await client.billable('2026-11');
  t.is(billable.items.length, 1);
  const get = calls[0]!;
  t.is(
    get.url,
    'https://mm.example.com/internal/emitter/v1/billable?month=2026-11'
  );
  t.is(
    get.init.headers['x-emitter-signature'],
    emitterSignature({
      secret: SECRET,
      method: 'GET',
      pathWithQuery: '/internal/emitter/v1/billable?month=2026-11',
      timestamp: get.init.headers['x-emitter-timestamp']!,
      nonce: get.init.headers['x-emitter-nonce']!,
      body: '',
    })
  );
  const claim = await client.claim({
    noteId: 'n1',
    environment: 'HOMOLOGACAO',
    itemIds: ['i1'],
  });
  t.deepEqual(claim, { claimed: ['i1'], conflicts: [] });
  const post = calls[1]!;
  t.is(post.init.method, 'POST');
  t.is(
    post.init.headers['x-emitter-signature'],
    emitterSignature({
      secret: SECRET,
      method: 'POST',
      pathWithQuery: '/internal/emitter/v1/claims',
      timestamp: post.init.headers['x-emitter-timestamp']!,
      nonce: post.init.headers['x-emitter-nonce']!,
      body: post.init.body!,
    })
  );
});

test('cliente recusa resposta de erro e mês diferente', async t => {
  const unauthorized = new EmitterClient(
    'PAY',
    'https://pay.example.com',
    SECRET,
    async () => ({
      status: 401,
      text: async () => '{"error":"UNAUTHORIZED"}',
    })
  );
  const error = await t.throwsAsync(() => unauthorized.summary());
  t.regex(error!.message, /PAY.*401.*UNAUTHORIZED/);
  const wrongMonth = new EmitterClient(
    'MM',
    'https://mm.example.com',
    SECRET,
    async () => ({
      status: 200,
      text: async () => '{"month":"2026-10","items":[]}',
    })
  );
  await t.throwsAsync(() => wrongMonth.billable('2026-11'), {
    message: /faturáveis inválidos/,
  });
});

// --------------------------------------------------------------- planGrouped

const MARIA = { document: '52998224725', name: 'Maria' };
const JOAO = { document: '11144477735', name: 'João' };

function item(partial: Partial<BillableItem> & Pick<BillableItem, 'itemId'>) {
  return {
    company: 'MM',
    occurredAt: '2026-11-02T10:00:00Z',
    feeCents: 100,
    groupKey: 'discord:1',
    taker: null,
    invoiced: false,
    ...partial,
  } as BillableItem;
}

test('MM e Pay da mesma pessoa (Discord) somam na mesma nota, tomador do KYC da Pay', t => {
  const plan = planGrouped(
    [
      item({ itemId: 'm1', feeCents: 120, taker: JOAO }),
      item({ itemId: 'm2', feeCents: 80, taker: JOAO }),
      item({ itemId: 'p1', company: 'PAY', feeCents: 50, taker: MARIA }),
    ],
    '100501'
  );
  t.is(plan.notes.length, 1);
  const note = plan.notes[0]!;
  t.deepEqual(note.taker, MARIA, 'o KYC da Pay vence o documento dos PIX');
  t.is(note.amountCents, 250);
  t.deepEqual(note.companyCents, { MM: 200, PAY: 50, TRADES: 0 });
  t.is(note.operations, 3);
  t.deepEqual(note.companyOperations, { MM: 2, PAY: 1, TRADES: 0 });
  t.is(note.serviceCode, '100501');
  t.is(plan.preview.totalCents, 250);
  t.deepEqual(plan.preview.companyItems, { MM: 2, PAY: 1, TRADES: 0 });
});

test('documento mais frequente, já faturados só ajudam a achar o documento', t => {
  const plan = planGrouped(
    [
      item({ itemId: 'a', taker: JOAO, invoiced: true }),
      item({ itemId: 'b', taker: JOAO, invoiced: true }),
      item({ itemId: 'c', taker: MARIA }),
      item({ itemId: 'd', taker: null, feeCents: 0 }),
    ],
    '100501'
  );
  t.is(plan.preview.skippedInvoiced, 2);
  t.is(plan.notes.length, 1);
  t.deepEqual(plan.notes[0]!.taker, JOAO);
  t.is(plan.notes[0]!.amountCents, 100);
  t.deepEqual(
    plan.notes[0]!.items.map(entry => entry.itemId),
    ['c']
  );
});

test('pessoas com o mesmo documento somam; sem documento vão para a nota única', t => {
  const plan = planGrouped(
    [
      item({ itemId: 'a', groupKey: 'discord:1', taker: MARIA, feeCents: 10 }),
      item({ itemId: 'b', groupKey: 'discord:2', taker: MARIA, feeCents: 20 }),
      item({ itemId: 'c', groupKey: 'discord:3', feeCents: 300 }),
      item({
        itemId: 'd',
        company: 'PAY',
        groupKey: 'pay:u9',
        feeCents: 5,
      }),
      item({ itemId: 'e', groupKey: 'discord:4', taker: JOAO, feeCents: 40 }),
    ],
    '100501'
  );
  t.deepEqual(
    plan.notes.map(note => [note.key, note.amountCents]),
    [
      [JOAO.document, 40],
      [MARIA.document, 30],
      ['SEM_DOCUMENTO', 305],
    ],
    'com documento por valor; a sem documento por último'
  );
  t.deepEqual(plan.notes[1]!.groupKeys, ['discord:1', 'discord:2']);
  t.is(plan.preview.withoutTaker, 1);
  t.is(plan.preview.clientsWithoutTaker, 2);
  t.is(plan.preview.notes, 3);
});

test('TradeS em plano separado leva o próprio código', t => {
  const plan = planGrouped(
    [
      item({
        itemId: 't1',
        company: 'TRADES',
        groupKey: 'trades:1',
        taker: MARIA,
        feeCents: 1990,
      }),
    ],
    '172501'
  );
  t.is(plan.notes[0]!.serviceCode, '172501');
  t.deepEqual(plan.notes[0]!.companyCents, { MM: 0, PAY: 0, TRADES: 1990 });
  t.is(
    noteDescription(
      {
        operations: 1,
        month: '2026-11',
        companyOperations: { MM: 0, PAY: 0, TRADES: 1 },
      },
      {
        serviceDescription: 'Taxa MM',
        tradesServiceDescription: 'Assinatura - EclipSe TradeS',
      }
    ),
    'Assinatura - EclipSe TradeS - 1 operação(ões) em 11/2026'
  );
});

test('regras de mês, competência, discriminação e tomador válido (iguais à MM)', t => {
  const now = new Date('2026-12-01T02:00:00Z'); // ainda 30/11 em Brasília
  t.is(monthStatus('2026-11', now), 'CURRENT');
  t.is(monthStatus('2026-12', now), 'FUTURE');
  t.is(monthStatus('2026-10', now), 'CLOSED');
  t.is(lastDayOfMonth('2026-02'), '2026-02-28');
  t.is(
    groupedDescription('Taxa', 5, '2026-11', 2),
    'Taxa - 5 operação(ões) em 11/2026 (3 na EclipSe MM e 2 na EclipSePay)'
  );
  t.deepEqual(validTaker(' Maria ', '529.982.247-25'), MARIA);
  t.is(validTaker('Maria', '529.***.247-25'), null);
  t.is(validTaker('Maria', '11111111111'), null);
  t.deepEqual(validTaker('Empresa', '11.222.333/0001-81'), {
    document: '11222333000181',
    name: 'Empresa',
  });
});

// ------------------------------------------------------- transações unificadas

function tx(company: 'MM' | 'PAY', id: string, at: string): EmitterTransaction {
  return {
    id,
    company,
    occurredAt: at,
    kind: 'TRADE',
    description: id,
    amountCents: 100,
    feeCents: 0,
    status: 'COMPLETED',
    counterparty: null,
    invoice: null,
  };
}

test('junção das transações respeita a ordem e o cursor de cada empresa', t => {
  const mm = [
    tx('MM', 'm1', '2026-11-10T00:00:00Z'),
    tx('MM', 'm2', '2026-11-08T00:00:00Z'),
  ];
  const pay = [
    tx('PAY', 'p1', '2026-11-09T00:00:00Z'),
    tx('PAY', 'p2', '2026-11-01T00:00:00Z'),
  ];
  const first = mergePages(
    [
      {
        company: 'MM',
        state: { c: null, s: 0, d: false },
        items: mm,
        nextCursor: 'mm-2',
      },
      {
        company: 'PAY',
        state: { c: null, s: 0, d: false },
        items: pay,
        nextCursor: null,
      },
    ],
    3
  );
  // a MM tem mais páginas: nada mais velho que m2 (08/11) pode sair ainda
  t.deepEqual(
    first.items.map(item => item.id),
    ['m1', 'p1', 'm2']
  );
  t.deepEqual(first.next, {
    MM: { c: 'mm-2', s: 0, d: false },
    PAY: { c: null, s: 1, d: false },
  });
  const cursor = encodeCursor(first.next!);
  t.deepEqual(decodeCursor(cursor), first.next);
  t.is(decodeCursor('lixo%%'), null);
  const second = mergePages(
    [
      {
        company: 'MM',
        state: first.next!.MM!,
        items: [tx('MM', 'm3', '2026-11-05T00:00:00Z')],
        nextCursor: null,
      },
      { company: 'PAY', state: first.next!.PAY!, items: pay, nextCursor: null },
    ],
    10
  );
  t.deepEqual(
    second.items.map(item => item.id),
    ['m3', 'p2']
  );
  t.is(second.next, null);
});

// ------------------------------------------------------------- cifra e ZIP

test('cifra dos campos usa AAD da nota', t => {
  const key = parseEncryptionKey(Buffer.alloc(32, 7).toString('base64'))!;
  t.is(key.length, 32);
  t.is(parseEncryptionKey('curta'), null);
  t.is(parseEncryptionKey('ab'.repeat(32))!.length, 32);
  const crypto = new FieldCrypto(key);
  const sealed = crypto.encrypt('<xml/>', noteAad('n1', 'xml'));
  t.is(crypto.decrypt(sealed, noteAad('n1', 'xml')), '<xml/>');
  t.throws(() => crypto.decrypt(sealed, noteAad('n2', 'xml')));
});

test('ZIP do mês tem cabeçalhos válidos e conteúdo recuperável', t => {
  t.is(crc32(Buffer.from('123456789')), 0xcbf43926);
  const files = [
    { name: 'NFSe-1-a.xml', data: Buffer.from('<a>1</a>') },
    { name: 'NFSe-2-b.xml', data: Buffer.from('<b>2</b>'.repeat(50)) },
  ];
  const zip = buildZip(files, new Date('2026-11-30T12:00:00Z'));
  t.is(zip.readUInt32LE(0), 0x04034b50);
  const end = zip.length - 22;
  t.is(zip.readUInt32LE(end), 0x06054b50);
  t.is(zip.readUInt16LE(end + 10), 2);
  // primeiro arquivo: descomprime e confere
  const nameLength = zip.readUInt16LE(26);
  const size = zip.readUInt32LE(18);
  const data = inflateRawSync(
    zip.subarray(30 + nameLength, 30 + nameLength + size)
  );
  t.is(data.toString(), '<a>1</a>');
  t.is(zip.subarray(30, 30 + nameLength).toString(), 'NFSe-1-a.xml');
});
