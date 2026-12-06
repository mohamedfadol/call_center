import { z } from 'zod';

export const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string()
    .trim()
    .max(500)
    .nullable()
    .optional(),
  isActive: z.boolean().default(true),
}).strict();

export type CreateTeamDto = z.infer<typeof createTeamSchema>;
export type CreateTeamInput = z.input<typeof createTeamSchema>;