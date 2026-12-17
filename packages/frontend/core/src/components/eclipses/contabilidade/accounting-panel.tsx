// EclipSes: página "Contabilidade" (tipo `contabilidade`) do workspace privado do dono. Mostra o
// saldo e o caixa de cada empresa na AbacatePay, o caixa total e a diferença "sem dono", o botão
// "Emitir notas", as notas emitidas (XML/PDF e ZIP do mês) e as transações das empresas. Empresa
// fora da conta AbacatePay compartilhada (`sharedAccount: false`, hoje a RoViolet) aparece à parte e
// não entra no caixa total nem no "sem dono".
// Só o dono do workspace vê o painel; o servidor confere de novo em cada rota.
import { Button, Tooltip } from '@affine/component';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useViewer } from '../employees/use-employees';
import * as styles from './accounting-panel.css';
import { EmitNotesDialog } from './emit-notes-dialog';
import { FilterMenu } from './filter-menu';
import {
  type Company,
  COMPANY_LABEL,
  COMPANY_SHORT,
  type CompanySummary,
  dateTime,
  EMITTER_REASON_LABEL,
  errorMessage,
  KIND_LABEL,
  money,
  monthLabel,
  type Note,
  NOTE_STATUS_LABEL,
  type NoteCompany,
  type Overview,
  recentMonths,
  type Transaction,
  TX_STATUS_LABEL,
  useAccountingApi,
} from './use-accounting';

const NOTES_PAGE = 50;
const TX_PAGE = 50;

const Money = ({ cents }: { cents: number | null }) => (
  <span className={cents !== null && cents < 0 ? styles.negative : undefined}>
    {money(cents)}
  </span>
);

// Um servidor ainda sem a RoViolet não manda `sharedAccount`: sem o campo, a empresa é da conta
// compartilhada, como sempre foi.
const isShared = (item: CompanySummary) => item.sharedAccount !== false;

const CompanyCard = ({ item }: { item: CompanySummary }) => (
  <div
    className={styles.card}
    data-separate={isShared(item) ? undefined : 'true'}
  >
    <span className={styles.cardLabel}>{COMPANY_LABEL[item.company]}</span>
    {item.ok ? (
      <>
        <span className={styles.cardValue}>
          <Money cents={item.saldoCents} />
        </span>
        <span className={styles.cardCaption}>
          {isShared(item)
            ? 'Saldo na AbacatePay'
            : 'Saldo pelos livros (conta separada)'}
        </span>
        <span className={styles.cardLine}>
          <span>Caixa</span>
          <Money cents={item.caixaCents} />
        </span>
        <span className={styles.cardLine}>
          <span>Clientes</span>
          <Money cents={item.clientesCents} />
        </span>
      </>
    ) : (
      <>
        <span className={styles.cardValue}>—</span>
        <span className={styles.error}>
          {item.configured
            ? `Sem resposta (${item.error ?? 'indisponível'})`
            : 'Não configurada'}
        </span>
      </>
    )}
  </div>
);

const TotalCard = ({
  overview,
  shared,
  separate,
}: {
  overview: Overview;
  /** empresas na grade (conta compartilhada) e fora dela */
  shared: number;
  separate: number;
}) => (
  <div
    className={styles.card}
    data-total="true"
    data-wide={shared > 3 ? 'true' : undefined}
  >
    <span className={styles.cardLabel}>Caixa total</span>
    <span className={styles.cardValue}>
      <Money cents={overview.caixaTotalCents} />
    </span>
    <span className={styles.cardCaption}>
      {separate > 0 ? 'Soma dos caixas na conta AbacatePay' : 'Soma dos caixas'}
    </span>
    <span className={styles.cardLine}>
      <span>Saldo real AbacatePay</span>
      <Money cents={overview.abacateRealBalanceCents} />
    </span>
    <span className={styles.cardLine}>
      <span>Sem dono</span>
      <Money cents={overview.semDonoCents} />
    </span>
    {!overview.complete && (
      <span className={styles.error}>
        Faltou resposta de uma empresa: totais parciais.
      </span>
    )}
  </div>
);

const statusTone = (status: string) =>
  status === 'ISSUED' || status === 'COMPLETED'
    ? 'ok'
    : status === 'FAILED'
      ? 'bad'
      : status === 'PENDING' ||
          status === 'SUBMITTING' ||
          status === 'AMBIGUOUS'
        ? 'info'
        : undefined;

