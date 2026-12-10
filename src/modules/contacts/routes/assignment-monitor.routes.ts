import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../../shared/prisma';
import { requirePermission } from '../../rbac/permission.middleware';
import { AppError } from '../../../middleware/app-error';
export const assignmentMonitorRouter = Router();
const r = assignmentMonitorRouter;
const view = requirePermission('contacts.assignment.monitor.view');
r.get('/assignment-monitor', requirePermission('contacts.view'), view, async (req,res,next)=>{try {
 const {organizationId}=res.locals.authorization;
 const q=z.object({page:z.coerce.number().int().min(1).max(100000),perPage:z.coerce.number().int().min(1).max(100),status:z.enum(['PENDING','ASSIGNED','SKIPPED','FAILED','CANCELLED']).optional()}).parse(req.query);
 const where={organizationId,...(q.status?{status:q.status}:{})};
 const [rows,total,counts]=await prisma.$transaction([prisma.contactAssignmentExecution.findMany({where,orderBy:[{updatedAt:'desc'},{id:'asc'}],skip:(q.page-1)*q.perPage,take:q.perPage}),prisma.contactAssignmentExecution.count({where}),prisma.contactAssignmentExecution.groupBy({by:['status'],where:{organizationId},_count:{_all:true}})]);
 const contacts=await prisma.contact.findMany({where:{organizationId,id:{in:rows.map(x=>x.contactId)}},select:{id:true,displayName:true}});
 res.json({success:true,data:rows.map(x=>({...x,contactName:contacts.find(c=>c.id===x.contactId)?.displayName??null})),counts:counts.map(x=>({status:x.status,count:x._count._all})),pagination:{page:q.page,perPage:q.perPage,total}});
}catch(e){next(e);}});
for(const action of ['retry','cancel'] as const){
 r.post('/assignment-monitor/:id/'+action,requirePermission('contacts.view'),view,requirePermission('contacts.assignment.execution.'+action),async(req,res,next)=>{try{
 const {organizationId,userId}=res.locals.authorization;const id=z.string().uuid().parse(req.params.id);
 const data=await prisma.$transaction(async tx=>{
 await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;
 const row=await tx.contactAssignmentExecution.findFirst({where:{id,organizationId}});
 if(!row)throw new AppError('Execution not found',404);
 if(action==='cancel'?row.status!=='PENDING':row.status!=='FAILED')throw new AppError('Execution state changed',409);
 if(action==='retry'){
 const settings=await tx.contactAssignmentEngineSettings.findUnique({where:{organizationId}});
 if(!settings||(row.automatic&&!settings.enabled))throw new AppError('Assignment settings unavailable or disabled',409);
 if(!await tx.user.findFirst({where:{id:row.actorId,organizationId,status:'ACTIVE'}}))throw new AppError('Execution actor inactive',409);
 }
 const updated=await tx.contactAssignmentExecution.update({where:{id},data:action==='cancel'?{status:'CANCELLED',result:{reason:'MANUAL_CANCEL'}}:{status:'PENDING',attempts:0,nextAttemptAt:new Date(),result:{reason:'MANUAL_RETRY'}}});
 await tx.permissionAuditLog.create({data:{organizationId,actorUserId:userId,action:'ASSIGNMENT_EXECUTION_'+action.toUpperCase(),targetId:id,details:{before:row.status,after:updated.status,previousAttempts:row.attempts}}});return updated;
 });res.json({success:true,data});
 }catch(e){next(e);}});
}
