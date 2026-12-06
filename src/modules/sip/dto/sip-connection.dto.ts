export type SipProvider = 'GRANDSTREAM' | 'ASTERISK';
export interface SipConnectionInput {
  name: string;
  provider: SipProvider;
  sipDomain: string;
  websocketUrl: string;
  extension?: string | null;
  authUsername?: string | null;
  sipPassword?: string;
}
export type SipConnectionPatch = Partial<SipConnectionInput>;
export interface AuthenticatedTenant {
  organizationId: string;
  userId?: string;
}
export class SipHttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = 'SipHttpError'; }
}
