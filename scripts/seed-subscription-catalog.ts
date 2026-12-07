import 'dotenv/config';
import prisma from '../shared/prisma';
const features = [
 ['users','Users','LIMIT',[5,20,100]],
 ['channels','Channels','LIMIT',[2,10,30]],
 ['sip_extensions','SIP Extensions','LIMIT',[5,20,100]],
 ['pbx_servers','PBX Servers','LIMIT',[1,3,10]],
 ['teams','Teams','LIMIT',[2,10,50]],
 ['recording_storage_gb','Recording Storage (GB)','LIMIT',[5,50,200]],
 ['whatsapp','WhatsApp','BOOLEAN',[true,true,true]],
 ['whatsapp_templates','WhatsApp Templates','BOOLEAN',[true,true,true]],
 ['voice_calls','Voice Calls','BOOLEAN',[true,true,true]],
 ['mobile_app','Mobile App','BOOLEAN',[true,true,true]],
 ['campaigns','Campaigns','BOOLEAN',[false,true,true]],
 ['advanced_reports','Advanced Reports','BOOLEAN',[false,true,true]],
 ['ai_voice_agent','AI Voice Agent','BOOLEAN',[false,false,true]],
] as const;
const plans = [
 ['starter','Starter','149.00','1430.40'],
 ['professional','Professional','399.00','3830.40'],
 ['enterprise','Enterprise','899.00','8630.40'],
] as const;
async function main() {
 const url = process.env.DATABASE_URL?.trim();
 const db = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : process.env.DATABASE_NAME?.trim();
 if (!['staging','development'].includes(process.env.APP_ENV ?? '') || process.env.ALLOW_DEMO_SEED !== 'true' || !db || db !== process.env.DEMO_SEED_DATABASE) throw new Error('Unsafe seed environment');
 await prisma.$transaction(async tx => {
  const ids = new Map<string,string>();
  for (const [code,name,valueType] of features) {
   const f = await tx.subscriptionFeature.upsert({where:{code},update:{},create:{code,name,valueType,status:'ACTIVE'}});
   if(f.valueType !== valueType) throw new Error(`Feature type conflict: ${code}`);
   ids.set(code,f.id);
  }
  for (const [i,[code,name,monthly,annual]] of plans.entries()) {
   const p = await tx.subscriptionPlan.upsert({where:{code},update:{},create:{code,name,sortOrder:i+1,status:'DRAFT'}});
   for(const [featureCode,,,values] of features) {
    const featureId=ids.get(featureCode)!;
    const value=values[i];
    await tx.subscriptionPlanFeature.upsert({where:{planId_featureId:{planId:p.id,featureId}},update:{},create:{planId:p.id,featureId,enabled:typeof value==='number'||value===true,limitValue:typeof value==='number'?value:null}});
   }
   for(const [billingInterval,amount] of [['MONTHLY',monthly],['ANNUAL',annual]] as const) {
    const existing=await tx.subscriptionPlanPrice.findFirst({where:{planId:p.id,billingInterval,currency:'SAR'}});
    if(!existing && p.status==='DRAFT') await tx.subscriptionPlanPrice.create({data:{planId:p.id,billingInterval,currency:'SAR',amount,status:'DRAFT',version:1}});
   }
  }
 },{timeout:30000});
 console.log('Demo catalog ensured: 3 plans, 13 features, 39 mappings, 6 prices. Existing rows unchanged.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
