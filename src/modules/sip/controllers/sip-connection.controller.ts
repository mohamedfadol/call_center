import type { Request, Response } from 'express';
import { SipConnectionService } from '../services/sip-connection.service';
import { validateSipInput, validateConnectionId } from '../validators/sip-connection.validator';
import { SipConnectionInput, SipConnectionPatch, SipHttpError } from '../dto/sip-connection.dto';
type Handler = (req: Request,res: Response) => Promise<unknown>;

function wrap(fn: Handler) {
  return (req: Request,res: Response) => { Promise.resolve(fn(req,res)).catch((error: unknown) => {
    const status = error instanceof SipHttpError ? error.status : 500;
    if (status === 500) console.error('[SIP] Request failed:',error);
    res.status(status).json({success:false,message:status===500?'Internal server error':(error as Error).message,more_info:null,data:null});
  }); };
}

function tenant(req: Request): string { 
  const principal = (req as Request & {user?: {organizationId?: unknown}}).user;
  if (!principal || typeof principal.organizationId !== 'string' || !principal.organizationId) throw new SipHttpError(401,'Authentication required');
  return principal.organizationId;
}
const ok = (res:Response,data:unknown,message='Success',status=200) => res.status(status).json({success:true,message,more_info:null,data});

export class SipConnectionController {
  constructor(private readonly service:SipConnectionService) {}
  list = wrap(async(req,res)=>ok(res,await this.service.list(tenant(req))));
  get = wrap(async(req,res)=>ok(res,await this.service.get(tenant(req),validateConnectionId(req.params.id))));
  create = wrap(async(req,res)=>ok(res,await this.service.create(tenant(req),validateSipInput(req.body) as SipConnectionInput),'SIP connection saved',201));
  update = wrap(async(req,res)=>ok(res,await this.service.update(tenant(req),validateConnectionId(req.params.id),validateSipInput(req.body,true) as SipConnectionPatch),'SIP connection updated'));
  remove = wrap(async(req,res)=>ok(res,await this.service.remove(tenant(req),validateConnectionId(req.params.id)),'SIP connection deleted'));
}
