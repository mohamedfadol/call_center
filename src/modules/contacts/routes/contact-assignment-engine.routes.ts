import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../../shared/prisma';
import { requirePermission } from '../../rbac/permission.middleware';
import { AppError } from '../../../middleware/app-error';
export const assignmentEngineRouter=Router();
assignmentEngineRouter.post('/:id/assignment-execution',requirePermission('contacts.view'),requirePermission('contacts.assignment.execute'),async(req,res,next)=>{try{
 const {organizationId,userId}=res.locals.authorization;const contactId=z.string().uuid().parse(req.params.id);
 const data=await prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;if(!await tx.contact.findFirst({where:{id:contactId,organizationId}}))throw new AppError('Contact not found',404);return tx.contactAssignmentExecution.upsert({where:{organizationId_contactId:{organizationId,contactId}},create:{organizationId,contactId,actorId:userId,status:'PENDING'},update:{}});});res.status(202).json({success:true,data});
}catch(e){next(e);}});
assignmentEngineRouter.get('/:id/assignment-execution',requirePermission('contacts.view'),requirePermission('contacts.assignment.execution.view'),async(req,res,next)=>{try{const {organizationId}=res.locals.authorization;const contactId=z.string().uuid().parse(req.params.id);if(!await prisma.contact.findFirst({where:{id:contactId,organizationId}}))throw new AppError('Contact not found',404);res.json({success:true,data:await prisma.contactAssignmentExecution.findUnique({where:{organizationId_contactId:{organizationId,contactId}}})});}catch(e){next(e);}});
