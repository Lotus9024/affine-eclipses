import { createPrivateKey, type KeyObject, X509Certificate } from 'node:crypto';

/** Certificado A1 ICP-Brasil da empresa, aberto em memória; a chave nunca vai para disco. */
export interface A1Certificate {
  privateKey: KeyObject;
  /** PEM da chave privada sem senha, para o mTLS. */
  privateKeyPem: string;
  /** Cadeia em PEM, titular primeiro, para o mTLS. */
  certificateChainPem: string;
  /** Certificado do titular em DER/base64, para `KeyInfo/X509Data`. */
  certificateBase64: string;
  notAfter: Date;
}

const PEM_BLOCK = /-----BEGIN ([A-Z ]+)-----[\s\S]+?-----END \1-----/g;

/**
 * Abre o PEM exportado do `.pfx` (chave privada, criptografada ou não, e certificados) e escolhe o
 * certificado cujo titular contém o CNPJ do prestador e que corresponde à chave. Falha se a senha,
 * o CNPJ ou a validade não conferirem.
 */
export function loadA1Certificate(
  pem: string,
  password: string | undefined,
  cnpj: string,
  now = new Date()
): A1Certificate {
  const blocks = [...pem.matchAll(PEM_BLOCK)].map(match => ({
    label: match[1] ?? '',
    text: match[0],
  }));
  const keyBlock = blocks.find(block => block.label.endsWith('PRIVATE KEY'));
  if (!keyBlock) throw new Error('Certificado NFS-e sem chave privada.');
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(
      password
        ? { key: keyBlock.text, passphrase: password }
        : { key: keyBlock.text }
    );
  } catch {
    throw new Error('Certificado NFS-e ilegível ou senha incorreta.');
  }
  const certificates = blocks
    .filter(block => block.label === 'CERTIFICATE')
    .map(block => new X509Certificate(block.text));
  const holder = certificates.find(
    certificate =>
      certificate.subject.includes(cnpj) &&
      certificate.checkPrivateKey(privateKey)
  );
  if (!holder) throw new Error('Certificado NFS-e sem o CNPJ do prestador.');
  const notAfter = new Date(holder.validTo);
  if (notAfter.getTime() <= now.getTime())
    throw new Error('Certificado NFS-e vencido.');
  const chain = [
    holder,
    ...certificates.filter(certificate => certificate !== holder),
  ];
  return {
    privateKey,
    privateKeyPem: privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
    certificateChainPem: chain
      .map(certificate => certificate.toString())
      .join('\n'),
    certificateBase64: holder.raw.toString('base64'),
    notAfter,
  };
}
