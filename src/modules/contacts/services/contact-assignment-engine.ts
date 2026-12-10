import { prisma } from '../../../../shared/prisma';
import { configurationSchema,matchesRule } from './contact-assignment-policy';
import { selectAgent } from './contact-assignment-selection';
export async function executeAssignment(id:string,organizationId:string){
 return prisma.$transaction(async tx=>{
 await tx.$queryRaw`SELECT id FROM organization WHERE id=${organizationId} FOR UPDATE`;
 const job=await tx.contactAssignmentExecution.findFirst({where:{id,organizationId}});
 if(!job||job.status!=='PENDING'||job.nextAttemptAt>new Date())return;
 const settings=await tx.contactAssignmentEngineSettings.findUnique({where:{organizationId}});
 if(job.automatic&&(!settings?.enabled||!await tx.user.findFirst({where:{id:job.actorId,organizationId,status:'ACTIVE'}})))return tx.contactAssignmentExecution.update({where:{id},data:{status:'SKIPPED',result:{reason:'AUTOMATION_DISABLED_OR_ACTOR_INACTIVE'}}});
 const finish=(status:string,result:Record<string,string|null>)=>tx.contactAssignmentExecution.update({where:{id},data:{status,result}});
 await tx.$queryRaw`SELECT id FROM contact WHERE id=${job.contactId} AND organizationId=${organizationId} FOR UPDATE`;
 const contact=await tx.contact.findFirst({where:{id:job.contactId,organizationId}});
 if(!contact)return finish('SKIPPED',{reason:'CONTACT_MISSING'});
 const old=await tx.contactOwnership.findFirst({where:{contactId:contact.id,organizationId}});
 if(old)return finish('SKIPPED',{reason:'EXISTING_OWNERSHIP'});
 const [labels,identities,fields,rules]=await Promise.all([tx.contactLabel.findMany({where:{contactId:contact.id,organizationId}}),tx.contactIdentity.findMany({where:{contactId:contact.id,organizationId}}),tx.contactCustomFieldValue.findMany({where:{contactId:contact.id,field:{organizationId,active:true}}}),tx.contactAssignmentRule.findMany({where:{organizationId,active:true,archived:false},orderBy:[{priority:'asc'},{id:'asc'}]})]);
 const values:Record<string,unknown>={...contact,label:labels.map(x=>x.labelId),channel:identities.map(x=>x.channel)};for(const f of fields)values[`custom:${f.fieldId}`]=f.value;
 for(const rule of rules){
 const parsed=configurationSchema.safeParse(rule.configuration);if(!parsed.success)throw new Error('Invalid active rule '+rule.id);const c=parsed.data;if(!matchesRule(c,values))continue;
 if(c.strategy==='MANUAL')return finish('SKIPPED',{reason:'MANUAL_RULE',ruleId:rule.id});
 let teamId=c.teamId,ownerId:string|null=null;
 const validTeam=teamId?await tx.team.findFirst({where:{id:teamId,organizationId,isActive:true}}):null;
 const state=await tx.contactAssignmentState.findFirst({where:{ruleId:rule.id,organizationId}});
 if(validTeam&&c.strategy!=='TEAM_ONLY'){
 const users=await tx.user.findMany({where:{organizationId,status:'ACTIVE',teamMembers:{some:{teamId:validTeam.id}}},select:{id:true}});
 const loads=await tx.contactOwnership.groupBy({by:['ownerId'],where:{organizationId,ownerId:{in:users.map(u=>u.id)}},_count:{_all:true}});
 ownerId=selectAgent(c,users.map(u=>({id:u.id,load:loads.find(l=>l.ownerId===u.id)?._count._all??0})),state?.cursor??0);
 }
 if(!validTeam||(!ownerId&&c.strategy!=='TEAM_ONLY')){if(c.fallback==='TRY_NEXT')continue;if(c.fallback==='KEEP_UNASSIGNED')return finish('SKIPPED',{reason:'NO_ELIGIBLE_AGENT',ruleId:rule.id});teamId=c.fallbackTeamId??null;if(!teamId||!await tx.team.findFirst({where:{id:teamId,organizationId,isActive:true}}))return finish('SKIPPED',{reason:'INVALID_FALLBACK',ruleId:rule.id});}
 await tx.contactOwnership.create({data:{contactId:contact.id,organizationId,ownerId,teamId}});
 if(ownerId&&(c.strategy==='ROUND_ROBIN'||c.strategy==='WEIGHTED')){const cursor=((state?.cursor??0)+1)%2147483647;await tx.contactAssignmentState.upsert({where:{ruleId:rule.id},create:{ruleId:rule.id,organizationId,cursor},update:{cursor}});}
 await tx.contactCrmActivity.create({data:{contactId:contact.id,actorId:job.actorId,kind:'OWNERSHIP_CHANGED',detail:JSON.stringify({from:{ownerId:null,teamId:null},to:{ownerId,teamId},ruleId:rule.id,executionId:id})}});
 if(ownerId)await tx.notification.create({data:{organizationId,userId:ownerId,type:'SYSTEM',title:'Contact assigned',body:contact.displayName}});
 return finish('ASSIGNED',{ruleId:rule.id,ownerId,teamId});
 }
 return finish('SKIPPED',{reason:'NO_MATCH'});
 });
}