const companiesOf = (note: Note) =>
  (Object.keys(note.companyCents) as NoteCompany[])
    .filter(company => (note.companyCents[company] ?? 0) > 0)
    .map(company => COMPANY_SHORT[company])
    .join(' + ');

const NotesSection = ({
  api,
  reloadKey,
}: {
  api: ReturnType<typeof useAccountingApi>;
  reloadKey: number;
}) => {
  const [month, setMonth] = useState('');
  const [notes, setNotes] = useState<Note[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      setError(null);
      try {
        const page = await api.notes({
          month: month || undefined,
          offset,
          limit: NOTES_PAGE,
        });
        setTotal(page.total);
        setNotes(prev =>
          offset === 0 ? page.notes : [...prev, ...page.notes]
        );
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [api, month]
  );

  useEffect(() => {
    load(0).catch(() => undefined);
  }, [load, reloadKey]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setDownloading(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <h3 className={styles.sectionTitle}>Notas fiscais</h3>
        <div className={styles.filters}>
          <FilterMenu
            value={month}
            onChange={setMonth}
            options={[
              { value: '', label: 'Todos os meses' },
              ...recentMonths(24).map(value => ({
                value,
                label: monthLabel(value),
              })),
            ]}
          />
          <Button
            disabled={!month || downloading !== null}
            title={month ? undefined : 'Escolha o mês'}
            loading={downloading === 'zip'}
            onClick={() => {
              run('zip', () => api.downloadMonth(month)).catch(() => undefined);
            }}
          >
            XMLs do mês (ZIP)
          </Button>
          <Tooltip content={month ? undefined : 'Escolha o mês'}>
            <span>
              <Button
                disabled={!month || downloading !== null}
                loading={downloading === 'withdrawals'}
                onClick={() => {
                  run('withdrawals', () =>
                    api.downloadWithdrawals(month)
                  ).catch(() => undefined);
                }}
              >
                Baixar PDF de retiradas
              </Button>
            </span>
          </Tooltip>
        </div>
      </div>
      {error && <span className={styles.error}>{error}</span>}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th className={styles.th}>Mês</th>
              <th className={styles.th}>Número</th>
              <th className={styles.th}>Tomador</th>
              <th className={styles.th}>Empresas</th>
              <th className={styles.th} data-num="true">
                Itens
              </th>
              <th className={styles.th} data-num="true">
                Valor
              </th>
              <th className={styles.th}>Situação</th>
              <th className={styles.th}>Emitida em</th>
              <th className={styles.th}>Arquivos</th>
            </tr>
          </thead>
          <tbody>
            {notes.map(note => (
              <tr key={note.id} className={styles.row}>
                <td className={styles.td}>{note.month}</td>
                <td className={styles.td}>
                  {note.nfseNumber ?? '—'}
                  {note.dpsNumber ? (
                    <span className={styles.muted}>
                      {' '}
                      · DPS {note.serie}/{note.dpsNumber}
                    </span>
                  ) : null}
                </td>
                <td className={styles.td} title={note.takerName ?? undefined}>
                  {note.takerName
                    ? `${note.takerName} (${note.takerDocumentMasked ?? ''})`
                    : 'Sem tomador'}
                </td>
                <td className={styles.td}>
                  {companiesOf(note)}
                  <span className={styles.muted}> · {note.serviceCode}</span>
                </td>
                <td className={styles.td} data-num="true">
                  {note.operations}
                </td>
                <td className={styles.td} data-num="true">
                  {money(note.amountCents)}
                </td>
                <td
                  className={styles.td}
                  title={
                    note.lastErrorMessage ?? note.lastErrorCode ?? undefined
                  }
                >
                  <span
                    className={styles.badge}
                    data-tone={statusTone(note.status)}
                  >
                    {NOTE_STATUS_LABEL[note.status] ?? note.status}
                  </span>
                  {note.status === 'ISSUED' &&
                    note.recordStatus === 'FAILED' && (
                      <span className={styles.error}>
                        {' '}
                        não registrada nas empresas
                      </span>
                    )}
                </td>
                <td className={styles.td}>{dateTime(note.issuedAt)}</td>
                <td className={styles.td}>
                  {note.status === 'ISSUED' ? (
                    <>
                      <button
                        type="button"
                        className={styles.linkButton}
                        disabled={downloading !== null}
                        onClick={() => {
                          run(`${note.id}:xml`, () =>
                            api.downloadXml(note)
                          ).catch(() => undefined);
                        }}
                      >
                        XML
                      </button>
                      <button
                        type="button"
                        className={styles.linkButton}
                        disabled={downloading !== null}
                        onClick={() => {
                          run(`${note.id}:pdf`, () =>
                            api.downloadPdf(note)
                          ).catch(() => undefined);
                        }}
                      >
                        PDF
                      </button>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
            {notes.length === 0 && !loading && (
              <tr>
                <td className={styles.empty} colSpan={9}>
                  Nenhuma nota ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {notes.length < total && (
        <div className={styles.more}>
          <Button
            loading={loading}
            onClick={() => {
              load(notes.length).catch(() => undefined);
            }}
          >
            Carregar mais
          </Button>
        </div>
      )}
    </section>
  );
};

const PERIODS: Array<{ value: string; label: string; days: number | null }> = [
  { value: '7', label: 'Últimos 7 dias', days: 7 },
  { value: '30', label: 'Últimos 30 dias', days: 30 },
  { value: '90', label: 'Últimos 90 dias', days: 90 },
  { value: 'all', label: 'Todo o período', days: null },
];

const TransactionsSection = ({
  api,
  reloadKey,
  companies,
}: {
  api: ReturnType<typeof useAccountingApi>;
  reloadKey: number;
  /** empresas do filtro (as do painel; empresa desligada não entra) */
  companies: Company[];
}) => {
  const [company, setCompany] = useState('');
  const [kind, setKind] = useState('');
  const [period, setPeriod] = useState('30');
  const [items, setItems] = useState<Transaction[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = useMemo(() => {
    const days = PERIODS.find(item => item.value === period)?.days;
    return days ? new Date(Date.now() - days * 86_400_000).toISOString() : '';
    // recalculado quando o filtro ou a recarga mudam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, reloadKey]);

  const load = useCallback(
    async (next: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const page = await api.transactions({
          company: company || undefined,
          kind: kind || undefined,
          from: from || undefined,
          cursor: next,
          limit: TX_PAGE,
        });
        setItems(prev => (next ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
        if (page.errors.length)
          setError(
            `Sem resposta de ${page.errors
              .map(item => COMPANY_LABEL[item.company])
              .join(', ')}: lista parcial.`
          );
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [api, company, kind, from]
  );

  useEffect(() => {
    load(null).catch(() => undefined);
  }, [load]);

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <h3 className={styles.sectionTitle}>Transações</h3>
        <div className={styles.filters}>
          <FilterMenu
            value={company}
            onChange={setCompany}
            options={[
              { value: '', label: 'Todas as empresas' },
              ...companies.map(value => ({
                value,
                label: COMPANY_LABEL[value],
              })),
            ]}
          />
          <FilterMenu
            value={kind}
            onChange={setKind}
            options={[
              { value: '', label: 'Todos os tipos' },
              ...Object.entries(KIND_LABEL).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <FilterMenu
            value={period}
            onChange={setPeriod}
            options={PERIODS.map(item => ({
              value: item.value,
              label: item.label,
            }))}
          />
        </div>
      </div>
      {error && <span className={styles.error}>{error}</span>}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th className={styles.th}>Data</th>
              <th className={styles.th}>Empresa</th>
              <th className={styles.th}>Tipo</th>
              <th className={styles.th}>Descrição</th>
              <th className={styles.th}>Contraparte</th>
              <th className={styles.th} data-num="true">
                Valor
              </th>
              <th className={styles.th} data-num="true">
                Taxa
              </th>
              <th className={styles.th}>Situação</th>
              <th className={styles.th}>Nota</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={`${item.company}:${item.id}`} className={styles.row}>
                <td className={styles.td}>{dateTime(item.occurredAt)}</td>
                <td className={styles.td}>{item.companyLabel}</td>
                <td className={styles.td}>
                  {KIND_LABEL[item.kind] ?? item.kind}
                </td>
                <td className={styles.td} title={item.description}>
                  {item.description}
                </td>
                <td className={styles.td}>{item.counterparty ?? '—'}</td>
                <td className={styles.td} data-num="true">
                  <Money cents={item.amountCents} />
                </td>
                <td className={styles.td} data-num="true">
                  {item.feeCents ? money(item.feeCents) : '—'}
                </td>
                <td className={styles.td}>
                  <span
                    className={styles.badge}
                    data-tone={
                      item.status === 'COMPLETED'
                        ? 'ok'
                        : item.status === 'FAILED'
                          ? 'bad'
                          : item.status === 'PENDING'
                            ? 'info'
                            : undefined
                    }
                  >
                    {TX_STATUS_LABEL[item.status] ?? item.status}
                  </span>
                </td>
                <td className={styles.td}>{item.invoice?.number ?? '—'}</td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td className={styles.empty} colSpan={9}>
                  Nenhuma transação no período.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cursor && (
        <div className={styles.more}>
          <Button
            loading={loading}
            onClick={() => {
              load(cursor).catch(() => undefined);
            }}
          >
            Carregar mais
          </Button>
        </div>
      )}
    </section>
  );
};

const AccountingContent = () => {
  const api = useAccountingApi();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notesKey, setNotesKey] = useState(0);
  const [txKey, setTxKey] = useState(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOverview(await api.overview());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  const reloadNotes = useCallback(() => setNotesKey(key => key + 1), []);

  const emitter = overview?.emitter;
  const ordered = useMemo(() => {
    const order: Company[] = ['TRADES', 'PAY', 'MM', 'ROVIOLET'];
    return [...(overview?.companies ?? [])].sort(
      (a, b) => order.indexOf(a.company) - order.indexOf(b.company)
    );
  }, [overview]);
  const shared = ordered.filter(isShared);
  const separate = ordered.filter(item => !isShared(item));
  // filtro "Empresa": só as que o painel mostra (todas enquanto o resumo não chega)
  const filterCompanies = useMemo(
    () =>
      (Object.keys(COMPANY_LABEL) as Company[]).filter(
        company =>
          !overview || overview.companies.some(item => item.company === company)
      ),
    [overview]
  );

  return (
    <div className={styles.root}>
      <section className={styles.section} data-first="true">
        <div className={styles.header}>
          <h3 className={styles.sectionTitle}>Saldos</h3>
          <div className={styles.actions}>
            <Button
              loading={loading}
              onClick={() => {
                refresh().catch(() => undefined);
                setTxKey(key => key + 1);
                reloadNotes();
              }}
            >
              Atualizar
            </Button>
            <Tooltip
              content={
                emitter && !emitter.configured
                  ? `Emissor desligado: ${EMITTER_REASON_LABEL[emitter.reason] ?? emitter.reason}`
                  : undefined
              }
            >
              <span>
                <Button
                  variant="primary"
                  disabled={!emitter?.configured}
                  onClick={() => setDialogOpen(true)}
                >
                  Emitir notas
                </Button>
              </span>
            </Tooltip>
          </div>
        </div>

        {error && <span className={styles.error}>{error}</span>}

        <div className={styles.cards}>
          {overview ? (
            <>
              {shared.map(item => (
                <CompanyCard key={item.company} item={item} />
              ))}
              <TotalCard
                overview={overview}
                shared={shared.length}
                separate={separate.length}
              />
            </>
          ) : (
            <span className={styles.muted}>Carregando…</span>
          )}
        </div>

        {separate.length > 0 && (
          <>
            <span className={styles.muted}>
              Fora da conta AbacatePay compartilhada: não entra no Caixa total
              nem no “Sem dono”.
            </span>
            <div className={styles.separateCards}>
              {separate.map(item => (
                <CompanyCard key={item.company} item={item} />
              ))}
            </div>
          </>
        )}
      </section>

      <NotesSection api={api} reloadKey={notesKey} />
      <TransactionsSection
        api={api}
        reloadKey={txKey}
        companies={filterCompanies}
      />

      <EmitNotesDialog
        open={dialogOpen}
        api={api}
        onClose={() => setDialogOpen(false)}
        onChanged={reloadNotes}
      />
    </div>
  );
};

export const AccountingPanel = () => {
  const { isOwner } = useViewer();
  if (!isOwner)
    return (
      <div className={styles.notice}>
        A contabilidade geral é só do dono do workspace.
      </div>
    );
  return <AccountingContent />;
};
