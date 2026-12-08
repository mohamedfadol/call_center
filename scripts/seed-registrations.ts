import 'dotenv/config';
import prisma from '../shared/prisma';
async function main(){
 const db=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;
 if(!['staging','development'].includes(process.env.APP_ENV??'')||process.env.ALLOW_DEMO_SEED!=='true'||!db||db!==process.env.DEMO_SEED_DATABASE)throw Error('Unsafe seed target');
 const price=await prisma.subscriptionPlanPrice.findFirst({where:{status:'ACTIVE',plan:{status:'ACTIVE'}}});if(!price)throw Error('Publish a package first');
 for(const [i,status] of (['PENDING_EMAIL_VERIFICATION','PENDING_APPROVAL','REJECTED'] as const).entries())await prisma.organizationRegistration.upsert({where:{id:'08000000-0000-4000-8000-00000000000'+i},update:{},create:{id:'08000000-0000-4000-8000-00000000000'+i,organizationName:'Demo Registration '+i,slug:'demo-registration-'+i,adminName:'Demo Admin',email:'demo'+i+'@example.invalid',priceId:price.id,status,emailVerifiedAt:status==='PENDING_APPROVAL'?new Date():null}});
 console.log('Demo registrations seeded');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
