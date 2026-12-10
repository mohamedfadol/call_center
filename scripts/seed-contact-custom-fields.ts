import { prisma } from '../shared/prisma';
async function main(){
 const keys=['contacts.customfields.view','contacts.customfields.manage','contacts.customfields.write'];
 const permissions=await Promise.all(keys.map(key=>prisma.permission.upsert({where:{key},create:{key,description:key},update:{}})));
 const organizationId=process.env.DEMO_ORGANIZATION_ID;if(!organizationId)return;
 if(!await prisma.organization.findUnique({where:{id:organizationId}}))throw new Error('Unknown demo organization');
 const role=await prisma.role.upsert({where:{organizationId_name:{organizationId,name:'Demo CRM Field Manager'}},create:{organizationId,name:'Demo CRM Field Manager'},update:{}});
 for(const permission of permissions)await prisma.rolePermission.upsert({where:{roleId_permissionId:{roleId:role.id,permissionId:permission.id}},create:{roleId:role.id,permissionId:permission.id},update:{}});
 const field=await prisma.contactCustomField.upsert({where:{organizationId_fieldKey:{organizationId,fieldKey:'demo_customer_tier'}},create:{organizationId,fieldKey:'demo_customer_tier',label:'Customer tier (demo)',kind:'SELECT',options:['Standard','VIP']},update:{}});
 const contact=await prisma.contact.findFirst({where:{organizationId,email:'phase5g@example.invalid'}})??await prisma.contact.create({data:{organizationId,displayName:'Demo Corporate Customer',email:'phase5g@example.invalid'}});
 await prisma.contactCustomFieldValue.upsert({where:{contactId_fieldId:{contactId:contact.id,fieldId:field.id}},create:{contactId:contact.id,fieldId:field.id,value:'VIP'},update:{}});
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
