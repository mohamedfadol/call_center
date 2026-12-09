import type { Response, NextFunction } from 'express';
import type { AuthenticatedRequest } from '../../../middleware/auth.middleware';
import { prisma } from '../../../../shared/prisma';
import { redis } from '../../../../shared/redis';

// Fixed UTC+03:00 reporting days (Asia/Riyadh).
export async function profilePerformance(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const user = req.user;
  if (!user?.id || !user.organizationId) { res.sendStatus(401); return; }
  const now = new Date();
  const offset = 10800000, dayMs = 86400000;
  const midnight = Math.floor((now.getTime()+offset)/dayMs)*dayMs-offset;
  const parseDay = (value: unknown): number => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const ms = Date.parse(value+'T00:00:00Z');
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===value ? ms-offset : NaN;
  };
  let days = Number(req.query.days ?? 7), start = midnight-(days-1)*dayMs, end = midnight;
  if (req.query.from !== undefined || req.query.to !== undefined) {
    start = parseDay(req.query.from); end = parseDay(req.query.to);
    days = (end-start)/dayMs+1;
  } else if (![1,7,30,90].includes(days)) { days = NaN; }
  if (!Number.isInteger(days) || days<1 || days>90 || end>midnight || !Number.isFinite(start)) {
    res.status(422).json({success:false,message:'Choose a valid date range of up to 90 days, ending today or earlier.'}); return;
  }
  const from = new Date(start), until = new Date(end+dayMs);
  try {
    const count = Number(await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",1,`bevatel:profile:performance:${user.organizationId}:${user.id}`));
    if (count > 20) { res.setHeader('Retry-After','60'); res.status(429).json({success:false,message:'Too many requests.'}); return; }
  } catch { res.status(503).json({success:false,message:'Reporting temporarily unavailable.'}); return; }
  try {
    const org = user.organizationId, id = user.id;
    // Aggregate in SQL; no customer content or unbounded event lists leave the database.
    const events = await prisma.$queryRaw<Array<{day:string;kind:string;n:bigint}>>`
      SELECT DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 3 HOUR),'%Y-%m-%d') AS day, CAST(type AS CHAR) AS kind, COUNT(*) AS n
      FROM conversationevent WHERE organizationId=${org} AND actorUserId=${id} AND createdAt>=${from} AND createdAt<${until} AND createdAt<=${now}
      AND type IN ('CREATED','REOPENED','RESOLVED','CLOSED','MESSAGE_SENT') GROUP BY day,kind`;
    const assignments = await prisma.$queryRaw<Array<{day:string;received:bigint;transferred:bigint}>>`
      SELECT DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 3 HOUR),'%Y-%m-%d') AS day,
      SUM(CASE WHEN toAgentId=${id} AND NOT(fromAgentId <=> toAgentId) THEN 1 ELSE 0 END) AS received,
      SUM(CASE WHEN actorId=${id} AND (fromAgentId IS NOT NULL OR fromTeamId IS NOT NULL) AND (toAgentId IS NOT NULL OR toTeamId IS NOT NULL) AND (NOT(fromAgentId <=> toAgentId) OR NOT(fromTeamId <=> toTeamId)) THEN 1 ELSE 0 END) AS transferred
      FROM conversationassignmentevent WHERE organizationId=${org} AND createdAt>=${from} AND createdAt<${until} AND createdAt<=${now} AND (toAgentId=${id} OR actorId=${id}) GROUP BY day`;
    const calls = await prisma.$queryRaw<Array<{day:string;total:bigint;answered:bigint;noAnswer:bigint;talk:bigint;timed:bigint}>>`
      SELECT DATE_FORMAT(DATE_ADD(requestedAt, INTERVAL 3 HOUR),'%Y-%m-%d') AS day, COUNT(*) AS total,
      SUM(answeredAt IS NOT NULL) AS answered, SUM(status='NO_ANSWER' AND answeredAt IS NULL) AS noAnswer,
      COALESCE(SUM(CASE WHEN answeredAt IS NOT NULL THEN talkSeconds END),0) AS talk,
      SUM(answeredAt IS NOT NULL AND talkSeconds IS NOT NULL) AS timed
      FROM pbx_calls WHERE organizationId=${org} AND initiatedById=${id} AND direction='OUTBOUND' AND requestedAt>=${from} AND requestedAt<${until} AND requestedAt<=${now} GROUP BY day`;
    const series = Array.from({length:days},(_,i)=>({day:new Date(from.getTime()+offset+i*86400000).toISOString().slice(0,10),received:0,created:0,reopened:0,resolved:0,closed:0,messages:0,transferred:0,outbound:0,answered:0,noAnswer:0,talk:0,timed:0}));
    const map = new Map(series.map(x=>[x.day,x]));
    const kinds = {CREATED:'created',REOPENED:'reopened',RESOLVED:'resolved',CLOSED:'closed',MESSAGE_SENT:'messages'} as const;
    for(const e of events){const row=map.get(e.day), key=kinds[e.kind as keyof typeof kinds]; if(row&&key) row[key]=Number(e.n);}
    for(const e of assignments){const row=map.get(e.day);if(row){row.received=Number(e.received);row.transferred=Number(e.transferred);}}
    for(const e of calls){const row=map.get(e.day);if(row){row.outbound=Number(e.total);row.answered=Number(e.answered);row.noAnswer=Number(e.noAnswer);row.talk=Number(e.talk);row.timed=Number(e.timed);}}
    const totals = {received:0,created:0,reopened:0,resolved:0,closed:0,messages:0,transferred:0,outbound:0,answered:0,noAnswer:0,talk:0,timed:0};
    for(const row of series) for(const key of Object.keys(totals) as Array<keyof typeof totals>) totals[key]+=row[key];
    const current = await prisma.conversation.groupBy({by:['status'],where:{organizationId:org,assignedUserId:id},_count:{_all:true}});
    res.setHeader('Cache-Control','no-store');
    res.json({success:true,data:{days,from:new Date(start+offset).toISOString().slice(0,10),to:new Date(end+offset).toISOString().slice(0,10),timezone:'Asia/Riyadh',series,totals,current:current.map(x=>({status:x.status,count:x._count._all})),averageTalkSeconds:totals.timed?Math.round(totals.talk/totals.timed):null,incoming:null,missed:null,callTransfers:null}});
  } catch(error){next(error);}
}
