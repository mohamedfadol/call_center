import { z } from 'zod';
const uuid=z.string().uuid();
export const conditionFields=['displayName','company','email','phone','status','label','channel','custom'] as const;
export const strategies=['ROUND_ROBIN','LEAST_WORKLOAD','SPECIFIC_AGENT','TEAM_ONLY','MANUAL','WEIGHTED'] as const;
export const operators=['EQ','NE','CONTAINS'] as const;
export const configurationSchema=z.object({logic:z.enum(['AND','OR']),conditions:z.array(z.object({field:z.enum(conditionFields),operator:z.enum(operators),value:z.string().trim().min(1).max(500),fieldId:uuid.optional()}).strict()).max(50),strategy:z.enum(strategies),teamId:uuid.nullable(),agentIds:z.array(uuid).max(500),weights:z.record(z.string(),z.number().int().min(1).max(10000)).optional(),capacity:z.number().int().positive().max(1000000).nullable(),fallback:z.enum(['KEEP_UNASSIGNED','TRY_NEXT','FALLBACK_TEAM']),fallbackTeamId:uuid.nullable().optional(),startsAt:z.string().datetime().nullable(),endsAt:z.string().datetime().nullable()}).strict().superRefine((v,ctx)=>{
 const issue=(message:string)=>ctx.addIssue({code:'custom',message});
 if(v.strategy!=='MANUAL'&&!v.teamId)issue('Team required');
 if(v.strategy==='SPECIFIC_AGENT'&&v.agentIds.length!==1)issue('Select exactly one agent');
 if(new Set(v.agentIds).size!==v.agentIds.length)issue('Duplicate agents');
 if(v.strategy==='WEIGHTED'&&(!v.agentIds.length||v.agentIds.some(id=>!v.weights?.[id])||Object.keys(v.weights??{}).some(id=>!v.agentIds.includes(id))))issue('Weight required for each selected agent');
 if(v.fallback==='FALLBACK_TEAM'&&!v.fallbackTeamId)issue('Fallback team required');
 if(v.startsAt&&v.endsAt&&Date.parse(v.startsAt)>=Date.parse(v.endsAt))issue('Invalid schedule');
 for(const c of v.conditions)if((c.field==='custom')!==!!c.fieldId)issue('Custom field ID required only for custom conditions');
});
export type Configuration=z.infer<typeof configurationSchema>;
export function matchesRule(c:Configuration,values:Record<string,unknown>,now=new Date()):boolean{
 if(c.startsAt&&now.getTime()<Date.parse(c.startsAt)||c.endsAt&&now.getTime()>=Date.parse(c.endsAt))return false;
 const matches=c.conditions.map(x=>{const raw=values[x.field==='custom'?`custom:${x.fieldId}`:x.field];if(raw===undefined||raw===null)return false;const list=Array.isArray(raw)?raw:[raw];const norm=(v:unknown)=>String(v).trim().toLowerCase();const target=norm(x.value);return x.operator==='NE'?list.every(v=>norm(v)!==target):list.some(v=>x.operator==='EQ'?norm(v)===target:norm(v).includes(target));});
 return !matches.length||(c.logic==='AND'?matches.every(Boolean):matches.some(Boolean));
}
