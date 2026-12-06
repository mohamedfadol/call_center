import 'dotenv/config';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

const ACTIONS = [
  'listInboundRoute',
  'listOutboundRoute',
  'listVoIPTrunk',
] as const;

const SENSITIVE_KEY = /password|passwd|secret|token|cookie|auth|credential|key|pin/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[MAX_DEPTH]';

  if (Array.isArray(value)) {
    return value.slice(0, 3).map((entry) =>
      redact(entry, depth + 1),
    );
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(
        value as Record<string, unknown>,
      ).map(([key, entry]) => [key, SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(entry, depth + 1)]),
    );
  }

  if (typeof value === 'string' && value.length > 180) {
    return `${value.slice(0, 180)}...[TRUNCATED]`;
  }

  return value;
}

async function main(): Promise<void> {
  const client = new GrandstreamClient();

  try {
    for (const action of ACTIONS) {
      try {
        const result = await client.authenticatedRequest<unknown>(action);
        const response = result.response;
        console.log(JSON.stringify({
          action,
          success: true,
          status: result.status,
          responseType: Array.isArray(response) ? 'array' : typeof response,
          responseKeys: response && typeof response === 'object' && !Array.isArray(response) ? Object.keys(response as Record<string, unknown>,) : [],
          sample: redact(response),
        }, null, 2));
      } catch (error) {
        console.error(JSON.stringify({
          action,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        }, null, 2));
      }
    }
  } finally {
    try {
      await client.logout();
    } catch (error) {
      console.error('Logout failed:',error instanceof Error ? error.message : String(error),);
    }
  }
}

main().catch((error) => {
  console.error(
    'Routing probe failed:',
    error instanceof Error
      ? error.message
      : String(error),
  );
  process.exitCode = 1;
});
