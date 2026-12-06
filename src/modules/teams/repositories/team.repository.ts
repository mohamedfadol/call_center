import type { PrismaClient } from '../../../../generated/prisma/client';

export type Db = PrismaClient;

export class TeamRepository {
  constructor(private readonly db: Db) {}

  list(org: string) {
    return this.db.team.findMany({
      where: {
        organizationId: org,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  get(org: string, id: string) {
    return this.db.team.findFirst({
      where: {
        id,
        organizationId: org,
      },
    });
  }

  create(
    org: string,
    data: {
      name: string;
      description?: string | null;
      isActive?: boolean;
    },
  ) {
    return this.db.team.create({
      data: {
        organizationId: org,
        name: data.name,
        description: data.description ?? null,
        isActive: data.isActive ?? true,
      },
    });
  }

  update(
    org: string,
    id: string,
    data: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
  ) {
    return this.db.team.updateMany({
      where: {
        id,
        organizationId: org,
      },
      data,
    });
  }

  member(teamId: string, userId: string) {
    return this.db.teamMember.findUnique({
      where: {
        teamId_userId: {
          teamId,
          userId,
        },
      },
    });
  }

  listMembers(teamId: string) {
    return this.db.teamMember.findMany({
      where: {
        teamId,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  listMembersWithUsers(
    teamId: string,
    organizationId: string,
  ) {
    return this.db.teamMember.findMany({
      where: {
        teamId,
        team: {
          organizationId,
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  addMember(teamId: string, userId: string) {
    return this.db.teamMember.create({
      data: {
        teamId,
        userId,
        role: 'MEMBER',
      },
    });
  }

  removeMember(teamId: string, userId: string) {
    return this.db.teamMember.deleteMany({
      where: {
        teamId,
        userId,
      },
    });
  }
}