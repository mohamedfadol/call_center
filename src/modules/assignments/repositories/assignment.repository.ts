 
import type { Db } from '../../../modules/teams/repositories/team.repository';
export class AssignmentRepository {
  constructor(private readonly db: Db) {}
  
  get(org: string, conversationId: string) { 
    return this.db.conversationAssignment.findFirst({ 
      where: { organizationId: org, conversationId }
     }); 
  }

  history(org: string, conversationId: string) { 
    return this.db.conversationAssignmentEvent.findMany({ 
      where: { organizationId: org, conversationId }, 
      orderBy: { createdAt: 'desc' },
       take: 100 });
  }
}
