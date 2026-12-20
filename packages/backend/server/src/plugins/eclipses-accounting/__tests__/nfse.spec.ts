// Porte de tests/nfse.test.ts da EclipSe MM (DPS, certificado, DANFSe) mais o QR Code em vetor.
import { createHash, createVerify } from 'node:crypto';

import test from 'ava';

import { loadA1Certificate } from '../nfse/certificate';
import { renderDanfse } from '../nfse/danfse';
import { buildInfDps, dpsId, type DpsInput, signDps } from '../nfse/dps';
import { parseNfseXml } from '../nfse/nfse-xml';
import { encodeQr } from '../nfse/qr';
import { certificateBase64, nfseSettings } from '../settings';
import {
  TEST_CNPJ,
  testCertificate,
  testNfseXml,
} from './fixtures/nfse-fixtures';

const fixture = testCertificate();
const certificate = loadA1Certificate(fixture.pem, fixture.password, TEST_CNPJ);

const input: DpsInput = {
  environment: 'HOMOLOGACAO',
  providerCnpj: TEST_CNPJ,
  municipalityCode: '3131307',
  serie: 1,
  number: 42,
  issuedAt: new Date('2026-10-18T13:00:00.000Z'),
  competenceDate: '2026-10-18',
  serviceCode: '100501',
  description: 'Taxa de intermediação <MM> & cia',
  amountCents: 120,
  simplesTaxPercent: '6.00',
  taker: { document: '529.982.247-25', name: 'Maria & Silva' },
};

test('DPS assinada confere digest e assinatura com o certificado', t => {
  const signed = signDps(input, certificate);
  t.is(signed.id, 'DPS3131307211222333000181000010000000000000' + '42');
  t.is(signed.id.length, 45);
  const inf = /<infDPS [\s\S]*?<\/infDPS>/.exec(signed.xml)![0];
  t.false(inf.includes('xmlns'), 'infDPS herda o namespace do DPS');
  const canonical = inf.replace(
    '<infDPS ',
    '<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" '
  );
  const digest = createHash('sha1').update(canonical).digest('base64');
  t.is(/<DigestValue>([^<]+)/.exec(signed.xml)![1], digest);
  const signedInfo = /<SignedInfo>[\s\S]*?<\/SignedInfo>/
    .exec(signed.xml)![0]
    .replace(
      '<SignedInfo>',
      '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">'
    );
  const value = /<SignatureValue>([^<]+)/.exec(signed.xml)![1]!;
  t.true(
    createVerify('RSA-SHA1')
      .update(signedInfo)
      .verify(fixture.publicKeyPem, value, 'base64')
  );
  t.regex(inf, /<tpAmb>2<\/tpAmb>/);
  t.regex(inf, /<dhEmi>2026-10-18T10:00:00-03:00<\/dhEmi>/);
  t.regex(
    inf,
    /<toma><CPF>52998224725<\/CPF><xNome>Maria &amp; Silva<\/xNome><\/toma>/
  );
  t.regex(
    inf,
    /<xDescServ>Taxa de intermediação &lt;MM&gt; &amp; cia<\/xDescServ>/
  );
  t.regex(inf, /<vServ>1.20<\/vServ>/);
  t.regex(inf, /<pTotTribSN>6.00<\/pTotTribSN>/);
});

test('DPS sem tomador identificado e em produção', t => {
  const signed = signDps(
    { ...input, environment: 'PRODUCAO', taker: null },
    certificate
  );
  t.false(signed.xml.includes('<toma>'));
  t.regex(signed.xml, /<tpAmb>1<\/tpAmb>/);
  t.is(
    dpsId({
      municipalityCode: '3131307',
      providerCnpj: TEST_CNPJ,
      serie: 12,
      number: 3,
    }),
    'DPS3131307211222333000181000120000000000000' + '03'
  );
});

test('código TradeS (172501) vai no cTribNac', t => {
  const inf = buildInfDps({ ...input, serviceCode: '172501' }).xml;
  t.regex(inf, /<cTribNac>172501<\/cTribNac>/);
});

test('certificado recusa senha errada, outro CNPJ ou validade vencida', t => {
  t.throws(() => loadA1Certificate(fixture.pem, 'errada', TEST_CNPJ), {
    message: /senha incorreta/,
  });
  t.throws(
    () => loadA1Certificate(fixture.pem, fixture.password, '00000000000191'),
    { message: /CNPJ/ }
  );
  const other = testCertificate('other');
  t.throws(() => loadA1Certificate(other.pem, undefined, TEST_CNPJ), {
    message: /CNPJ/,
  });
  t.truthy(loadA1Certificate(other.pem, undefined, '00000000000191').notAfter);
  t.throws(
    () =>
      loadA1Certificate(
        fixture.pem,
        fixture.password,
        TEST_CNPJ,
        new Date('2200-01-01')
      ),
    { message: /vencido/ }
  );
});

