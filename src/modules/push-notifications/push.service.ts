import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import prisma from '../../../shared/prisma';
export async function pushNotification(n: {
  id:string;
  userId:string;
  organizationId:string;
  conversationId?:string|null
}) {
  if(process.env.FIREBASE_PUSH_ENABLED !== 'true') return;
  try {
    const app = getApps()[0] ?? initializeApp({credential:applicationDefault()});
    const devices = await prisma.deviceToken.findMany({
      where:{
        userId:n.userId,
        organizationId:n.organizationId,
        expiresAt:{gt:new Date()},
        user:{status:'ACTIVE',organizationId:n.organizationId}
      },
      take:100
    });
    if(!devices.length) return;
    const result = await getMessaging(app).sendEachForMulticast({
      tokens: devices.map(d => d.token),
      notification:{
        title:'Bevatel',
        body: 'You have a new notification'
      },
      data:{
        type: 'notification',
        notificationId: n.id,
        conversationId: n.conversationId??'',
        userId: n.userId,
        organizationId: n.organizationId
      },
      android:{
        priority: 'high',
        ttl: 3600000,
        notification:{
          channelId: 'bevatel_messages',
          tag: n.id
        }
      }
    });
    for(const [i,response] of result.responses.entries()){
      if(response.error?.code === 'messaging/registration-token-not-registered') 
        await prisma.deviceToken.deleteMany({
      where:{
        id: devices[i].id,
        updatedAt: devices[i].updatedAt
      }
    });
    }
  }catch(e){
    console.error('[Push] delivery failed', e instanceof Error?e.name: 'Unknown');
  }
}
