import { Router } from 'express';
import { z } from 'zod';

export interface IncomingCallLookupResult {
  caller: {
    number: string;
    name: string | null;
    contactId: string | null;
  };
  ringGroup: {
    id: string;
    name: string;
    extension: string;
  } | null;
}

export interface IncomingCallLookupContext {
  organizationId: string;
  userId: string;
}

interface Dependencies { 
  authenticate: (request: import('express').Request,) => Promise<IncomingCallLookupContext>;
  lookup: (
    context: IncomingCallLookupContext,
    input: {
      callerNumber: string;
      agentExtension: string;
    },
  ) => Promise<IncomingCallLookupResult>;
}

const querySchema = z.object({caller: z.string().min(1).max(64),extension: z.string().regex(/^\d{2,10}$/),});
export function createIncomingCallRoutes(
  dependencies: Dependencies,
): Router {
  const router = Router();
  router.get('/lookup', async (request, response) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return response.status(422).json({
        success: false,
        message: 'Invalid incoming call lookup.',
      });
    }

    try {
      const context = await dependencies.authenticate(request);
      const data = await dependencies.lookup(
        context,
        {
          callerNumber: parsed.data.caller,
          agentExtension: parsed.data.extension,
        },
      );

      response.setHeader('Cache-Control', 'no-store');
      return response.json({
        success: true,
        message: 'Incoming call details retrieved.',
        data,
      });
    } catch (error) {
      console.error(
        '[Incoming Call] Lookup failed:',
        error,
      );

      return response.status(500).json({
        success: false,
        message: 'Unable to retrieve call details.',
      });
    }
  });

  return router;
}