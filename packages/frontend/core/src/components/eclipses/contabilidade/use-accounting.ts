// EclipSes: chamadas do painel "Contabilidade" para o servidor
// (/api/workspaces/:id/eclipses/accounting/*, só o dono do workspace privado).
import { WorkspaceServerService } from '@affine/core/modules/cloud';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { useService } from '@toeverything/infra';
import { useCallback, useMemo } from 'react';

export type Company = 'MM' | 'PAY' | 'TRADES' | 'ROVIOLET';
/** Empresas que emitem NFS-e pelo AFFiNE (a RoViolet não emite). */
export type NoteCompany = Exclude<Company, 'ROVIOLET'>;

export const COMPANY_LABEL: Record<Company, string> = {
  MM: 'EclipSe MM',
  PAY: 'EclipSePay',
  TRADES: 'EclipSe TradeS',
  ROVIOLET: 'RoViolet',
};

export const COMPANY_SHORT: Record<Company, string> = {
  MM: 'MM',
  PAY: 'Pay',
  TRADES: 'TradeS',
  ROVIOLET: 'RoViolet',
};

export const KIND_LABEL: Record<string, string> = {
  TRADE: 'Troca',
  DEPOSIT: 'Depósito',
  PAYOUT: 'Saque',
  SUBSCRIPTION: 'Assinatura',
  REFUND: 'Reembolso',
  PARTNER_WITHDRAWAL: 'Retirada de sócio',
  EXPENSE: 'Gasto',
  OTHER: 'Outro',
};

export const TX_STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Concluída',
  PENDING: 'Pendente',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelada',
};

export const NOTE_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Na fila',
  SUBMITTING: 'Enviando',
  AMBIGUOUS: 'Em conferência',
  ISSUED: 'Emitida',
  FAILED: 'Recusada',
  CANCELLED: 'Cancelada',
};

export const EMITTER_REASON_LABEL: Record<string, string> = {
  NOT_CONFIGURED: 'certificado não configurado',
  CONFIG_INVALID: 'configuração fiscal inválida',
  CERTIFICATE_REJECTED: 'certificado recusado',
  ENCRYPTION_KEY_MISSING: 'chave de cifra ausente',
};

export interface CompanySummary {
  company: Company;
  label: string;
  configured: boolean;
  /**
   * Recebe na conta AbacatePay compartilhada: entra no caixa total e no "sem dono". O servidor
   * decide (`ABACATE_SHARED_COMPANIES`); as outras aparecem à parte.
   */
  sharedAccount: boolean;
  ok: boolean;
  error: string | null;
  asOf: string | null;
  saldoCents: number | null;
  clientesCents: number | null;
  caixaCents: number | null;
}

export type EmitterInfo =
  | {
      configured: true;
      environment: 'PRODUCAO' | 'HOMOLOGACAO';
      serie: number;
      certificateNotAfter: string;
      tradesEnabled: boolean;
    }
  | {
      configured: false;
      reason: string;
      detail: string | null;
      tradesEnabled: boolean;
    };

export interface Overview {
  companies: CompanySummary[];
  complete: boolean;
  caixaTotalCents: number;
  saldoTotalCents: number;
  abacateRealBalanceCents: number | null;
  semDonoCents: number | null;
  emitter: EmitterInfo;
  asOf: string;
}

export interface Transaction {
  id: string;
  company: Company;
  companyLabel: string;
  occurredAt: string;
  kind: string;
  description: string;
  amountCents: number;
  feeCents: number;
  status: string;
  counterparty: string | null;
  invoice: { accessKey: string; number: string } | null;
}

export interface TransactionsPage {
  items: Transaction[];
  nextCursor: string | null;
  errors: Array<{ company: Company; error: string }>;
}

export interface Preview {
  notes: number;
  totalCents: number;
  withoutTaker: number;
  clientsWithoutTaker: number;
  items: number;
  skippedInvoiced: number;
  companyCents: Record<NoteCompany, number>;
  companyItems: Record<NoteCompany, number>;
  tradesDisabled?: boolean;
}

export interface IssueRequest {
  id: string;
  month: string;
  environment: 'PRODUCAO' | 'HOMOLOGACAO';
  serie: number;
  status:
    | 'AWAITING_CONFIRMATION'
    | 'RUNNING'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'EXPIRED'
    | 'NOTHING_TO_ISSUE';
  preview: Preview;
  expiresAt: string | null;
  cancelled: boolean;
  issuedCount: number;
  issuedCents: number;
  rejectedCount: number;
  pendingCount: number;
  cancelledCount: number;
  createdAt: string;
  finishedAt: string | null;
}

