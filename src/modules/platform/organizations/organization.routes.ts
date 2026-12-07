import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../../../shared/prisma';
import { platformAuth, requirePlatformPermission, PlatformRequest } from '../auth/platform-auth.middleware';
import type { OrganizationStatus } from '../../../../generated/prisma/client';
const router = Router();
const statuses = z.enum(['ACTIVE','PENDING','SUSPENDED','REJECTED']);
const query = z.object({ search: z.string().trim().max(150).default(''), status: statuses.optional(), page: z.coerce.number().int().min(1).max(100000).default(1), perPage: z.coerce.number().int().min(1).max(100).default(20) });
const select = { id:true, name:true, slug:true, status:true, createdAt:true, updatedAt:true, _count:{select:{users:true,channelAccounts:true}} } as const;
const permission = (action:string) => requirePlatformPermission('platform.organizations.'+action);
router.use(platformAuth, permission('view'));
router.get('/', async (req,res) => {
 const parsed=query.safeParse(req.query); if(!parsed.success){res.status(422).json({success:false,code:'INVALID_QUERY'});return;}
 const {search,status,page,perPage}=parsed.data;
 const where={ ...(status?{status}:{}), ...(search?{OR:[{name:{contains:search}},{slug:{contains:search}}]}:{}) };
 const [items,total,groups]=await prisma.$transaction([prisma.organization.findMany({where,select,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(page-1)*perPage,take:perPage}),prisma.organization.count({where}),prisma.organization.groupBy({by:['status'],_count:{_all:true}})]);
 res.json({success:true,data:{items,total,page,perPage,groups}});
});
router.get('/:id', async(req,res)=>{const item=await prisma.organization.findUnique({where:{id:req.params.id},select}); if(!item){res.status(404).json({success:false,code:'NOT_FOUND'});return;} res.json({success:true,data:item});});
router.get('/:id/audit-logs',requirePlatformPermission('platform.audit.view'),async(req,res)=>{const items=await prisma.platformAuditLog.findMany({where:{entityType:'Organization',entityId:req.params.id},orderBy:{createdAt:'desc'},take:100,select:{id:true,action:true,metadata:true,createdAt:true,platformUser:{select:{name:true}}}});res.json({success:true,data:items});});
const transitions: {action:string;from:OrganizationStatus;to:OrganizationStatus}[]=[{action:'approve',from:'PENDING',to:'ACTIVE'},{action:'reject',from:'PENDING',to:'REJECTED'},{action:'suspend',from:'ACTIVE',to:'SUSPENDED'},{action:'activate',from:'SUSPENDED',to:'ACTIVE'}];
for(const {action,from,to} of transitions){
 router.post('/:id/'+action,permission(action),async(req:PlatformRequest,res)=>{
 const body=z.object({reason:z.string().trim().min(3).max(500)}).safeParse(req.body);if(!body.success){res.status(422).json({success:false,code:'REASON_REQUIRED'});return;}
 const id=z.uuid().safeParse(req.params.id);if(!id.success){res.status(422).json({success:false,code:'INVALID_ID'});return;}
 const result=await prisma.$transaction(async tx=>{
 const changed=await tx.organization.updateMany({where:{id:id.data,status:from},data:{status:to}});if(!changed.count)return false;
 await tx.platformAuditLog.create({data:{platformUserId:req.platformUser!.id,action:'organization.'+action,entityType:'Organization',entityId:id.data,metadata:{from,to,reason:body.data.reason}}});return true;
 });if(!result){res.status(409).json({success:false,code:'INVALID_STATUS_OR_NOT_FOUND'});return;}res.json({success:true,data:{id:id.data,status:to}});
 });
}
export default router;
