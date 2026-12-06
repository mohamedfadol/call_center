
import { z } from 'zod';
import {assignSchema} from './assign-conversation.dto';
 
export const assignmentParams = z
  .object({
    conversationId: z
      .string()
      .uuid({
        message: 'Invalid conversation ID',
      }),
  });
 
export {assignSchema};
export type {
  AssignDto,
  AssignConversationDto,
  AssignConversationInput,
} from './assign-conversation.dto';

export type AssignmentParamsDto = z.infer<typeof assignmentParams>;
