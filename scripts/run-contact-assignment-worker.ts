import { Queue, Worker } from 'bullmq';
import { redis } from '../shared/redis';
import { prisma } from '../shared/prisma';
import { executeAssignment } from '../src/modules/contacts/services/contact-assignment-engine';
const name='contact-assignment';const queue=new Queue(name,{connection:redis});
const worker=new Worker(name,async job=>{await executeAssignment(job.data.id,job.data.organizationId);},{connection:redis});
worker.on('error',console.error);worker.on('failed',(job,e)=>console.error(job?.id,e));
let stopping=false;let timer:ReturnType<typeof setTimeout>;
async function poll(){try{const rows=await prisma.contactAssignmentExecution.findMany({where:{status:'PENDING'},orderBy:{updatedAt:'asc'},take:100});for(const row of rows){await queue.add('execute',{id:row.id,organizationId:row.organizationId},{jobId:row.id,removeOnComplete:true,removeOnFail:true});await prisma.contactAssignmentExecution.updateMany({where:{id:row.id,status:'PENDING'},data:{updatedAt:new Date()}});}}catch(e){console.error(e);}finally{if(!stopping)timer=setTimeout(poll,5000);}}
async function stop(){stopping=true;clearTimeout(timer);await worker.close();await queue.close();await prisma.$disconnect();await redis.quit();}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());void poll();
