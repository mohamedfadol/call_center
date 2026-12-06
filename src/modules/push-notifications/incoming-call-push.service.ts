import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import prisma from '../../../shared/prisma';

export type IncomingCallTarget = { id: string; organizationId: string; pbxServerId: string; caller: string; callee: string; userId: string; extension: string; expiresAt: number };
export async function sendIncomingCallPush(target: IncomingCallTarget, type: 'incoming_call' | 'call_cancelled'): Promise<void> {
  if (process.env.FIREBASE_PUSH_ENABLED !== 'true' || process.env.FIREBASE_CALL_PUSH_ENABLED !== 'true') return;
  const ttl = Math.min(30000, target.expiresAt - Date.now());
  if (type === 'incoming_call' && ttl <= 0) return;
  const devices = await prisma.deviceToken.findMany({ where: { userId: target.userId, organizationId: target.organizationId, expiresAt: { gt: new Date() }, user: { status: 'ACTIVE', organizationId: target.organizationId } }, take: 100 });
  if (!devices.length) return;
  const app = getApps()[0] ?? initializeApp({ credential: applicationDefault() });
  const result = await getMessaging(app).sendEachForMulticast({ tokens: devices.map(d => d.token), data: { type, callId: target.id, organizationId: target.organizationId, pbxServerId: target.pbxServerId, userId: target.userId, extension: target.extension, caller: target.caller, callee: target.callee, expiresAt: String(target.expiresAt) }, android: { priority: 'high', ttl: type === 'incoming_call' ? ttl : 30000 } });
  for (const [i, response] of result.responses.entries()) if (response.error?.code === 'messaging/registration-token-not-registered') await prisma.deviceToken.deleteMany({ where: { id: devices[i].id, updatedAt: devices[i].updatedAt } });
  console.info('[Call Push]', { type, callId: target.id, success: result.successCount, failed: result.failureCount });
}
