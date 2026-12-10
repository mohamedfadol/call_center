import { prisma } from '../shared/prisma';
async function main(){
 for(const key of ['contacts.settings.view','contacts.settings.manage'])await prisma.permission.upsert({where:{key},create:{key,description:key},update:{}});
 const organizationId=process.env.DEMO_ORGANIZATION_ID;
 if(!organizationId)return;
 if(!await prisma.organization.findUnique({where:{id:organizationId}}))throw new Error('Demo organization not found');
 await prisma.crmSettings.upsert({where:{organizationId},create:{organizationId,requireTeamForOwner:true,ownershipHistoryPageSize:25},update:{}});
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
