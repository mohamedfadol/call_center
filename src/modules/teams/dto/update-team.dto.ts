import { z } from 'zod';
import { createTeamSchema } from './create-team.dto';

export const updateTeamSchema = createTeamSchema
  .partial()
  .refine(
    (data) => Object.keys(data).length > 0,
    { message: 'At least one field is required' },
  );

export type UpdateTeamDto =
  z.infer<typeof updateTeamSchema>;