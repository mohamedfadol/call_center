
import { z } from 'zod'; 

export const assignSchema = z
  .object({
    teamId: z.string().uuid({message: 'Invalid team ID',}).nullable(),
    agentId: z.string().uuid({message: 'Invalid agent ID',}).nullable(),
    expectedVersion: z.number().int().min(0).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.agentId !== null && data.teamId === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['teamId'],
        message: 'Team is required when assigning an agent',
      });
    }
  });

export type AssignDto = z.infer<typeof assignSchema>;
export type AssignConversationDto = AssignDto;
export type AssignConversationInput = z.input<typeof assignSchema>;
