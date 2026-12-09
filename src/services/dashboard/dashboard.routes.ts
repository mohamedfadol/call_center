import { Router } from 'express';
import { authMiddleware } from '../../../shared/auth';
import { loadAuthorization, requirePermission } from '../../modules/rbac/permission.middleware';
import { profilePerformance } from '../../modules/profile/routes/profile-performance';
import type { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { AgentPresenceService } from '../../modules/agent-presence/services/agent-presence.service';
import { prisma } from '../../../shared/prisma';
import { redis } from '../../../shared/redis';
const router = Router();
const presence = new AgentPresenceService();
router.use(authMiddleware, loadAuthorization, requirePermission('dashboard.view'));
router.get('/overview', profilePerformance);
router.get('/presence', async (req: AuthenticatedRequest, res, next) => {
 const user=req.user;
 if(!user){res.sendStatus(401);return;}
 const page=Number(req.query.page??1), perPage=Number(req.query.perPage??10);
 const status=req.query.status??'', teamId=req.query.teamId??'';
 if(!Number.isSafeInteger(page)||page<1||page>100000||![10,20,50,100].includes(perPage)||typeof status!=='string'||!['','ONLINE','AVAILABLE','BUSY','AWAY','ON_CALL','OFFLINE'].includes(status)||typeof teamId!=='string'||teamId.length>36){res.status(422).json({success:false,message:'Invalid filters'});return;}
 try {
 const n=Number(await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",1,`bevatel:dashboard:presence:${user.organizationId}:${user.id}`));
 if(n>20){res.setHeader('Retry-After','60');res.status(429).json({success:false,message:'Too many requests'});return;}
 }catch{res.status(503).json({success:false,message:'Presence unavailable'});return;}
 try{
 const org=user.organizationId;
 const teams=await prisma.team.findMany({where:{organizationId:org,isActive:true},select:{id:true,name:true},orderBy:{name:'asc'}});
 if(teamId&&!teams.some(t=>t.id===teamId)){res.status(422).json({success:false,message:'Invalid team'});return;}
 const users=await prisma.user.findMany({where:{organizationId:org,status:'ACTIVE'},select:{id:true,name:true,teamMembers:{where:{team:{organizationId:org,isActive:true}},select:{team:{select:{id:true,name:true}}}}},orderBy:[{name:'asc'},{id:'asc'}]});
 const summary={online:0,available:0,busy:0,away:0,onCall:0,offline:0,total:users.length};
 const items=[];
 for(let i=0;i<users.length;i+=15){
 const batch=await Promise.all(users.slice(i,i+15).map(async u=>{const s=await presence.getSnapshot({organizationId:org,userId:u.id});return {id:u.id,name:u.name,teams:u.teamMembers.map(m=>m.team),status:s.effectiveStatus,connected:s.connected};}));
 for(const a of batch){if(a.connected)summary.online++;if(a.status==='AVAILABLE')summary.available++;if(a.status==='BUSY')summary.busy++;if(a.status==='AWAY')summary.away++;if(a.status==='ON_CALL')summary.onCall++;if(a.status==='OFFLINE')summary.offline++;if((!teamId||a.teams.some(t=>t.id===teamId))&&(!status||(status==='ONLINE'?a.connected:a.status===status)))items.push(a);}
 }
 const total=items.length;
 res.setHeader('Cache-Control','private, no-store');res.json({success:true,data:{items:items.slice((page-1)*perPage,page*perPage),total,page,perPage,totalPages:Math.max(1,Math.ceil(total/perPage)),summary,teams}});
 }catch(error){next(error);}
});
export default router;
