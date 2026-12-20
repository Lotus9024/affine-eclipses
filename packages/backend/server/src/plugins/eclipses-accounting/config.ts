// EclipSes: configuração da contabilidade geral. Campos não secretos ficam no `defineModuleConfig`
// (com variável de ambiente); segredos (HMAC, certificado A1, chave de cifra) só vêm do ambiente,
// por `loadAccountingSecrets` (settings.ts), para não aparecerem no painel de configuração.
import { defineModuleConfig } from '../../base';
import type { AccountingConfig } from './settings';

declare global {
  interface AppConfigSchema {
    eclipsesAccounting: AccountingConfig;
  }
}

defineModuleConfig('eclipsesAccounting', {
  workspaceId: {
    desc: 'Workspace privado da contabilidade geral (só o dono dele usa as rotas). Vazio: desligado.',
    default: '',
    env: 'ECLIPSES_ACCOUNTING_WORKSPACE_ID',
  },
  mmUrl: {
    desc: 'URL base da EclipSe MM para /internal/emitter/v1',
    default: '',
    env: 'ECLIPSES_MM_EMITTER_URL',
  },
  payUrl: {
    desc: 'URL base da EclipSePay para /internal/emitter/v1',
    default: '',
    env: 'ECLIPSES_PAY_EMITTER_URL',
  },
  tradesUrl: {
    desc: 'URL base da EclipSe TradeS para /internal/emitter/v1',
    default: '',
    env: 'ECLIPSES_TRADES_EMITTER_URL',
  },
  rovioletUrl: {
    desc: 'URL base da RoViolet para /internal/emitter/v1 (opcional: vazia, a RoViolet fica fora do painel)',
    default: '',
    env: 'ECLIPSES_ROVIOLET_EMITTER_URL',
  },
  nfseEnvironment: {
    desc: 'Ambiente da NFS-e: homologacao ou producao',
    default: 'homologacao',
    env: 'NFSE_ENVIRONMENT',
  },
  providerCnpj: {
    desc: 'CNPJ do prestador (titular do certificado A1)',
    default: '66732459000198',
    env: 'NFSE_PROVIDER_CNPJ',
  },
  municipalityCode: {
    desc: 'Código IBGE do município do prestador',
    default: '3131307',
    env: 'NFSE_MUNICIPALITY_CODE',
  },
  simplesTaxPercent: {
    desc: 'Percentual aproximado dos tributos do Simples Nacional (pTotTribSN), ex. 15.50',
    default: '',
    env: 'NFSE_SIMPLES_TAX_PERCENT',
  },
  groupedSerie: {
    desc: 'Série da DPS das notas mensais',
    default: 2,
    env: ['NFSE_GROUPED_SERIE', 'integer'],
  },
  finNfse: {
    desc: 'Leiaute NT 009 (finNFSe/indDest): sim, nao ou vazio (sim só em homologação)',
    default: '',
    env: 'NFSE_FIN_NFSE',
  },
  firstDpsNumber: {
    desc: 'Piso manual do número da DPS (dispensa o piso da MM quando > 1)',
    default: 1,
    env: ['NFSE_FIRST_DPS_NUMBER', 'integer'],
  },
  serviceCode: {
    desc: 'Código de tributação nacional das taxas da MM e da Pay',
    default: '100501',
    env: 'NFSE_SERVICE_CODE',
  },
  serviceDescription: {
    desc: 'Discriminação base das notas da MM e da Pay',
    default: 'Taxa de intermediação de negócios - EclipSe MM',
    env: 'NFSE_SERVICE_DESCRIPTION',
  },
  tradesEnabled: {
    desc: 'Emite notas da TradeS (desligado até o contador confirmar o código)',
    default: false,
    env: ['NFSE_TRADES_ENABLED', 'boolean'],
  },
  tradesServiceCode: {
    desc: 'Código de tributação nacional das assinaturas da TradeS',
    default: '172501',
    env: 'NFSE_TRADES_SERVICE_CODE',
  },
  tradesServiceDescription: {
    desc: 'Discriminação base das notas da TradeS',
    default: 'Assinatura - EclipSe TradeS',
    env: 'NFSE_TRADES_SERVICE_DESCRIPTION',
  },
  timeoutMs: {
    desc: 'Tempo máximo de cada chamada à Sefin Nacional (ms)',
    default: 60000,
    env: ['NFSE_TIMEOUT_MS', 'integer'],
  },
});
