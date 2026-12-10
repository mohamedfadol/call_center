import { prisma } from '../shared/prisma';
async function main(){for(const key of ['contacts.assignment.execute','contacts.assignment.execution.view'])await prisma.permission.upsert({where:{key},create:{key,description:key},update:{}});}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
