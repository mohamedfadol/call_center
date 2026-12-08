import 'dotenv/config';
import prisma from '../shared/prisma';
async function main(){
 const database=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;
 if(!['staging','development'].includes(process.env.APP_ENV??'')||process.env.ALLOW_DEMO_SEED!=='true'||!database||database!==process.env.DEMO_SEED_DATABASE)throw Error('Demo seeding forbidden');
 await prisma.$transaction(async tx=>{
 const role=await tx.platformRole.upsert({where:{code:'DEMO_FINANCE_MANAGER'},update:{},create:{code:'DEMO_FINANCE_MANAGER',name:'Demo Finance Manager',active:false}});
 if(role.isSystem||role.active)throw Error('Unexpected existing demo role');
 const permissions=await tx.platformPermission.findMany({where:{code:{in:['platform.billing.view','platform.subscriptions.view']}},select:{id:true}});
 await tx.platformDynamicRolePermission.createMany({data:permissions.map(p=>({roleId:role.id,permissionId:p.id})),skipDuplicates:true});
 });
 console.log('Inactive demo role seeded; no user grants changed.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
