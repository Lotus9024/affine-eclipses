# Contabilidade geral (AFFiNE EclipSes)

Painel privado do dono com o saldo e o caixa das três empresas (EclipSe MM, EclipSePay, EclipSe
TradeS) dentro da conta AbacatePay da EclipSePay LTDA, as transações das três numa tabela só e
**toda a emissão de NFS-e** (certificado A1, numeração DPS, Sefin Nacional, XML/PDF). Cada site
continua mostrando só o que é dele; a retirada de sócio continua em cada site.

A **RoViolet** é a quarta empresa: entra nos saldos, nas transações e no PDF de retiradas
de sócio, mas fica **à parte** dos totais da conta AbacatePay e **não emite NFS-e** pelo AFFiNE. Ver
[RoViolet](#roviolet-quarta-empresa).

Código:

- servidor: `packages/backend/server/src/plugins/eclipses-accounting/`
  (`controller.ts` rotas, `service.ts` painel, `panel.ts` leituras das empresas (resumo,
  transações, retiradas), `worker.ts` emissão, `store.ts` tabelas, `emitter-client.ts` HMAC,
  `nfse/*` porte do emissor da MM, `plan.ts` empresas e agrupamento);
- app: `packages/frontend/core/src/components/eclipses/contabilidade/` (página do tipo
  `contabilidade`).

## Contrato com as empresas (v1)

Cópia de `EclipSe MM/relatorios/contabilidade-geral-contrato.md`.

Definições por empresa, dentro da conta AbacatePay da EclipSePay LTDA:

- **Clientes** = dinheiro de clientes daquela empresa (MM: obrigações dos tickets; Pay: saldos e
  holds dos clientes; TradeS: 0).
- **Caixa** = dinheiro livre da empresa pelos livros (lucro − retiradas − gastos − reservas).
- **Saldo** = Clientes + Caixa (a parte daquela empresa na AbacatePay).
- No AFFiNE: Saldo e Caixa de cada empresa, **Caixa total** = soma dos 3 caixas; diferença =
  saldo real da AbacatePay − soma dos 3 saldos (mostrada como "sem dono"). Os "3" são as empresas
  da conta compartilhada (`ABACATE_SHARED_COMPANIES`); a RoViolet fica fora dessas contas.

### Autenticação (igual em todas as empresas)

Prefixo `/internal/emitter/v1/`. Um segredo por empresa (≥ 32 caracteres):
`MM_EMITTER_SECRET`, `PAY_EMITTER_SECRET`, `TRADES_EMITTER_SECRET`, `ROVIOLET_EMITTER_SECRET` (o
AFFiNE tem todos). No app da RoViolet o mesmo segredo se chama `VIOLET_EMITTER_SECRET` (o
repositório dela mantém esse nome).
Cabeçalhos:

- `x-emitter-timestamp`: epoch em ms (13 dígitos), janela ±60 s;
- `x-emitter-nonce`: `[A-Za-z0-9_-]{24,100}`, uso único por 5 min;
- `x-emitter-signature`: hex(HMAC-SHA256(segredo,
  `METHOD + "\n" + PATH_COM_QUERY + "\n" + TIMESTAMP + "\n" + NONCE + "\n" + sha256hex(CORPO_BRUTO)`)),
  com CORPO_BRUTO = bytes exatos do corpo (string vazia em GET).

Falha → 401 `{ "error": "UNAUTHORIZED" }`. Respostas com `Cache-Control: no-store`. Dados pessoais
(nome/documento do tomador) só nestas rotas; cada leitura de `billable` e cada escrita é auditada.
Valores sempre em centavos (inteiros). Datas ISO 8601 UTC.

O AFFiNE assina `PATH_COM_QUERY` como o caminho exato da URL chamada (com o prefixo da URL base,
se houver, e a query na ordem enviada), ex. `/internal/emitter/v1/billable?month=2026-11`.

### 1. `GET /internal/emitter/v1/summary`

```json
{ "company": "MM" | "PAY" | "TRADES" | "ROVIOLET", "asOf": "ISO",
  "abacate": { "saldoCents": 0, "clientesCents": 0, "caixaCents": 0 },
  "abacateRealBalanceCents": 0 | null }
```

`abacateRealBalanceCents`: só quem lê o saldo real da conta (MM hoje) informa; os outros `null`.
Nunca dado parcial: sem dado confiável → 503 `{ "error": "UNAVAILABLE" }`.

### 2. `GET /internal/emitter/v1/transactions?from=ISO&to=ISO&limit=1..200&cursor=&kind=`

```json
{ "items": [ { "id": "string única na empresa", "company": "MM",
  "occurredAt": "ISO", "kind": "TRADE|DEPOSIT|PAYOUT|SUBSCRIPTION|REFUND|PARTNER_WITHDRAWAL|EXPENSE|OTHER",
  "description": "texto curto", "amountCents": 0, "feeCents": 0, "status": "COMPLETED|PENDING|FAILED|CANCELLED",
  "counterparty": "nome exibível (sem documento)" | null,
  "invoice": { "accessKey": "50 dígitos", "number": "123" } | null } ],
  "nextCursor": "opaco" | null }
```

Só movimentos da AbacatePay. Ordem decrescente por `occurredAt`.

### 3. `GET /internal/emitter/v1/billable?month=YYYY-MM`

Só MM, Pay e TradeS (a RoViolet não tem esta rota nem as das seções 4 e 5).

Mês atual ou anteriores (futuro → 400 `INVALID_MONTH`).

```json
{ "company": "MM", "month": "YYYY-MM", "serviceCode": "100501" | "172501",
  "items": [ { "itemId": "string única na empresa", "occurredAt": "ISO", "feeCents": 0,
    "groupKey": "discord:<id>" | "pay:<userId>" | "trades:<id>",
    "taker": { "name": "...", "document": "só dígitos", "documentType": "CPF|CNPJ" } | null,
    "invoiced": false } ] }
```

- MM: taxa de cada troca concluída na AbacatePay paga no mês (altos pela confirmação manual) e taxas
  retidas em reembolso (`ticket_retained_fees`); `groupKey` = Discord de quem pagou a taxa (regra do
  `planGrouped` atual); taker = pagador observado do PIX.
- Pay: o que hoje sai de `GET /internal/mm/invoices/fees` (um item por operação); taker do KYC;
  `groupKey` = `discord:<id>` se houver, senão `pay:<userId>`.
- TradeS: cada pagamento de assinatura confirmado na AbacatePay no mês, valor inteiro;
  `serviceCode` = `172501`.

`invoiced` = já ligado a uma nota emitida ou reservada (não liberada) no mesmo ambiente.

### 4. Reserva, liberação e registro

- `POST /internal/emitter/v1/claims` `{ "noteId": "uuid", "environment": "PRODUCAO|HOMOLOGACAO", "itemIds": [...] }`
  → `{ "claimed": [...], "conflicts": [...] }` (reserva atômica; idempotente por noteId+itemId).
- `POST /internal/emitter/v1/claims/release` `{ "noteId": "uuid" }` → `{ "released": n }`.
- `POST /internal/emitter/v1/invoices`
  `{ "noteId", "environment", "accessKey", "number", "dpsNumber", "series", "competence": "YYYY-MM-DD",
     "issuedAt", "amountCents", "itemIds": [...], "xmlBase64", "pdfBase64": "..." | null }`
  → `{ "recorded": true, "created": bool }`; idempotente por `accessKey`; confere a chave no XML.
  A empresa guarda a nota para as próprias telas (detalhe de transação etc.).

`amountCents` é o valor da nota inteira (a nota pode juntar MM e Pay); `itemIds` são só os itens
daquela empresa.

### 5. `GET /internal/emitter/v1/dps-floors` (só a MM; extensão usada na virada)

```json
{ "floors": [ { "environment": "PRODUCAO" | "HOMOLOGACAO", "serie": 2, "nextNumber": 1700 } ] }
```

`nextNumber` = próximo número livre da série na MM (contador `nfse_dps_counters` e o maior
`dps_number` já gravado + 1). Lido uma vez, quando o AFFiNE ainda não tem contador para a série.

### Regras do emissor (AFFiNE)

- MM e Pay (100501) somam na mesma nota por `groupKey` de Discord, como hoje; TradeS (172501) em
  nota separada. Emissão da TradeS fica desligada por config até o contador confirmar o código.
- Numeração DPS própria do AFFiNE, com piso por série vindo da MM na virada (série 2 = próximo
  número da MM; série 1 idem).
- Na virada, o emissor da MM é desligado (`NFSE_AUTO_ISSUE=false`, worker e botão "Emitir notas"
  fora); as notas antigas continuam baixáveis na MM.

## Como o emissor do AFFiNE funciona

Porte do emissor da MM (`apps/bot-mm/src/integrations/nfse/*`, `domain/nfse-issue-plan.ts`,
`services/nfse-issue-worker.ts`, `repositories/nfse-dps-numbering.ts`), no modo "Notas em
conjunto":

1. **Prévia** (`POST notes/preview {month}`): lê `billable` das empresas (MM e Pay; TradeS só com
   `NFSE_TRADES_ENABLED=true`). Se uma empresa não responder, nada é planejado. Agrupa por pessoa
   (`groupKey`); tomador = o da Pay (KYC) quando houver, senão o documento mais frequente nos
   itens; pessoas com o mesmo CPF/CNPJ somam; sem documento válido, a nota única sem tomador. Itens
   `invoiced` ou já numa nota viva do AFFiNE ficam de fora. A prévia vale 15 minutos e só existe
   um pedido ativo por vez.
2. **Confirmação**: as notas entram na fila; o worker (a cada 5 s) emite até 5 por rodada.
3. **Por nota**: reserva os itens em cada empresa envolvida (`POST claims`). Conflito → a nota é
   recusada (`CLAIM_CONFLICT`) e as reservas liberadas; empresa fora do ar → tenta de novo depois.
   Então reserva o número da DPS (sob lock, nunca reutilizado), grava `SUBMITTING`, confere pela
   DPS que o número não gerou nota, assina e envia. Resultado incerto → `AMBIGUOUS`, conferido pela
   consulta da DPS (sem o prefixo `DPS`) antes de reenviar com o mesmo número. NT 009
   (`finNFSe`/`indDest`) conforme `NFSE_FIN_NFSE`.
4. **Autorizada**: XML e DANFSe (PDF gerado aqui, com QR Code) ficam cifrados no banco; a nota é
   registrada em cada empresa (`POST invoices`, com os itens dela), com nova tentativa espaçada
   (30 s, dobrando até 6 h, 20 tentativas). Falha no registro nunca reemite a nota.
5. **Recusada ou cancelada**: itens liberados no AFFiNE e `claims/release` em cada empresa.

### Tabelas (SQL puro, criadas na partida com `CREATE TABLE IF NOT EXISTS`)

O fork não muda o schema do Prisma. Com `ECLIPSES_ACCOUNTING_WORKSPACE_ID` definido, a partida
cria:

- `eclipses_accounting_requests` — pedidos (prévia, confirmação, andamento); índice único garante
  um ativo por vez;
- `eclipses_accounting_notes` — notas (estado, valor, partes por empresa, tomador cifrado, DPS,
  chave, número, XML/PDF cifrados, reservas e registro nas empresas);
- `eclipses_accounting_note_items` — itens de cada nota (empresa, `itemId`); índice único impede o
  mesmo item em duas notas vivas;
- `eclipses_accounting_dps_counters` — próximo número por ambiente e série (`seeded_from` diz de
  onde veio o piso).

## Rotas do AFFiNE

Todas em `/api/workspaces/:workspaceId/eclipses/accounting/`, só para o **dono** (papel `owner`,
não admin) do workspace configurado em `ECLIPSES_ACCOUNTING_WORKSPACE_ID`; qualquer outro
workspace ou usuário recebe 403.

| Rota | O quê |
| --- | --- |
| `GET overview` | saldo/caixa/clientes de cada empresa (`sharedAccount` diz se ela é da conta AbacatePay compartilhada), caixa total, saldo real AbacatePay e "sem dono" (só da conta compartilhada), estado do emissor |
| `GET transactions?company=MM,PAY&kind=&from=&to=&limit=&cursor=` | transações das empresas juntas, mais novas primeiro, cursor combinado |
| `POST notes/preview` `{ "month": "AAAA-MM" }` | gera a prévia (mês atual incluso) |
| `GET notes/requests/current` | pedido ativo (ou o último) |
| `GET notes/requests/:id` | andamento de um pedido |
| `POST notes/requests/:id/confirm` | confirma e começa a emitir |
| `POST notes/requests/:id/cancel` | cancela a prévia ou para a emissão (notas em envio terminam) |
| `GET notes?month=&status=&limit=&offset=` | notas (tomador com documento mascarado) |
| `GET notes/:id/xml`, `GET notes/:id/pdf` | XML autorizado e DANFSe |
| `GET notes/xml?month=AAAA-MM` | ZIP com os XMLs emitidos no mês |
| `GET withdrawals/pdf?month=AAAA-MM` | PDF com as retiradas de sócio do mês de cada empresa (nunca parcial: empresa configurada sem resposta → 503) |

## Variáveis de ambiente (app do AFFiNE na Square)

| Variável | Padrão | Uso |
| --- | --- | --- |
| `ECLIPSES_ACCOUNTING_WORKSPACE_ID` | vazio (desligado) | id do workspace privado; sem ele, nada liga |
| `ECLIPSES_MM_EMITTER_URL` | | URL base da MM (sem `/internal/...`) |
| `ECLIPSES_PAY_EMITTER_URL` | | URL base da Pay |
| `ECLIPSES_TRADES_EMITTER_URL` | | URL base da TradeS |
| `ECLIPSES_ROVIOLET_EMITTER_URL` | vazio (RoViolet desligada) | URL base da RoViolet (só a origem, sem `/internal/...`), ex. `https://<host-da-roviolet>` |
| `MM_EMITTER_SECRET`, `PAY_EMITTER_SECRET`, `TRADES_EMITTER_SECRET` | | segredos HMAC (≥ 32 caracteres), iguais aos de cada empresa |
| `ROVIOLET_EMITTER_SECRET` | vazio (RoViolet desligada) | segredo HMAC da RoViolet: 32 a 512 caracteres, sem espaços, o mesmo valor que no app da RoViolet fica em `VIOLET_EMITTER_SECRET` (lá a variável tem esse nome) |
| `NFSE_ENVIRONMENT` | `homologacao` | `homologacao` ou `producao` |
| `NFSE_CERT_PEM_BASE64` ou `NFSE_CERT_PEM_BASE64_1..9` | | base64 do PEM exportado do `.pfx` (inteiro ou em partes consecutivas, como na MM) |
| `NFSE_CERT_PASSWORD` | | senha da chave, se o PEM tiver chave cifrada |
| `NFSE_PROVIDER_CNPJ` | `66732459000198` | CNPJ do prestador (titular do A1) |
| `NFSE_MUNICIPALITY_CODE` | `3131307` | município (IBGE) |
| `NFSE_SIMPLES_TAX_PERCENT` | (obrigatória) | `pTotTribSN`, ex. `15.50` |
| `NFSE_GROUPED_SERIE` | `2` | série das notas mensais |
| `NFSE_FIN_NFSE` | vazio | `sim`/`nao`; vazio = só em homologação (leiaute NT 009) |
| `NFSE_FIRST_DPS_NUMBER` | `1` | piso manual; > 1 dispensa o piso da MM na virada |
| `NFSE_SERVICE_CODE` | `100501` | cTribNac de MM e Pay |
| `NFSE_SERVICE_DESCRIPTION` | `Taxa de intermediação de negócios - EclipSe MM` | discriminação base |
| `NFSE_TRADES_ENABLED` | `false` | liga as notas da TradeS |
| `NFSE_TRADES_SERVICE_CODE` | `172501` | cTribNac da TradeS |
| `NFSE_TRADES_SERVICE_DESCRIPTION` | `Assinatura - EclipSe TradeS` | discriminação base da TradeS |
| `NFSE_TIMEOUT_MS` | `60000` | tempo máximo de cada chamada à Sefin |
| `ECLIPSES_ACCOUNTING_ENCRYPTION_KEY` | (obrigatória para emitir) | 32 bytes em base64 ou hex; cifra XML, PDF e tomador no banco. **Guardar fora da Square também**: sem ela os XML/PDF guardados não abrem |

Os segredos (HMAC, certificado, senha, chave) são lidos só do ambiente; os demais também aceitam
a configuração do servidor (`eclipsesAccounting.*`). Gerar a chave:
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## RoViolet (quarta empresa)

A RoViolet expõe só `summary` e `transactions` (mesma autenticação HMAC):

- `summary`: `company: "ROVIOLET"`, `abacate.saldoCents = caixaCents` (caixa pelos livros: receita −
  gastos − retiradas), `clientesCents: 0`, `abacateRealBalanceCents: null`.
- `transactions`: só `SUBSCRIPTION`, `EXPENSE` e `PARTNER_WITHDRAWAL`; `amountCents` sempre
  positivo, `feeCents` 0, `status` `COMPLETED` ou `CANCELLED`. Gastos e retiradas vêm datados ao
  meio-dia de Brasília do dia informado (vários itens com o mesmo `occurredAt`); a junção das
  transações mantém a ordem que a empresa mandou nesses empates.
- Sem `billable`, `claims`, `invoices` nem `dps-floors`: ela não entra na prévia, na emissão nem
  no registro de notas (`NoteCompany`/`NOTE_COMPANIES` em `plan.ts` são só MM, Pay e TradeS).

No painel:

- **Saldos**: cartão próprio, abaixo da grade, com o aviso de que está fora da conta AbacatePay
  compartilhada. O caixa dela **não** entra no "Caixa total", no saldo somado nem no "Sem dono".
- **Transações**: entra na lista e no filtro "Empresa".
- **PDF de retiradas de sócio**: as retiradas dela entram, com subtotal próprio e no total geral.

### Conta compartilhada: `ABACATE_SHARED_COMPANIES`

A constante `ABACATE_SHARED_COMPANIES` (`plan.ts`) lista as empresas que recebem na conta
AbacatePay da EclipSePay LTDA. Hoje: `MM`, `PAY`, `TRADES`. Ela decide duas coisas:

- **Totais**: só as empresas da lista entram no "Caixa total", no saldo somado e no "Sem dono"
  (saldo real da conta − soma dos saldos delas). O saldo real só é aceito de uma empresa da lista.
- **Obrigatória ou opcional**: empresa da lista é obrigatória (sem URL/segredo ou sem resposta, o
  total sai como parcial, o "Sem dono" fica vazio e o PDF de retiradas responde 503). Empresa fora
  da lista é opcional: **sem URL/segredo fica desligada** (não aparece nos saldos, no filtro, nas
  transações nem no PDF, e nada disso é erro). Configurada e sem resposta, vale a regra de
  sempre: o cartão e a lista mostram o erro e o PDF responde 503 (nunca sai parcial).

Para a RoViolet passar a contar na conta compartilhada (quando o dono confirmar que ela recebe na
mesma conta AbacatePay): acrescentar `'ROVIOLET'` à constante, com a URL e o segredo dela já
cadastrados, e publicar o servidor. O app não muda: ele lê `sharedAccount` de `GET overview` e o
cartão dela passa para a grade dos totais.

### Ligar a RoViolet em produção

1. No app da RoViolet: definir `VIOLET_EMITTER_SECRET=<segredo>` (32 a 512 caracteres, sem
   espaços; **lá** a variável se chama assim, sem o "RO") e reiniciar. Sem ele,
   `/internal/emitter/v1/*` responde 404.
2. No app do AFFiNE: definir `ECLIPSES_ROVIOLET_EMITTER_URL=https://<host-da-roviolet>` (só a
   origem, sem `/internal/...`) e `ROVIOLET_EMITTER_SECRET=<o mesmo segredo>` e reiniciar.
3. Abrir a página de Contabilidade: o cartão da RoViolet aparece abaixo da grade. `Sem resposta
   (NOT_FOUND)` = segredo ausente/inválido na RoViolet; `Sem resposta (UNAUTHORIZED)` = segredos
   diferentes ou relógio fora da janela de ±60 s.

Com só um dos dois (URL ou segredo) no AFFiNE, ou segredo com menos de 32 caracteres, a RoViolet
continua desligada e o log do servidor avisa `ROVIOLET: URL ou segredo do emissor inválido`.

## Workspace privado e página

1. Entre com a conta do dono e crie um workspace novo (ex. "Contabilidade"), **sem convidar
   ninguém** (só o dono; admins também não veem o painel).
2. Copie o id do workspace da URL (`/workspace/<id>/...`) para `ECLIPSES_ACCOUNTING_WORKSPACE_ID`
   e reinicie o app.
3. Crie uma página, abra o menu "⋯" → **Tipo de página → Contabilidade** (opção só aparece para o
   dono). A página fica em largura total e mostra o painel abaixo do título.

## Virada (MM → AFFiNE)

1. Nas três empresas: rotas `/internal/emitter/v1/*` no ar com os segredos; na MM, também
   `dps-floors`.
2. Na MM: `NFSE_EXTERNAL_EMITTER=true` e `NFSE_AUTO_ISSUE=false` (worker e botão "Emitir notas"
   fora). Esperar nenhum pedido de emissão em andamento na MM antes.
3. Mover o certificado: copiar `NFSE_CERT_PEM_BASE64_1..n`, `NFSE_CERT_PASSWORD`,
   `NFSE_PROVIDER_CNPJ`, `NFSE_MUNICIPALITY_CODE`, `NFSE_SIMPLES_TAX_PERCENT`,
   `NFSE_GROUPED_SERIE` e `NFSE_FIN_NFSE` da MM para o app do AFFiNE; depois tirar o certificado da
   MM.
4. Piso da DPS: na primeira emissão o AFFiNE lê `GET dps-floors` da MM e grava o contador
   (`eclipses_accounting_dps_counters.seeded_from = 'MM'`). Sem resposta da MM, não emite. Para
   forçar um piso, use `NFSE_FIRST_DPS_NUMBER` (vale para a série que ainda não tem contador). Na
   série 2 de produção o mínimo é 1587, como na MM. Conferir com
   `SELECT * FROM eclipses_accounting_dps_counters;` depois da primeira nota.
5. Testar em homologação (`NFSE_ENVIRONMENT=homologacao`) com um mês pequeno; depois
   `producao`.

## Publicar

O app da Square roda a camada `/app` da imagem oficial do AFFiNE 0.27.4 (com o `node_modules` dela)
mais o `dist/main.js` compilado deste fork (workflow `eclipses-server.yml`, artefato
`server-dist`) e o `static/` do app (`eclipses-web.yml`, artefato `web`). Ver `square/README.md`.

- O `node_modules` da imagem oficial não tem `pdf-lib`; por isso o bundle do servidor embute
  `pdf-lib` (e `@pdf-lib/*`, `pako`, `tslib`) — opção `bundleDependencies` em
  `tools/cli/src/bundle.ts`. O QR Code do DANFSe é desenhado em vetor (`nfse/qr.ts`) e o ZIP usa
  `node:zlib`, sem dependência nova.
- Passos: rodar os dois workflows na branch publicada, baixar os artefatos com `gh run download`,
  zipar (web sem `.map`) e `squarecloud app commit <app> --file … --restart`. Definir as variáveis
  acima antes do restart.

## Testes

`packages/backend/server/src/plugins/eclipses-accounting/__tests__/` (ava): assinatura HMAC,
cliente das empresas, agrupamento (`planGrouped`), junção das transações, painel com a RoViolet
(configurada, desligada, sem resposta e fora/dentro da conta compartilhada), cifra, ZIP, DPS
assinada, certificado, DANFSe e QR Code (fixtures e certificados de teste da MM). Rodar sem o
binário nativo:

```sh
cd packages/backend/server
NODE_OPTIONS="--import=file:///<repo>/tools/cli/register.js" \
  npx ava --config <config sem o prelude> "src/plugins/eclipses-accounting/__tests__/*.spec.ts"
```

(o `ava.config.js` padrão carrega `src/prelude.ts`, que precisa do `server-native`).
