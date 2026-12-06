export interface TeamMemberResponseDto {
  userId: string;
  joinedAt?: Date | string;
}

export interface TeamResponseDto {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  members?: TeamMemberResponseDto[];
}

export function toTeamResponseDto(
  team: TeamResponseDto,
): TeamResponseDto {
  return {
    id: team.id,
    organizationId: team.organizationId,
    name: team.name,
    description: team.description,
    isActive: team.isActive,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
    ...(team.members !== undefined
      ? {
          members: team.members.map((member) => ({
            userId: member.userId,
            joinedAt: member.joinedAt,
          })),
        }
      : {}),
  };
}