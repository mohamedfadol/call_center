import { AppError } from "../../../../src/middleware/app-error";
import type { Actor } from "../../../../src/middleware/tenant";
import type { AssignDto } from "../dto/assignment.dto";
import { AssignmentRepository } from "../repositories/assignment.repository";
import type { Db } from "../../teams/repositories/team.repository";
export class AssignmentService {
  private readonly repo: AssignmentRepository;

  constructor(
    private readonly db: Db,
    private readonly publish?: (
      org: string,
      conversationId: string,
      data: unknown,
    ) => void,
  ) {
    this.repo = new AssignmentRepository(db);
  }

  async get(actor: Actor, id: string) {
    await this.ensureConversation(actor.organizationId, id);
    return this.repo.get(actor.organizationId, id);
  }

  async history(actor: Actor, id: string) {
    await this.ensureConversation(actor.organizationId, id);
    return this.repo.history(actor.organizationId, id);
  }

  private async ensureConversation(org: string, id: string) {
    const conversation = await this.db.conversation.findFirst({
      where: {
        id,
        organizationId: org,
      },
      select: {
        id: true,
      },
    });

    if (!conversation) {
      throw new AppError(
        "Conversation not found",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }

    return conversation;
  }

  private async validateAssignment(org: string, dto: AssignDto): Promise<void> {
    if (dto.agentId && !dto.teamId) {
      throw new AppError(
        "Team is required when assigning an agent",
        422,
        "TEAM_REQUIRED",
      );
    }

    if (!dto.teamId) {
      return;
    }

    const team = await this.db.team.findFirst({
      where: {
        id: dto.teamId,
        organizationId: org,
        isActive: true,
      },
      select: {
        id: true,
      },
    });

    if (!team) {
      throw new AppError(
        "Team is inactive or not found",
        422,
        "TEAM_INACTIVE_OR_NOT_FOUND",
      );
    }

    if (!dto.agentId) {
      return;
    }

    const agent = await this.db.user.findFirst({
      where: {
        id: dto.agentId,
        organizationId: org,
        role: "AGENT",
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (!agent) {
      throw new AppError(
        "Active agent not found in organization",
        404,
        "AGENT_NOT_FOUND",
      );
    }

    const member = await this.db.teamMember.findUnique({
      where: {
        teamId_userId: {
          teamId: dto.teamId,
          userId: dto.agentId,
        },
      },
      select: {
        id: true,
      },
    });

    if (!member) {
      throw new AppError(
        "Agent is not a member of this team",
        422,
        "AGENT_NOT_IN_TEAM",
      );
    }
  }

  async assign(actor: Actor, id: string, dto: AssignDto) {
    const org = actor.organizationId;
    await this.ensureConversation(org, id);
    await this.validateAssignment(org, dto);
    const teamId = dto.teamId ?? null;
    const agentId = dto.agentId ?? null;
    const result = await this.db.$transaction(async (tx) => {
      // Lock the parent row to serialize assignment operations on this path.
      await tx.$queryRaw`SELECT id FROM conversation WHERE id = ${id} AND organizationId = ${org} FOR UPDATE`;
      const conversation = await tx.conversation.findFirstOrThrow({
        where: { id, organizationId: org },
      });
      const current = await tx.conversationAssignment.findFirst({
        where: {
          organizationId: org,
          conversationId: id,
        },
      });

      let updated;
      if (current) {
        updated = await tx.conversationAssignment.update({
          where: {
            id: current.id,
          },
          data: {
            teamId,
            agentId,
          },
        });
      } else {
        updated = await tx.conversationAssignment.create({
          data: {
            organizationId: org,
            conversationId: id,
            teamId,
            agentId,
          },
        });
      }

      await tx.conversation.updateMany({
        where: { id, organizationId: org },
        data: { assignedUserId: agentId },
      });
      if (
        !current ||
        current.teamId !== teamId ||
        current.agentId !== agentId ||
        conversation.assignedUserId !== agentId
      ) {
        await tx.conversationAssignmentEvent.create({
          data: {
            organizationId: org,
            conversationId: id,
            actorId: actor.userId,
            fromTeamId: current?.teamId ?? null,
            fromAgentId: current
              ? current.agentId
              : conversation.assignedUserId,
            toTeamId: teamId,
            toAgentId: agentId,
          },
        });
      }

      return updated;
    });

    try {
      this.publish?.(org, id, result);
    } catch (error) {
      console.error("[Assignment] Publish failed:", error);
    }

    return result;
  }
}
