import type { Db } from "../../../modules/teams/repositories/team.repository";
export class AssignmentRepository {
  constructor(private readonly db: Db) {}

  get(org: string, conversationId: string) {
    return this.db.conversationAssignment.findFirst({
      where: { organizationId: org, conversationId },
    });
  }

  async history(org: string, conversationId: string) {
    const events = await this.db.conversationAssignmentEvent.findMany({
      where: { organizationId: org, conversationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    const userIds = [
      ...new Set(
        events
          .flatMap((e) => [e.actorId, e.fromAgentId, e.toAgentId])
          .filter((id): id is string => !!id),
      ),
    ];
    const teamIds = [
      ...new Set(
        events
          .flatMap((e) => [e.fromTeamId, e.toTeamId])
          .filter((id): id is string => !!id),
      ),
    ];
    const [users, teams] = await Promise.all([
      this.db.user.findMany({
        where: { organizationId: org, id: { in: userIds } },
        select: { id: true, name: true },
      }),
      this.db.team.findMany({
        where: { organizationId: org, id: { in: teamIds } },
        select: { id: true, name: true },
      }),
    ]);
    const user = (id: string | null) =>
      id ? (users.find((u) => u.id === id)?.name ?? "Unavailable user") : null;
    const team = (id: string | null) =>
      id ? (teams.find((t) => t.id === id)?.name ?? "Unavailable team") : null;
    return events.map((e) => ({
      ...e,
      actorName: user(e.actorId),
      fromAgentName: user(e.fromAgentId),
      toAgentName: user(e.toAgentId),
      fromTeamName: team(e.fromTeamId),
      toTeamName: team(e.toTeamId),
    }));
  }
}
