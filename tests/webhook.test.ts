import { describe, it, afterEach } from 'node:test';
import express from 'express';
import { webhookCallback } from 'grammy';
import { createServer, request as httpRequestNative, type AddressInfo } from 'node:http';
import * as assert from 'node:assert';

const SECRET = 'testsecret123';

// Mock bot that makes NO network calls (real bot.init() calls Telegram's getMe).
const mockBot = {
  isRunning: () => false,
  init: async () => {},
  handleUpdate: async () => {},
} as unknown as ReturnType<typeof import('grammy').Bot>;

function makeApp() {
  const app = express();
  app.post(
    '/webhook',
    express.json(),
    webhookCallback(mockBot, 'express', { secretToken: SECRET })
  );
  // Express error middleware (mirrors src/index.ts)
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error(err.message);
      console.error(err.stack);
      res.status(500).json({ ok: false, error: err.message || 'Internal Server Error' });
    }
  );
  return app;
}

async function httpRequest(
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequestNative(
      { hostname: '127.0.0.1', port, path, method, headers },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve({ statusCode: res.statusCode!, body: data }));
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

let server: ReturnType<typeof createServer>;
let port: number;

describe('webhook', () => {
  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function start(app: express.Express) {
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  }

  it('returns 401 when the secret header is missing', async () => {
    await start(makeApp());
    const res = await httpRequest('POST', '/webhook', {}, { update_id: 1 });
    assert.strictEqual(res.statusCode, 401);
  });

  it('returns 401 when the secret is wrong', async () => {
    await start(makeApp());
    const res = await httpRequest('POST', '/webhook', {
      'x-telegram-bot-api-secret-token': 'wrong-secret',
    });
    assert.strictEqual(res.statusCode, 401);
  });

  it('returns 200 when the secret is correct', async () => {
    await start(makeApp());
    const res = await httpRequest('POST', '/webhook', {
      'x-telegram-bot-api-secret-token': SECRET,
    });
    assert.strictEqual(res.statusCode, 200);
  });
});
