import 'dotenv/config';
import { prisma } from '../shared/prisma';
import { encrypt } from '../src/modules/pbx/pbx-crypto';
import { allowedHost, inventory } from '../src/modules/pbx/pbx-server.service';
async function main(){
    const host=process.env.GRANDSTREAM_HOST || '',
    port = Number(process.env.GRANDSTREAM_PORT || 18089),
    username = process.env.GRANDSTREAM_API_USERNAME || '',
    password = process.env.GRANDSTREAM_API_PASSWORD || '';
    const code=process.env.GRANDSTREAM_PBX_SERVER_KEY||'pbx-01';
    if(!allowedHost(host)||port!==18089||!username||!password)throw new Error('Invalid existing PBX configuration');
    const org=await prisma.organization.findUniqueOrThrow({where:{slug:'fadl'}});
    if(process.env.GRANDSTREAM_ORGANIZATION_ID&&process.env.GRANDSTREAM_ORGANIZATION_ID!==org.id)throw new Error('Organization mismatch');
    const s=await prisma.pbxServer.upsert({
        where:{code},
        create:{code,name:'Grandstream Main',host,port,username,passwordEncrypted:encrypt(password)},update:{}
    });
    if(s.host!==host||s.port!==port)throw new Error('Existing endpoint mismatch');
    const live=await inventory(s.id);
    const t=live.find(t=>t.externalTrunkId==='2'&&t.name==='STC_SIP');
    if(!t)throw new Error('Existing trunk not verified');
    await prisma.$transaction(async tx=>{
        const old=await tx.pbxTrunk.findFirst({where:{pbxServerKey:code,OR:[{externalTrunkId:t.externalTrunkId},{name:t.name}]}});
        if(old){
            if(old.organizationId!==org.id||old.name!==t.name||old.externalTrunkId!==t.externalTrunkId||!old.enabled)throw new Error('Ownership conflict');
            await tx.pbxTrunk.update({where:{id:old.id},data:{pbxServerId:s.id}});
        }else await tx.pbxTrunk.create({data:{...t,pbxServerKey:code,pbxServerId:s.id,organizationId:org.id}});
    },{isolationLevel:'Serializable'});
    console.log('Existing PBX and trunk verified');
}main().catch(()=>{console.error('Seed failed; check configuration, network and ownership');process.exitCode=1;}).finally(()=>prisma.$disconnect());