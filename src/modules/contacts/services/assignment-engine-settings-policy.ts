import { z } from 'zod';
// Bounds are technical safety constraints, not organization defaults.
export const engineSettingsInput=z.object({enabled:z.boolean(),actorId:z.string().uuid(),maxAttempts:z.number().int().min(1).max(100),retrySeconds:z.number().int().min(1).max(86400),initialDelaySeconds:z.number().int().min(0).max(3600),expectedRevision:z.number().int().positive().nullable()}).strict();
