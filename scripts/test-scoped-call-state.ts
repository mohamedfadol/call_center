import assert from 'node:assert/strict';
import { ScopedCallState } from '../src/modules/grandstream/grandstream-scoped-call-state';
import { GrandstreamEventCorrelation } from '../src/modules/grandstream/grandstream-event-correlation';
const a = new GrandstreamEventCorrelation(), b = new GrandstreamEventCorrelation();
const state = new ScopedCallState('1');
const root = { chantype: 'unbridge' as const, uniqueid: '1', linkedid: '1', channel: 'PJSIP/1000-00000001', connectednum: '1002', state: 'Ring' };
state.observe(root, a.observe(root)!);
assert.equal(state.direction, 'UNKNOWN');
const leg = { chantype: 'unbridge' as const, uniqueid: '2', linkedid: '1', channel: 'PJSIP/1002-00000002', state: 'Ringing' };
state.observe(leg, a.observe(leg)!);
assert.equal(state.direction, 'INTERNAL');
assert.equal(state.caller, '1000'); assert.equal(state.callee, '1002');
assert.equal(b.observe({ uniqueid: '2' }), null);
assert.equal(a.observe({ uniqueid: '2', linkedid: '', channel: leg.channel })?.rootLinkedId, '1');
console.log('Scoped call state fixtures passed');

const bridge = { chantype: 'bridge', action: 'add', channel1: root.channel, channel2: leg.channel } as const;
state.observe(bridge, a.observe(bridge)!);
assert.equal(state.answered, true);
const delRoot = { channel: root.channel, chantype: 'unbridge', action: 'delete' } as const;
state.observe(delRoot, a.observe(delRoot)!);
assert.equal(state.canFinalize, false);
const delLeg = { channel: leg.channel, chantype: 'unbridge', action: 'delete' } as const;
state.observe(delLeg, a.observe(delLeg)!);
assert.equal(state.canFinalize, true);
state.observe(leg, a.observe(leg)!);
assert.equal(state.canFinalize, false);
console.log('Scoped lifecycle fixtures passed');

const inbound = new ScopedCallState('in');
const ic = new GrandstreamEventCorrelation();
const observeIn = (event: import('../src/modules/grandstream/grandstream.events.types').GrandstreamCallEvent) => inbound.observe(event, ic.observe(event)!);
const trunk = {uniqueid:'in', linkedid:'in', channel:'DAHDI/o1-1', inbound_trunk_name:'STC', callernum:'00000000', connectednum:'2000', dial_service:'Ringgroup', state:'Up'};
const agent = {uniqueid:'agent', linkedid:'in', channel:'PJSIP/2003-00000003', state:'Ringing'};
observeIn(trunk); observeIn(agent);
assert.equal(inbound.direction,'INBOUND'); assert.equal(inbound.callee,'2000'); assert.equal(inbound.answered,false);
observeIn({chantype:'bridge',action:'add',channel1:trunk.channel,channel2:agent.channel});
assert.equal(inbound.answered,false);
observeIn({...agent,state:'Up'}); assert.equal(inbound.answered,true);
observeIn({...trunk,action:'delete'}); assert.equal(inbound.canFinalize,false);
observeIn({...agent,action:'delete'}); assert.equal(inbound.canFinalize,true);
const out = new ScopedCallState('out'); const oc = new GrandstreamEventCorrelation();
const outgoing = {uniqueid:'out',linkedid:'out',channel:'PJSIP/1002-00000004',connectednum:'0551234567',outbound_trunk_name:'STC',state:'Up'};
out.observe(outgoing,oc.observe(outgoing)!); assert.equal(out.direction,'OUTBOUND'); assert.equal(out.answered,false); assert.equal(out.canFinalize,false);
console.log('Scoped external call fixtures passed');

// An unexpected bridge during an internal call must not finalize the original call.
const tc = new GrandstreamEventCorrelation(); const transferred = new ScopedCallState('1');
const observeTransfer = (event: import('../src/modules/grandstream/grandstream.events.types').GrandstreamCallEvent) => {
  const evidence = tc.observe(event); if (evidence) transferred.observe(event, evidence);
};
observeTransfer(root); observeTransfer(leg); observeTransfer(bridge);
const third = {uniqueid:'3',linkedid:'1',channel:'PJSIP/1003-00000003',state:'Up'};
observeTransfer(third);
observeTransfer({chantype:'bridge',action:'add',channel1:root.channel,channel2:third.channel});
observeTransfer(delRoot); observeTransfer(delLeg); observeTransfer({...third,action:'delete'});
assert.equal(transferred.canFinalize,false);
assert.equal(transferred.callee,'1002');
console.log('Scoped transfer safety fixtures passed');
