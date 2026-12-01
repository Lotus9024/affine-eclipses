// EclipSes: "Emitir notas" — escolhe o mês (o atual incluso), mostra a prévia por empresa, confirma
// e acompanha a emissão (o servidor emite em segundo plano; o diálogo só consulta o andamento).
import { Button, Modal } from '@affine/component';
import { useCallback, useEffect, useState } from 'react';

import * as styles from './accounting-panel.css';
import {
  type AccountingApi,
  type Company,
  COMPANY_LABEL,
  currentMonth,
  errorMessage,
  type IssueRequest,
  money,
  monthLabel,
  recentMonths,
} from './use-accounting';

const POLL_MS = 3_000;
const COMPANIES: Company[] = ['MM', 'PAY', 'TRADES'];

const STATUS_TEXT: Record<IssueRequest['status'], string> = {
  AWAITING_CONFIRMATION: 'Prévia pronta. Confira e confirme.',
  RUNNING: 'Emitindo…',
  COMPLETED: 'Emissão concluída.',
  CANCELLED: 'Pedido cancelado.',
  EXPIRED: 'A prévia expirou sem confirmação.',
  NOTHING_TO_ISSUE: 'Nada a emitir neste mês.',
};

const PreviewSummary = ({ request }: { request: IssueRequest }) => {
  const preview = request.preview;
  return (
    <div className={styles.summary}>
      <span className={styles.muted}>Empresa</span>
      <span className={styles.muted}>Itens</span>
      <span className={styles.muted}>Valor</span>
      {COMPANIES.map(company =>
        company === 'TRADES' && preview.tradesDisabled ? null : (
          <Row
            key={company}
            label={COMPANY_LABEL[company]}
            items={preview.companyItems[company] ?? 0}
            cents={preview.companyCents[company] ?? 0}
          />
        )
      )}
      <span className={styles.summaryTotal}>
        Total em {preview.notes} nota(s)
      </span>
      <span className={styles.summaryTotal}>{preview.items}</span>
      <span className={styles.summaryTotal}>{money(preview.totalCents)}</span>
    </div>
  );
};

const Row = ({
  label,
  items,
  cents,
}: {
  label: string;
  items: number;
  cents: number;
}) => (
  <>
    <span>{label}</span>
    <span>{items}</span>
    <span>{money(cents)}</span>
  </>
);