export interface Note {
  id: string;
  requestId: string;
  month: string;
  environment: string;
  serie: number;
  serviceCode: string;
  status: string;
  amountCents: number;
  operations: number;
  companyCents: Record<NoteCompany, number>;
  companyOperations: Record<NoteCompany, number>;
  takerName: string | null;
  takerDocumentMasked: string | null;
  dpsNumber: number | null;
  accessKey: string | null;
  nfseNumber: string | null;
  issuedAt: string | null;
  hasPdf: boolean;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  recordStatus: string | null;
}

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? '—' : brl.format(cents / 100);

export const dateTime = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
};

/** `AAAA-MM` em Brasília. */
export const currentMonth = () =>
  new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 7);

export const monthLabel = (month: string) => {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const name = new Date(Date.UTC(year, index - 1, 15)).toLocaleString('pt-BR', {
    month: 'long',
    timeZone: 'UTC',
  });
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${year}`;
};

/** Os últimos `count` meses, do atual para trás. */
export const recentMonths = (count = 12) => {
  const [year, index] = currentMonth().split('-').map(Number) as [
    number,
    number,
  ];
  return Array.from({ length: count }, (_, back) => {
    const date = new Date(Date.UTC(year, index - 1 - back, 1));
    return date.toISOString().slice(0, 7);
  });
};

export const errorMessage = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : 'Não deu para falar com o servidor.';

export const useAccountingApi = () => {
  const server = useService(WorkspaceServerService).server;
  const workspaceId = useService(WorkspaceService).workspace.id;
  const base = `/api/workspaces/${encodeURIComponent(workspaceId)}/eclipses/accounting`;

  const request = useCallback(
    async <T>(
      path: string,
      init?: { method?: 'GET' | 'POST'; body?: unknown; timeout?: number }
    ): Promise<T> => {
      if (!server) throw new Error('Workspace sem servidor.');
      const res = await server.fetch(`${base}${path}`, {
        method: init?.method ?? 'GET',
        headers:
          init?.body === undefined
            ? undefined
            : { 'content-type': 'application/json' },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        timeout: init?.timeout ?? 30_000,
      });
      return (await res.json()) as T;
    },
    [base, server]
  );

  const download = useCallback(
    async (path: string, fallbackName: string) => {
      if (!server) throw new Error('Workspace sem servidor.');
      const res = await server.fetch(`${base}${path}`, { timeout: 120_000 });
      const disposition = res.headers.get('content-disposition') ?? '';
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    [base, server]
  );

  return useMemo(
    () => ({
      overview: () => request<Overview>('/overview'),
      transactions: (query: {
        company?: string;
        kind?: string;
        from?: string;
        to?: string;
        cursor?: string | null;
        limit?: number;
      }) => {
        const search = new URLSearchParams();
        for (const [key, value] of Object.entries(query))
          if (value) search.set(key, String(value));
        return request<TransactionsPage>(`/transactions?${search}`);
      },
      preview: (month: string) =>
        request<{ request: IssueRequest }>('/notes/preview', {
          method: 'POST',
          body: { month },
          timeout: 120_000,
        }),
      currentRequest: () =>
        request<{ request: IssueRequest | null }>('/notes/requests/current'),
      requestStatus: (id: string) =>
        request<{ request: IssueRequest }>(
          `/notes/requests/${encodeURIComponent(id)}`
        ),
      confirm: (id: string) =>
        request<{ request: IssueRequest }>(
          `/notes/requests/${encodeURIComponent(id)}/confirm`,
          { method: 'POST' }
        ),
      cancel: (id: string) =>
        request<{ request: IssueRequest }>(
          `/notes/requests/${encodeURIComponent(id)}/cancel`,
          { method: 'POST' }
        ),
      notes: (query: { month?: string; offset?: number; limit?: number }) => {
        const search = new URLSearchParams();
        for (const [key, value] of Object.entries(query))
          if (value !== undefined && value !== '')
            search.set(key, String(value));
        return request<{ total: number; notes: Note[] }>(`/notes?${search}`);
      },
      downloadXml: (note: Note) =>
        download(`/notes/${note.id}/xml`, `NFSe-${note.nfseNumber}.xml`),
      downloadPdf: (note: Note) =>
        download(`/notes/${note.id}/pdf`, `NFSe-${note.nfseNumber}.pdf`),
      downloadMonth: (month: string) =>
        download(
          `/notes/xml?month=${encodeURIComponent(month)}`,
          `NFSe-${month}.zip`
        ),
      downloadWithdrawals: (month: string) =>
        download(
          `/withdrawals/pdf?month=${encodeURIComponent(month)}`,
          `Retiradas-de-socio-${month}.pdf`
        ),
    }),
    [download, request]
  );
};

export type AccountingApi = ReturnType<typeof useAccountingApi>;
