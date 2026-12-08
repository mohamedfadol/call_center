import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../shared/prisma';
async function main(){
 const database=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;
 if(!['staging','development'].includes(process.env.APP_ENV??'')||process.env.ALLOW_DEMO_SEED!=='true'||!database||database!==process.env.DEMO_SEED_DATABASE)throw Error('Demo seeding forbidden');
 const secret=process.env.PLATFORM_DEMO_PASSWORD??'';if(secret.length<12||Buffer.byteLength(secret)>72)throw Error('Set PLATFORM_DEMO_PASSWORD (12–72 bytes)');
 const passwordHash=await bcrypt.hash(secret,12);
 for(const role of ['ADMIN','SUPPORT','BILLING'] as const){await prisma.platformUser.upsert({where:{email:`demo-platform-${role.toLowerCase()}@example.invalid`},update:{},create:{name:`Demo Platform ${role}`,email:`demo-platform-${role.toLowerCase()}@example.invalid`,role,passwordHash,status:'ACTIVE'}});}
 console.log('Demo platform users seeded; existing users and grants unchanged.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
