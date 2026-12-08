import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import prisma from '../shared/prisma';
export function guard(){assert.ok(['development','staging'].includes(process.env.APP_ENV||''),'Staging/development required');assert.equal(process.env.ALLOW_DEMO_SEED,'true');assert.equal(process.env.BILLING_TEST_WRITE,'true');const db=process.env.DATABASE_URL?decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)):process.env.DATABASE_NAME;assert.ok(db&&process.env.DEMO_SEED_DATABASE===db,'Database safety check failed');}
export async function seedFixtures(){guard();const run=randomUUID();return prisma.$transaction(async tx=>{
 const setting=await tx.billingSetting.findUnique({where:{id:'default'}});assert.ok(setting,'Configure billing tax first');
 const make=async(label:string,interval:'MONTHLY'|'ANNUAL')=>{
  const source=await tx.organizationSubscription.findFirst({where:{billingInterval:interval,organization:{slug:interval==='MONTHLY'?'demo-subscription-pending':'demo-caterme'}},include:{entitlements:true}});assert.ok(source,`Professional ${interval} fixture source missing`);assert.ok(source.amount.gt(2));
  const org=await tx.organization.create({data:{name:`Billing QA ${label} ${run}`,slug:`billing-qa-${label}-${run}`,status:'ACTIVE'}});
  return tx.organizationSubscription.create({data:{organizationId:org.id,currentOrganizationId:org.id,planId:source.planId,priceId:source.priceId,planCode:source.planCode,planName:source.planName,billingInterval:interval,amount:source.amount,currency:source.currency,status:'PENDING',entitlements:{create:source.entitlements.map(e=>({featureCode:e.featureCode,featureName:e.featureName,valueType:e.valueType,enabled:e.enabled,limitValue:e.limitValue}))}}});
 };return {monthly:await make('monthly','MONTHLY'),annual:await make('annual','ANNUAL'),suspended:await make('suspended','MONTHLY'),canceled:await make('canceled','MONTHLY')};
 });}
