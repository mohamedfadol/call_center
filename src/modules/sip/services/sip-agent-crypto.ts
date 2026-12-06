import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(): Buffer {
  const raw = process.env.SIP_AGENT_ENCRYPTION_KEY || '';
  if (!/^[a-f\d]{64}$/i.test(raw)) throw new Error('SIP_AGENT_ENCRYPTION_KEY must be 64 hex characters');
  return Buffer.from(raw, 'hex');
}

export function encryptSipAgentSecret(plain: string): string {
  if (!plain) throw new Error('SIP password is required');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')}`;
}

export function decryptSipAgentSecret(value: string): string {
  const [version, iv, tag, data, extra] = value.split(':');
  if (version !== 'v1' || !iv || !tag || !data || extra) throw new Error('Unsupported SIP secret format');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
}