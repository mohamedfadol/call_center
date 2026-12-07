import 'dotenv/config';
import prisma from '../shared/prisma';
async function main() {
 const url = process.env.DATABASE_URL?.trim();
 const db = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : process.env.DATABASE_NAME?.trim();
 if (!['staging','development'].includes(process.env.APP_ENV ?? '') || process.env.ALLOW_DEMO_SEED !== 'true' || !db || db !== process.env.DEMO_SEED_DATABASE) throw new Error('Unsafe seed environment');
 await prisma.$transaction(async tx => {
  const plan = await tx.subscriptionPlan.findUnique({where:{code:'professional'},include:{prices:true,features:{include:{feature:true}}}});
  if (!plan || plan.status !== 'ACTIVE') throw new Error('Publish Professional first');
  const price = plan.prices.find(p=>p.status==='ACTIVE' && p.billingInterval==='MONTHLY' && p.currency==='SAR');
  if (!price || price.amount.isNegative()) throw new Error('Active SAR monthly price required');
  const features=plan.features.filter(f=>f.feature.status==='ACTIVE');
  if (!features.some(f=>f.enabled)) throw new Error('No enabled features');
  for (const f of features) {
   if (f.feature.valueType==='BOOLEAN' && f.limitValue!==null || f.feature.valueType==='LIMIT' && f.enabled && (f.limitValue===null || f.limitValue<0)) throw new Error('Invalid feature: '+f.feature.code);
  }
  for (const [slug,status] of [['demo-subscription-active','ACTIVE'],['demo-subscription-trial','TRIALING'],['demo-subscription-pending','PENDING']] as const) {
   const seedKey='phase06a:'+slug;
   if (await tx.organizationSubscription.findFirst({where:{seedKey}})) continue;
   const org=await tx.organization.create({data:{slug,name:slug,status:status==='PENDING'?'PENDING':'ACTIVE'}});
   const start=new Date(); const end=new Date(start.getTime()+(status==='TRIALING'?14:30)*86400000);
   const sub=await tx.organizationSubscription.create({data:{organizationId:org.id,currentOrganizationId:org.id,planId:plan.id,priceId:price.id,seedKey,planCode:plan.code,planName:plan.name,billingInterval:price.billingInterval,amount:price.amount,currency:price.currency,status,periodStart:status==='PENDING'?null:start,periodEnd:status==='PENDING'?null:end,trialEndsAt:status==='TRIALING'?end:null,entitlements:{create:features.map(f=>({featureCode:f.feature.code,featureName:f.feature.name,valueType:f.feature.valueType,enabled:f.enabled,limitValue:f.limitValue}))},events:{create:{action:'subscription.demo_created',toStatus:status}}}});
   if(status==='ACTIVE') await tx.subscriptionInvoice.create({data:{subscriptionId:sub.id,number:'DEMO-06A-'+sub.id,status:'OPEN',currency:price.currency,subtotal:price.amount,taxAmount:'0.00',total:price.amount,periodStart:start,periodEnd:end,dueAt:end}});
  }
 },{timeout:30000});
 console.log('Phase 06A demo subscriptions ensured; no existing subscriptions changed.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
