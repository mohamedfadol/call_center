import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../shared/prisma';
import { redis } from '../../../shared/redis';
import { authMiddleware, type AuthRequest } from '../../../shared/auth';
import { loadAuthorization, requirePermission } from '../../modules/rbac/permission.middleware';
const router = Router();
const schema = z.object({name:z.string().trim().min(1).max(100),color:z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional()});
router.get('/health', (_req,res)=>res.json({success:true,service:'labels'}));
router.use(authMiddleware,loadAuthorization);
router.use(async (req:AuthRequest,res,next)=>{
  try {
    const u=req.user!;
    const n=Number(await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",1,`bevatel:labels:${u.organizationId}:${u.id}`));
    if(n>60){res.set('Retry-After','60').status(429).json({success:false,message:'Too many requests'});return;}
    next();
  } catch(e){next(e);}
});
router.get('/',requirePermission('labels.view'),async(req:AuthRequest,res)=>{
  const organizationId=req.user!.organizationId;
  const query=z.object({search:z.string().trim().max(100).optional(),page:z.coerce.number().int().min(1).max(100000).optional(),perPage:z.coerce.number().int().min(1).max(100).default(20)}).parse(req.query);
  const where={organizationId,...(query.search?{name:{contains:query.search}}:{})};
  const [data,total]=await prisma.$transaction([prisma.label.findMany({where,orderBy:[{name:'asc'},{id:'asc'}],...(query.page?{skip:(query.page-1)*query.perPage,take:query.perPage}:{})}),prisma.label.count({where})]);
  res.json({success:true,data,pagination:{page:query.page??1,perPage:query.page?query.perPage:total,total}});
});
router.post('/',requirePermission('labels.manage'),async(req:AuthRequest,res)=>{
  const data=schema.parse(req.body);
  const label=await prisma.label.create({data:{...data,organizationId:req.user!.organizationId}});
  res.status(201).json({success:true,data:label});
});
router.patch('/:id',requirePermission('labels.manage'),async(req:AuthRequest,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  const data=schema.parse(req.body);
  const result=await prisma.label.updateMany({where:{id,organizationId:req.user!.organizationId},data});
  res.status(result.count?200:404).json({success:!!result.count,message:result.count?'Label updated':'Label not found'});
});
router.delete('/:id',requirePermission('labels.manage'),async(req:AuthRequest,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  const organizationId=req.user!.organizationId;
  const result=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM label WHERE id=${id} AND organizationId=${organizationId} FOR UPDATE`;
    const label=await tx.label.findFirst({where:{id,organizationId},include:{_count:{select:{conversations:true,contacts:true,campaigns:true}}}});
    if(!label)return 404;
    if(Object.values(label._count).some(n=>n>0))return 409;
    await tx.label.delete({where:{id}});return 200;
  });
  res.status(result).json({success:result===200,message:result===200?'Label deleted':result===409?'Label is in use':'Label not found'});
});
// Organization-wide label managers only, until conversation scope enforcement is centralized.
router.put('/:id/conversations/:conversationId',requirePermission('labels.manage'),requirePermission('conversations.view.organization'),async(req:AuthRequest,res)=>{
  const id=z.string().uuid().parse(req.params.id);
  const conversationId=z.string().uuid().parse(req.params.conversationId);
  const {assigned}=z.object({assigned:z.boolean()}).parse(req.body);
  const organizationId=req.user!.organizationId;
  const ok=await prisma.$transaction(async tx=>{
    const label=await tx.label.findFirst({where:{id,organizationId}});
    const conversation=await tx.conversation.findFirst({where:{id:conversationId,organizationId}});
    if(!label||!conversation)return false;
    if(assigned)await tx.conversationLabel.upsert({where:{conversationId_labelId:{conversationId,labelId:id}},create:{organizationId,conversationId,labelId:id},update:{}});
    else await tx.conversationLabel.deleteMany({where:{organizationId,conversationId,labelId:id}});
    return true;
  });
  res.status(ok?200:404).json({success:ok,message:ok?'Labels updated':'Label or conversation not found'});
});
router.use((err:any,_req:any,res:any,next:any)=>{
  if(err instanceof z.ZodError)return res.status(422).json({success:false,message:'Validation failed',errors:err.flatten()});
  if(err?.code==='P2002')return res.status(409).json({success:false,message:'Label already exists'});
  next(err);
});
export default router;
