import type { Configuration } from './contact-assignment-policy';
export type Candidate = { id:string; load:number };
export function selectAgent(c:Configuration, candidates:Candidate[], cursor:number):string|null {
 const eligible=candidates.filter(a=>(!c.agentIds.length||c.agentIds.includes(a.id))&&(c.capacity===null||a.load<c.capacity)).sort((a,b)=>a.id.localeCompare(b.id));
 if(!eligible.length||c.strategy==='MANUAL'||c.strategy==='TEAM_ONLY')return null;
 if(c.strategy==='SPECIFIC_AGENT')return eligible.find(a=>a.id===c.agentIds[0])?.id??null;
 if(c.strategy==='LEAST_WORKLOAD')return [...eligible].sort((a,b)=>a.load-b.load||a.id.localeCompare(b.id))[0].id;
 if(c.strategy==='WEIGHTED') { const total=eligible.reduce((n,a)=>n+(c.weights?.[a.id]??0),0); if(!total)return null; let slot=cursor%total; for(const a of eligible){slot-=c.weights?.[a.id]??0;if(slot<0)return a.id;} return null; }
 return eligible[cursor%eligible.length].id;
}
