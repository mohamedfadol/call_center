
import { AppError } from '../../../../src/middleware/app-error';

import type {
  CreateTeamDto,
  UpdateTeamDto,
} from '../dto/team.dto';

import {TeamRepository,} from '../repositories/team.repository';
import type {Db,} from '../repositories/team.repository';

export class TeamService {
  private readonly repo: TeamRepository;

  constructor(private readonly db: Db) {
    this.repo = new TeamRepository(db);
  }

  list(org: string) {
    return this.repo.list(org);
  }

  async get(org: string, id: string) {
    const team = await this.repo.get(org, id);
    if (!team) {
      throw new AppError('Team not found', 404, 'TEAM_NOT_FOUND');
    }

    return team;
  }

  create(org: string, dto: CreateTeamDto) {
    return this.repo.create(org, dto);
  }

  async update(
    org: string,
    id: string,
    dto: UpdateTeamDto,
  ) {
    await this.get(org, id);
    await this.repo.update(org, id, dto);
    return this.get(org, id);
  }

  async addMember(
    org: string,
    id: string,
    userId: string,
  ) {
    const team = await this.get(org, id);
    if (!team.isActive) {
      throw new AppError('Activate team before adding members', 409, 'TEAM_INACTIVE');
    }

    const user = await this.db.user.findFirst({
      where: {
        id: userId,
        organizationId: org,
      },
    });

    if (!user) {
      throw new AppError('Agent not found in organization' ,404, 'AGENT_NOT_FOUND');
    }

    const existingMember = await this.repo.member(id,userId);
    if (existingMember) {
      throw new AppError('Agent already belongs to team', 409, 'AGENT_ALREADY_IN_TEAM');
    }
    await this.repo.addMember(id, userId);
    return this.get(org, id);
  }

  async listAgents(
    organizationId: string,
    teamId: string,
  ) {
    await this.get(organizationId, teamId);
    const members = await this.repo.listMembersWithUsers(
      teamId,
      organizationId,
    );

    if (!members.length) {
      return [];
    }

    const users = await this.db.user.findMany({
      where: {
        organizationId,
        id: {
          in: members.map(member => member.userId),
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });

    const usersById = new Map(
      users.map(user => [user.id, user]),
    );

    return members.flatMap(member => {
      const user = usersById.get(member.userId);

      if (!user) {
        return [];
      }

      return [{
        id: member.id,
        userId: member.userId,
        role: member.role,
        createdAt: member.createdAt,
        user,
      }];
    });
  }

  async removeMember(org: string,id: string,userId: string) 
  {
    await this.get(org, id);
    const assigned =
      await this.db.conversationAssignment.count({
        where: {
          organizationId: org,
          teamId: id,
          agentId: userId,
        },
      });

    if (assigned > 0) {
      throw new AppError('Transfer or unassign conversations before removing agent', 409, 'AGENT_HAS_ASSIGNED_CONVERSATIONS');
    }
    const existingMember = await this.repo.member(id,userId);
    if (!existingMember) {
      throw new AppError('Agent is not a member of this team',404,'TEAM_MEMBER_NOT_FOUND');
    }
    await this.repo.removeMember(id, userId);
    return this.get(org, id);
  }
}
