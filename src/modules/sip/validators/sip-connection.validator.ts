import { SipConnectionInput, SipConnectionPatch, SipHttpError } from '../dto/sip-connection.dto';

const allowed = new Set(['name','provider','sipDomain','websocketUrl','extension','authUsername','sipPassword']);

function str(value: unknown, field: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null || value === '') {
    if (required) throw new SipHttpError(422, `${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new SipHttpError(422, `${field} must be a string`);
  const result = value.trim();
  if (!result || result.length > max) throw new SipHttpError(422, `${field} must contain 1-${max} characters`);
  return result;
}

export function validateSipInput(raw: unknown, patch = false): SipConnectionInput | SipConnectionPatch {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SipHttpError(422, 'Invalid request body');
  const input = raw as Record<string, unknown>;

  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new SipHttpError(422, `Unknown field: ${key}`);
  if (patch && !Object.keys(input).length) throw new SipHttpError(422, 'No fields to update');

  const result: Record<string, unknown> = {};

  for (const [field,max] of [['name',120],['sipDomain',255],['websocketUrl',500],['extension',50],['authUsername',100],['sipPassword',500]] as const) {
    if (!patch || Object.prototype.hasOwnProperty.call(input,field)) {
      const required = ['name','sipDomain','websocketUrl'].includes(field) && !patch;
      const value = str(input[field],field,max,required);
      if (value !== undefined) result[field] = value;
      else if (patch && (field === 'extension' || field === 'authUsername') && input[field] === null) result[field] = null;
      else if (patch && input[field] !== undefined) throw new SipHttpError(422, `${field} cannot be empty`);
    }
  }

  if (!patch || Object.prototype.hasOwnProperty.call(input,'provider')) {
    const provider = str(input.provider,'provider',30,!patch);
    if (provider && provider !== 'GRANDSTREAM' && provider !== 'ASTERISK') throw new SipHttpError(422,'Unsupported SIP provider');
    if (provider) result.provider = provider;
  }

  if (result.sipDomain && (!/^[a-zA-Z0-9.:-]+$/.test(String(result.sipDomain)) || String(result.sipDomain).includes('..'))) throw new SipHttpError(422,'Invalid SIP domain or host');
  
  if (result.websocketUrl) {
    let url: URL;
    try {
       url = new URL(String(result.websocketUrl)); 
      } catch { 
        throw new SipHttpError(422,'Invalid WebSocket URL'); 
      }
    if (url.protocol !== 'wss:' || !url.hostname || url.username || url.password || url.hash) throw new SipHttpError(422,'A secure wss:// URL is required');
  }
  return result as unknown as SipConnectionInput | SipConnectionPatch;
}

export function validateConnectionId(id: unknown): string {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new SipHttpError(400,'Invalid connection ID');
  return id;
}
