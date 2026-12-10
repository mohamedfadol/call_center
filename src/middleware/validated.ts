import type { RequestHandler } from "express";
import type { z } from "zod";
export function validate(
  schema: z.ZodTypeAny,
  source: "body" | "params" | "query" = "body",
): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      res.status(422).json({ success: false, errors: result.error.flatten() });
      return;
    }
    res.locals[`validated_${source}`] = result.data;
    next();
  };
}
