import 'dotenv/config';
import prisma from '../shared/prisma';
async function main(){const db=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;if(!['staging','development'].includes(process.env.APP_ENV??'')||process.env.ALLOW_DEMO_SEED!=='true'||!db||db!==process.env.DEMO_SEED_DATABASE)throw Error('Unsafe seed environment');await prisma.billingSetting.upsert({where:{id:'default'},create:{id:'default',taxRate:'15.00'},update:{}});console.log('Demo tax setting ensured. Existing invoices unchanged.');}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
