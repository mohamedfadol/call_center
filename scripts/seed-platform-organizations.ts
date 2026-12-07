import 'dotenv/config';
import prisma from '../shared/prisma';
import type { OrganizationStatus } from '../generated/prisma/client';
async function main(){
 const db=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;
 if(!['staging','development'].includes(process.env.APP_ENV??'')||process.env.ALLOW_DEMO_SEED!=='true'||!db||db!==process.env.DEMO_SEED_DATABASE)throw new Error('Unsafe seed environment');
 for(const status of ['ACTIVE','PENDING','SUSPENDED','REJECTED'] as OrganizationStatus[]){const slug='demo-phase04-'+status.toLowerCase();await prisma.organization.upsert({where:{slug},update:{},create:{slug,name:'Demo Phase 04 '+status,status}});}
 console.log('Four fictional organizations ensured; existing records unchanged.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
