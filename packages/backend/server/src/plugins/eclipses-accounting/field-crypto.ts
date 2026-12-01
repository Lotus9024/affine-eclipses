// EclipSes: AES-256-GCM com AAD por campo (mesmo envelope do `FieldCrypto` da EclipSe MM) para o
// XML, o PDF e o tomador das notas guardados no banco.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

interface Envelope {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

/** Chave de 32 bytes em base64 (44 caracteres) ou hex (64 caracteres). */
export function parseEncryptionKey(value: string | undefined): Buffer | null {
  const text = value?.trim();
  if (!text) return null;
  const key = /^[0-9a-fA-F]{64}$/.test(text)
    ? Buffer.from(text, 'hex')
    : Buffer.from(text, 'base64');
  return key.length === 32 ? key : null;
}

export class FieldCrypto {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32)
      throw new Error(
        'ECLIPSES_ACCOUNTING_ENCRYPTION_KEY deve conter exatamente 32 bytes.'
      );
  }

  encrypt(plaintext: string, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const envelope: Envelope = {
      v: 1,
      iv: iv.toString('base64url'),
      tag: cipher.getAuthTag().toString('base64url'),
      data: encrypted.toString('base64url'),
    };
    return JSON.stringify(envelope);
  }

  decrypt(serialized: string, aad: string): string {
    const envelope = JSON.parse(serialized) as Envelope;
    if (envelope.v !== 1)
      throw new Error('Versão de criptografia não suportada.');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(envelope.iv, 'base64url')
    );
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }
}

export function noteAad(
  noteId: string,
  part: 'takerDocument' | 'takerName' | 'xml' | 'pdf'
): string {
  return `eclipses_accounting_note:${noteId}:${part}`;
}
