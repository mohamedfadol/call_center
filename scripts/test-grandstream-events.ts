import 'dotenv/config';
import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
const host = process.env.GRANDSTREAM_HOST;
const port = process.env.GRANDSTREAM_PORT ?? '18089';

if (!host) {
  throw new Error('GRANDSTREAM_HOST is missing');
}

const url = `wss://${host}:${port}/websockify`;

const ws = new WebSocket(url, {
  handshakeTimeout: 10000,
  rejectUnauthorized: false,
});

function send(
  action: string,
  fields: Record<string, unknown> = {},
) {
  const transactionid = randomUUID();

  const payload = {
    type: 'request',
    message: {
      transactionid,
      action,
      ...fields,
    },
  };

  console.log('Sending Grandstream action:', action);

  ws.send(JSON.stringify(payload));
}

function login(challenge: string) {
  const username = process.env.GRANDSTREAM_API_USERNAME;
  const password = process.env.GRANDSTREAM_API_PASSWORD;

  if (!username || !password) {
    console.error('Grandstream API credentials are missing');
    ws.close();
    return;
  }

  const token = createHash('md5')
    .update(challenge + password)
    .digest('hex');

  send('login', {
    username,
    token,
  });
}

function subscribeToCallEvents() {
  console.log('Subscribing to Grandstream call events...');

  send('subscribe', {
    eventnames: ['ActiveCallStatus'],
  });
}

ws.on('open', () => {
  console.log('Grandstream WebSocket connected');

  const username =
    process.env.GRANDSTREAM_API_USERNAME ??
    process.env.GRANDSTREAM_USERNAME;

  if (!username) {
    console.error(
      'Grandstream username is missing from environment variables',
    );

    ws.close();
    return;
  }

  console.log('Grandstream username configured:', Boolean(username));

  send('challenge', {
    username,
    version: 1,
  });
});

ws.on('message', (data) => {
  const raw = data.toString();

  let payload: any;

  try {
    payload = JSON.parse(raw);
  } catch {
    console.log('NON-JSON MESSAGE:', raw.slice(0, 500));
    return;
  }

  const message = payload?.message;

  if (
    payload?.type === 'response' &&
    message?.action === 'challenge' &&
    message?.status === 0 &&
    typeof message.challenge === 'string'
  ) {
    console.log('Challenge successful');
    login(message.challenge);
    return;
  }

  if (
    payload?.type === 'response' &&
    message?.action === 'login'
  ) {
    console.log('Login status:', message?.status);

    if (message.status === 0) {
      subscribeToCallEvents();
    }

    return;
  }

  if (
    payload?.type === 'response' &&
    message?.action === 'subscribe'
  ) {
    console.log('Subscription status:', message?.status);

    if (message.status === 0) {
      console.log('Waiting for call events...');
    }

    return;
  }
 
  const sanitized = JSON.parse(JSON.stringify(payload));

  function redact(value: any): void {
    if (!value || typeof value !== 'object') return;

    for (const key of Object.keys(value)) {
      if (
        /token|password|cookie|secret|challenge|session/i.test(key)
      ) {
        value[key] = '[REDACTED]';
      } else {
        redact(value[key]);
      }
    }
  }

  redact(sanitized);

  console.log(
    'GRANDSTREAM INCOMING MESSAGE:',
    JSON.stringify(sanitized, null, 2),
  );
});

ws.on('error', (error) => {
  console.error('WebSocket error:', error.message);
});
   
ws.on('close', (code, reason) => {
  console.log('WebSocket closed:', code, reason.toString());
});

process.on('SIGINT', () => {
  ws.close();
  process.exit(0);
});