export const EmitNotesDialog = ({
  open,
  api,
  onClose,
  onChanged,
}: {
  open: boolean;
  api: AccountingApi;
  onClose: () => void;
  /** a lista de notas muda (emitidas, canceladas) */
  onChanged: () => void;
}) => {
  const [month, setMonth] = useState(currentMonth);
  const [request, setRequest] = useState<IssueRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ao abrir: retoma o pedido ativo (prévia aguardando ou emissão em andamento)
  useEffect(() => {
    if (!open) return;
    setError(null);
    setRequest(null);
    setMonth(currentMonth());
    api
      .currentRequest()
      .then(({ request }) => {
        if (
          request &&
          (request.status === 'AWAITING_CONFIRMATION' ||
            request.status === 'RUNNING')
        ) {
          setRequest(request);
          setMonth(request.month);
        }
      })
      .catch(err => setError(errorMessage(err)));
  }, [api, open]);

  // acompanha a emissão
  const running = request?.status === 'RUNNING';
  useEffect(() => {
    if (!open || !request || !running) return;
    const timer = setInterval(() => {
      api
        .requestStatus(request.id)
        .then(({ request: next }) => setRequest(next))
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, open, request, running]);

  // notas novas (ou recusadas/canceladas): a lista do painel recarrega
  const status = request?.status;
  const issued = request?.issuedCount;
  const rejected = request?.rejectedCount;
  useEffect(() => {
    if (status && status !== 'AWAITING_CONFIRMATION') onChanged();
  }, [status, issued, rejected, onChanged]);

  const act = useCallback(
    async (fn: () => Promise<{ request: IssueRequest }>) => {
      setBusy(true);
      setError(null);
      try {
        const { request: next } = await fn();
        setRequest(next);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const preview = () => {
    act(() => api.preview(month)).catch(() => undefined);
  };
  const confirm = () => {
    if (request) act(() => api.confirm(request.id)).catch(() => undefined);
  };
  const cancel = () => {
    if (request) act(() => api.cancel(request.id)).catch(() => undefined);
  };

  const awaiting = request?.status === 'AWAITING_CONFIRMATION';
  const finished = request && !awaiting && !running;
  const total = request?.preview.notes ?? 0;
  const done = request
    ? request.issuedCount + request.rejectedCount + request.cancelledCount
    : 0;

  return (
    <Modal
      open={open}
      onOpenChange={(next: boolean) => !next && onClose()}
      title="Emitir notas"
      width={520}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={styles.dialog}>
        <label className={styles.filters}>
          <span className={styles.muted}>Mês</span>
          <select
            className={styles.select}
            value={month}
            disabled={!!request && !finished}
            onChange={event => {
              setMonth(event.target.value);
              setRequest(null);
            }}
          >
            {recentMonths(13).map(value => (
              <option key={value} value={value}>
                {monthLabel(value)}
                {value === currentMonth() ? ' (até agora)' : ''}
              </option>
            ))}
          </select>
        </label>

        {request ? (
          <>
            <span>
              {STATUS_TEXT[request.status]}
              {request.environment === 'HOMOLOGACAO'
                ? ' Ambiente de homologação (sem validade jurídica).'
                : ''}
            </span>
            {request.status !== 'NOTHING_TO_ISSUE' && (
              <PreviewSummary request={request} />
            )}
            {request.preview.withoutTaker > 0 && (
              <span className={styles.muted}>
                {request.preview.clientsWithoutTaker} cliente(s) sem CPF/CNPJ
                válido vão para uma nota sem tomador.
              </span>
            )}
            {request.preview.skippedInvoiced > 0 && (
              <span className={styles.muted}>
                {request.preview.skippedInvoiced} item(ns) já tinham nota e
                ficaram de fora.
              </span>
            )}
            {request.preview.tradesDisabled && (
              <span className={styles.muted}>
                Notas da TradeS desligadas (NFSE_TRADES_ENABLED).
              </span>
            )}
            {(running || finished) && total > 0 && (
              <>
                <div className={styles.progress}>
                  <div
                    className={styles.progressBar}
                    style={{
                      width: `${Math.min(100, (done / total) * 100)}%`,
                    }}
                  />
                </div>
                <span className={styles.muted}>
                  {request.issuedCount} emitida(s) ({money(request.issuedCents)}
                  ), {request.rejectedCount} recusada(s), {request.pendingCount}{' '}
                  pendente(s)
                  {request.cancelledCount
                    ? `, ${request.cancelledCount} cancelada(s)`
                    : ''}
                  .
                </span>
              </>
            )}
            {awaiting && request.expiresAt && (
              <span className={styles.muted}>
                A prévia vale até{' '}
                {new Date(request.expiresAt).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                .
              </span>
            )}
          </>
        ) : (
          <span className={styles.muted}>
            A prévia lê os itens faturáveis da MM, da Pay e da TradeS no mês e
            agrupa por cliente. Nada é emitido antes de confirmar.
          </span>
        )}

        {error && <span className={styles.error}>{error}</span>}

        <div className={styles.dialogActions}>
          {awaiting && (
            <Button onClick={cancel} disabled={busy}>
              Cancelar prévia
            </Button>
          )}
          {running && !request?.cancelled && (
            <Button variant="error" onClick={cancel} disabled={busy}>
              Parar emissão
            </Button>
          )}
          {(!request || finished) && (
            <Button variant="primary" onClick={preview} loading={busy}>
              Gerar prévia
            </Button>
          )}
          {awaiting && (
            <Button variant="primary" onClick={confirm} loading={busy}>
              Confirmar e emitir {request.preview.notes} nota(s)
            </Button>
          )}
          {(running || finished) && <Button onClick={onClose}>Fechar</Button>}
        </div>
      </div>
    </Modal>
  );
};
