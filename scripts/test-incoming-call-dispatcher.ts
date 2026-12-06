import assert from 'node:assert/strict';
import { IncomingCallDispatcher } from '../src/modules/push-notifications/incoming-call-dispatcher';
async function main() {
 const events: string[] = [];
 const dispatcher = new IncomingCallDispatcher(async (target, type) => { events.push(`${target.userId}:${type}`); });
 const target = { id: 'call', organizationId: 'org', pbxServerId: 'pbx', caller: '1000', callee: '1002', extension: '1002', userId: 'agent', expiresAt: Date.now()+30000 };
 dispatcher.ring(target); dispatcher.ring(target);
 assert.equal(dispatcher.get('call','agent','other'), null);
 assert.ok(dispatcher.get('call','agent','org'));
 dispatcher.cancel('call'); dispatcher.cancel('call');
 assert.equal(dispatcher.get('call','agent','org'), null);
 await new Promise(resolve => setImmediate(resolve));
 assert.deepEqual(events, ['agent:incoming_call','agent:call_cancelled']);
 console.log('Incoming call dispatcher fixtures passed');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
