import { z } from "zod";
export const assignmentParams = z.object({
  conversationId: z.string().uuid({ message: "Invalid conversation ID" }),
});
export type AssignmentParamsDto = z.infer<typeof assignmentParams>;
