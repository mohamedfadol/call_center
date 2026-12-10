import { prisma } from '../shared/prisma';
async function main(){
 for(const key of ['contacts.assignment.rules.view', 'contacts.assignment.rules.create', 'contacts.assignment.rules.update', 'contacts.assignment.rules.delete', 'contacts.assignment.rules.activate', 'contacts.assignment.rules.simulate', 'contacts.assignment.rules.history']) await prisma.permission.upsert({where:{key},create:{key,description:key},update:{}});
 const organizationId=process.env.DEMO_ORGANIZATION_ID;
 if(!organizationId)return;
 const team=await prisma.team.findFirst({where:{organizationId,isActive:true},orderBy:{id:'asc'}});
 if(!team)throw new Error('Demo organization needs an active team');
 if(!await prisma.contactAssignmentRule.findFirst({where:{organizationId,name:'Demo team routing'}})) await prisma.contactAssignmentRule.create({data:{organizationId,name:'Demo team routing',priority:10,configuration:{logic:'AND',conditions:[],strategy:'TEAM_ONLY',teamId:team.id,agentIds:[],capacity:null,fallback:'KEEP_UNASSIGNED',startsAt:null,endsAt:null}}});
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
