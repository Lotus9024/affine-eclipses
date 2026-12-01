// Porte de tests/nfse-fixtures.ts da EclipSe MM (certificados e XML sintéticos, só de teste).
import { X509Certificate } from 'node:crypto';

import {
  OTHER_TEST_CERTIFICATE_PEM,
  TEST_CERTIFICATE_PEM,
} from './nfse-test-certificates';

export const TEST_CNPJ = '11222333000181';

/**
 * Certificados só de teste: o primeiro tem o CNPJ de teste no titular e chave criptografada com
 * `senha-de-teste`; o outro, outro CNPJ e chave sem senha.
 */
export function testCertificate(name: 'default' | 'other' = 'default') {
  const pem =
    name === 'default' ? TEST_CERTIFICATE_PEM : OTHER_TEST_CERTIFICATE_PEM;
  const certificate =
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(
      pem
    )![0];
  return {
    pem,
    password: name === 'default' ? 'senha-de-teste' : undefined,
    publicKeyPem: new X509Certificate(certificate).publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString(),
  };
}

/** NFS-e autorizada sintética, no formato devolvido pela Sefin Nacional. */
export function testNfseXml(
  options: {
    environment?: 1 | 2;
    taker?: boolean;
    amount?: string;
    dpsNumber?: number;
  } = {}
): string {
  const tpAmb = options.environment ?? 2;
  const key = '31313072112223330001810000000000000726109263791076';
  const amount = options.amount ?? '1.20';
  const nDps = options.dpsNumber ?? 7;
  const toma = options.taker
    ? '<toma><CPF>52998224725</CPF><xNome>Maria &amp; Silva</xNome></toma>'
    : '';
  return (
    `<?xml version="1.0" encoding="utf-8"?><NFSe versao="1.01" xmlns="http://www.sped.fazenda.gov.br/nfse">` +
    `<infNFSe Id="NFS${key}"><xLocEmi>Ipatinga</xLocEmi><xLocPrestacao>Ipatinga</xLocPrestacao>` +
    `<nNFSe>7</nNFSe><xLocIncid>Ipatinga</xLocIncid>` +
    `<xTribNac>Agenciamento, corretagem ou intermediação de bens móveis.</xTribNac>` +
    `<ambGer>${tpAmb}</ambGer><cStat>100</cStat><dhProc>2026-10-18T10:00:00-03:00</dhProc>` +
    `<nDFSe>1500</nDFSe><emit><CNPJ>${TEST_CNPJ}</CNPJ><xNome>EMPRESA TESTE LTDA</xNome>` +
    `<enderNac><xLgr>RUA A</xLgr><nro>1</nro><xBairro>CENTRO</xBairro><UF>MG</UF></enderNac>` +
    `<fone>3100000000</fone><email>contato@example.com</email></emit>` +
    `<valores><vLiq>${amount}</vLiq></valores>` +
    `<DPS versao="1.00"><infDPS Id="DPS313130721122233300018100001000000000000007">` +
    `<tpAmb>${tpAmb}</tpAmb><dhEmi>2026-10-18T09:59:00-03:00</dhEmi><serie>1</serie><nDPS>${nDps}</nDPS>` +
    `<dCompet>2026-10-18</dCompet><prest><CNPJ>${TEST_CNPJ}</CNPJ></prest>${toma}` +
    `<serv><cServ><cTribNac>100501</cTribNac><xDescServ>Taxa de intermediação - troca abc</xDescServ></cServ></serv>` +
    `<valores><vServPrest><vServ>${amount}</vServ></vServPrest><trib><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib></trib></valores>` +
    `</infDPS></DPS></infNFSe></NFSe>`
  );
}
