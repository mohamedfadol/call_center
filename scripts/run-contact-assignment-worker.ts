import { Queue, Worker } from 'bullmq';
import { redis } from '../shared/redis';
import { prisma } from '../shared/prisma';
import { executeAssignment } from '../src/modules/contacts/services/contact-assignment-engine';
const name='contact-assignment';const queue=new Queue(name,{connection:redis});
const worker=new Worker(name,async job=>{const {id,organizationId}=job.data;try{await executeAssignment(id,organizationId);}catch(error){await prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;const row=await tx.contactAssignmentExecution.findFirst({where:{id,organizationId,status:'PENDING'}});if(!row||row.nextAttemptAt>new Date())return;const settings=await tx.contactAssignmentEngineSettings.findUnique({where:{organizationId}});const attempts=row.attempts+1;const retry=!!settings&&attempts<settings.maxAttempts;await tx.contactAssignmentExecution.update({where:{id},data:{attempts,status:retry?'PENDING':'FAILED',nextAttemptAt:retry?new Date(Date.now()+settings!.retrySeconds*1000):new Date(),result:{reason:'EXECUTION_ERROR'}}});});console.error('Assignment execution failed',id,error);}}, {connection:redis});
worker.on('error',console.error);worker.on('failed',(job,e)=>console.error(job?.id,e));
let stopping=false;let timer:ReturnType<typeof setTimeout>;let running:Promise<void>|undefined;
async function poll(){try{const rows=await prisma.contactAssignmentExecution.findMany({where:{status:'PENDING',nextAttemptAt:{lte:new Date()}},orderBy:[{updatedAt:'asc'},{id:'asc'}],take:100});for(const row of rows){await queue.add('execute',{id:row.id,organizationId:row.organizationId},{jobId:row.id,removeOnComplete:true,removeOnFail:true});await prisma.contactAssignmentExecution.updateMany({where:{id:row.id,status:'PENDING'},data:{updatedAt:new Date()}});}}catch(e){console.error(e);}finally{if(!stopping)timer=setTimeout(startPoll,5000);}}
function startPoll(){running=poll();}
async function stop(){if(stopping)return;stopping=true;clearTimeout(timer);await running;await worker.close();await queue.close();await prisma.$disconnect();await redis.quit();}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());startPoll();
