import { prisma } from '../shared/prisma';
async function main(){
 const keys=['contacts.ownership.view','contacts.ownership.assign','contacts.ownership.transfer','contacts.ownership.history'];
 for(const key of keys)await prisma.permission.upsert({where:{key},create:{key,description:key},update:{}});
 const organizationId=process.env.DEMO_ORGANIZATION_ID;if(!organizationId)return;
 const owner=await prisma.user.findFirst({where:{organizationId,status:'ACTIVE'}});if(!owner)throw new Error('Demo organization needs an active user');
 const contact=await prisma.contact.findFirst({where:{organizationId,email:'ownership-demo@example.invalid'}})??await prisma.contact.create({data:{organizationId,displayName:'Demo Ownership Customer',email:'ownership-demo@example.invalid'}});
 await prisma.contactOwnership.upsert({where:{contactId:contact.id},create:{contactId:contact.id,organizationId,ownerId:owner.id},update:{}});
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