test('certificado inteiro ou em partes _1, _2, … (limite da Square Cloud)', t => {
  const base64 = Buffer.from(fixture.pem).toString('base64');
  const third = Math.ceil(base64.length / 3);
  const parts = {
    NFSE_CERT_PEM_BASE64_1: `${base64.slice(0, third)}\n`,
    NFSE_CERT_PEM_BASE64_2: ` ${base64.slice(third, 2 * third)} `,
    NFSE_CERT_PEM_BASE64_3: base64.slice(2 * third),
  };
  t.is(certificateBase64(parts), base64);
  t.is(
    certificateBase64({ ...parts, NFSE_CERT_PEM_BASE64: '  ' }),
    base64,
    'em branco, o inteiro dá lugar às partes'
  );
  t.is(
    certificateBase64({
      NFSE_CERT_PEM_BASE64: 'AAAA',
      NFSE_CERT_PEM_BASE64_1: 'BBBB',
    }),
    'AAAA'
  );
  t.is(
    certificateBase64({
      NFSE_CERT_PEM_BASE64_1: 'AA',
      NFSE_CERT_PEM_BASE64_3: 'CC',
    }),
    'AA',
    'para na primeira ausente'
  );
  const ten = Object.fromEntries(
    Array.from({ length: 10 }, (_, index) => [
      `NFSE_CERT_PEM_BASE64_${index + 1}`,
      String(index),
    ])
  );
  t.is(certificateBase64(ten), '012345678');
});

test('parâmetros fiscais: finNFSe só em homologação por padrão', t => {
  const base = {
    workspaceId: 'ws',
    mmUrl: '',
    payUrl: '',
    tradesUrl: '',
    rovioletUrl: '',
    nfseEnvironment: 'homologacao',
    providerCnpj: '66732459000198',
    municipalityCode: '3131307',
    simplesTaxPercent: '15.50',
    groupedSerie: 2,
    finNfse: '',
    firstDpsNumber: 1,
    serviceCode: '100501',
    serviceDescription: 'Taxa de intermediação de negócios - EclipSe MM',
    tradesEnabled: false,
    tradesServiceCode: '172501',
    tradesServiceDescription: 'Assinatura - EclipSe TradeS',
    timeoutMs: 60000,
  };
  t.is(nfseSettings(base).finNfse, true);
  t.is(nfseSettings({ ...base, nfseEnvironment: 'producao' }).finNfse, false);
  t.is(
    nfseSettings({ ...base, nfseEnvironment: 'producao', finNfse: 'sim' })
      .finNfse,
    true
  );
  t.throws(() => nfseSettings({ ...base, simplesTaxPercent: '' }), {
    message: /NFSE_SIMPLES_TAX_PERCENT/,
  });
});

test('XML autorizado vira DANFSe em PDF com tomador e aviso de homologação', async t => {
  const parsed = parseNfseXml(testNfseXml({ taker: true }));
  t.is(parsed.accessKey.length, 50);
  t.is(parsed.number, '7');
  t.is(parsed.environment, 'HOMOLOGACAO');
  t.deepEqual(parsed.taker, { document: '52998224725', name: 'Maria & Silva' });
  t.is(parsed.serviceCents, 120);
  const pdf = await renderDanfse(testNfseXml({ taker: true }));
  t.is(pdf.subarray(0, 5).toString(), '%PDF-');
  t.true(pdf.length > 3_000);
  t.is(parseNfseXml(testNfseXml({ environment: 1 })).environment, 'PRODUCAO');
  t.is(parseNfseXml(testNfseXml()).taker, null);
});

test('finNFSe só entra quando pedido, logo depois de tpEmit (leiaute novo da Sefin)', t => {
  const base = {
    ...input,
    serie: 2,
    number: 1587,
    competenceDate: '2026-10-31',
    description: 'Taxa',
    amountCents: 100,
    simplesTaxPercent: '15.50',
    taker: null,
  };
  t.notRegex(buildInfDps(base).xml, /finNFSe/);
  t.regex(
    buildInfDps({ ...base, finNfse: true }).xml,
    /<tpEmit>1<\/tpEmit><finNFSe>0<\/finNFSe><cLocEmi>/
  );
  t.regex(
    buildInfDps({ ...base, finNfse: true }).xml,
    /<\/prest><indDest>0<\/indDest><serv>/
  );
  t.notRegex(buildInfDps(base).xml, /indDest/);
});

test('QR Code: versão mínima, padrões fixos e máscara escolhida', t => {
  const url =
    'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=31313072112223330001810000000000000726109263791076';
  const qr = encodeQr(url, 'M');
  // 103 bytes em modo byte com correção M cabem na versão 6 (41x41)
  t.is(qr.version, 6);
  t.is(qr.size, 41);
  t.true(qr.mask >= 0 && qr.mask < 8);
  // localizadores: borda escura 7x7 com anel claro e centro 3x3 escuro
  const finder = (x0: number, y0: number) => {
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++) {
        const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        if (qr.modules[y0 + y]![x0 + x] !== (ring !== 2)) return false;
      }
    return true;
  };
  t.true(finder(0, 0));
  t.true(finder(qr.size - 7, 0));
  t.true(finder(0, qr.size - 7));
  // módulo escuro fixo
  t.true(qr.modules[qr.size - 8]![8]);
  // mesma entrada, mesma matriz (determinístico)
  t.deepEqual(encodeQr(url, 'M').modules, qr.modules);
  t.is(encodeQr('x'.repeat(300), 'M').version, 13);
});
