import { incomingCallDispatcher } from './incoming-call-push.instance';
import { Router } from 'express';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import prisma from '../../../shared/prisma';
import type { AuthenticatedRequest } from '../../middleware/auth.middleware';
const router = Router();

router.put('/device', async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) { 
      res.status(422).json({
        success: false,
        message: 'Invalid device token'
      }); 
      return; 
    }
    const claims = jwt.decode(req.headers.authorization!.split(' ')[1]);
    if (!claims || typeof claims === 'string' || !claims.exp) { 
      res.status(401).json({success: false}); 
      return; 
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const data = {
      token, 
      organizationId: user.organizationId,
      userId: user.id,
      expiresAt: new Date(claims.exp*1000)
    };
    await prisma.deviceToken.upsert({where:{tokenHash},create:{tokenHash,...data},update:data});
    res.json({success:true});
  } catch (e) { 
    next(e); 
  }
});
router.post('/device/remove', async (req: AuthenticatedRequest,res,next)=>{
  try {
    const token=req.body?.token;
    if(typeof token !== 'string' || token.length>4096){
      res.status(422).json({success:false});
      return;
    }
    await prisma.deviceToken.deleteMany({
      where:{
        tokenHash: createHash('sha256').update(token).digest('hex'),
        userId: req.user!.id,
        organizationId: req.user!.organizationId
        
      }});
    res.json({success:true});
  } catch(e){next(e);}
});
router.get('/calls/:id/status', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(req.params.id);
    const target = incomingCallDispatcher.get(id, req.user!.id, req.user!.organizationId);
    if (!target) { res.status(404).json({ success: false, message: 'Call unavailable' }); return; }
    const call = await prisma.pbxCall.findFirst({ where: { id, organizationId: target.organizationId, pbxServerId: target.pbxServerId, status: 'RINGING' }, select: { id: true } });
    if (!call || !incomingCallDispatcher.get(id, req.user!.id, req.user!.organizationId)) { res.status(404).json({ success: false, message: 'Call unavailable' }); return; }
    res.json({ success: true, data: { callId: id, status: 'RINGING', extension: target.extension, expiresAt: target.expiresAt } });
  } catch (e) { next(e); }
});
export default router;
