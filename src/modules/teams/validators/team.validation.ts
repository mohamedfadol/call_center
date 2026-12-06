import { z } from 'zod';
export {createTeamSchema,} from '../dto/create-team.dto';
export {updateTeamSchema,} from '../dto/update-team.dto';

export const teamIdParams = z.object({
  id: z.string().uuid(),
});

export const memberParams = teamIdParams.extend({userId: z.string().min(1),});
export const statusSchema = z.object({isActive: z.boolean(),}).strict();
export const addMemberSchema = z.object({userId: z.string().min(1),}).strict();

export type TeamIdParams = z.infer<typeof teamIdParams>;
export type MemberParams = z.infer<typeof memberParams>;
export type UpdateTeamStatusDto = z.infer<typeof statusSchema>;
export type AddTeamMemberDto = z.infer<typeof addMemberSchema>;