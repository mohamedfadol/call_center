import 'dotenv/config';
import prisma from '../shared/prisma';
async function main() {
    const db = process.env.DATABASE_URL ? decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)) : process.env.DATABASE_NAME;
    if (!['staging', 'development'].includes(process.env.APP_ENV ?? '') || process.env.ALLOW_DEMO_SEED !== 'true' || !db || db !== process.env.DEMO_SEED_DATABASE) throw Error('Unsafe seed environment');
    const s = await prisma.organizationSubscription.findUniqueOrThrow({ 
        where: { seedKey: 'phase06a:demo-subscription-pending' }, 
        include: { organization: true } 
    });

    if (s.status !== 'PENDING' || s.organization.status !== 'ACTIVE') throw Error('Use an active demo organization with pending subscription');
    console.log('Demo fixture ready for INITIAL invoice via Billing UI:', s.id, s.amount.toString(), s.currency);
}
main().catch(e => { 
    console.error(e); 
    process.exitCode = 1; 
}).finally(() => prisma.$disconnect());
