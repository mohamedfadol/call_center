import { createCipheriv, randomBytes } from 'node:crypto';
import { SipConnectionRepository } from '../repositories/sip-connection.repository';
import { SipConnectionInput, SipConnectionPatch, SipHttpError } from '../dto/sip-connection.dto';

function encrypt(secret: string): string {
  const hex = process.env.SIP_ENCRYPTION_KEY || '';
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('SIP_ENCRYPTION_KEY must be 64 hexadecimal characters');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hex,'hex'), iv);
  const ciphertext = Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ciphertext.toString('base64')}`;
}

function publicConnection(row: any) {
  if (!row) return null;
  const {sipPasswordEncrypted, ...safe} = row;
  return {...safe, hasSipPassword: Boolean(sipPasswordEncrypted)};
}

export class SipConnectionService {
  constructor(private readonly repository: SipConnectionRepository) {}
  async list(org: string) { 
    return (await this.repository.list(org)).map(publicConnection); 
  }

  async get(org: string,id: string) {
    const found = await this.repository.find(org,id);
    if (!found) throw new SipHttpError(404,'SIP connection not found');
    return publicConnection(found);
  }

  async create(org: string,input: SipConnectionInput) {
    const {sipPassword, ...data} = input;
    const saved = await this.repository.create({
      ...data, organizationId:org,
      ...(sipPassword ? {sipPasswordEncrypted:encrypt(sipPassword)} : {}),
    });
    return publicConnection(saved);
  }
  
  async update(org: string,id: string,input: SipConnectionPatch) {
    const {sipPassword, ...data} = input;
    const saved = await this.repository.update(org,id,{
      ...data,
      ...(sipPassword ? {sipPasswordEncrypted:encrypt(sipPassword)} : {}),
    });
    if (!saved) throw new SipHttpError(404,'SIP connection not found');
    return publicConnection(saved);
  }
  async remove(org: string,id: string) {
    if (!await this.repository.delete(org,id)) throw new SipHttpError(404,'SIP connection not found');
    return {deleted:true};
  }
}
