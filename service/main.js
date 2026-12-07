import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseAgyUsagePayload } from './parser.js';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN || '';
const AGY_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 64 * 1024;

if (!Number.isInteger(PORT) || PORT <= 0 || !TOKEN) {
  console.error('[antigravity-quota] Missing OPENCHAMBER_SERVICE_PORT or OPENCHAMBER_SERVICE_TOKEN');
  process.exit(1);
}

const isAuthorized = (req) => {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return false;
  }
  const provided = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(TOKEN);
  if (provided.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(provided, expected);
};

const isExecutable = (candidate) => {
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const resolveAgyBinary = () => {
  const explicit = process.env.AGY_BIN?.trim();
  if (explicit && isExecutable(explicit)) {
    return explicit;
  }

  const home = os.homedir();
  const candidates = [
    path.join(home, '.local', 'bin', 'agy'),
    '/root/.local/bin/agy',
    '/usr/local/bin/agy',
    '/opt/homebrew/bin/agy',
    '/usr/bin/agy',
  ];

  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    candidates.unshift(path.join(dir, 'agy'));
  }

  for (const candidate of candidates) {
    if (isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let total = 0;
  req.on('data', (chunk) => {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      reject(new Error('Request body too large'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

const sendJson = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
};

const fetchAgyQuota = async () => {
  const agyBin = resolveAgyBinary();
  if (!agyBin) {
    return {
      ok: false,
      configured: true,
      error: 'agy CLI not found on PATH or ~/.local/bin/agy',
      usage: null,
    };
  }

  let stdout;
  try {
    const result = await execFileAsync(agyBin, ['usage', '--json'], {
      timeout: AGY_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      env: process.env,
    });
    stdout = result.stdout;
  } catch (error) {
    if (error?.killed || error?.signal === 'SIGTERM') {
      return {
        ok: false,
        configured: true,
        error: 'agy usage timed out',
        usage: null,
      };
    }
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
    const message = stderr || (error instanceof Error ? error.message : 'Failed to execute agy usage');
    return {
      ok: false,
      configured: true,
      error: message.slice(0, 400),
      usage: null,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return {
      ok: false,
      configured: true,
      error: 'agy usage did not return valid JSON',
      usage: null,
    };
  }

  return parseAgyUsagePayload(parsed);
};

const server = http.createServer(async (req, res) => {
  if (!isAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: { message: 'Unauthorized' } });
    return;
  }

  const url = new URL(req.url || '/', 'http://127.0.0.1');

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/quota') {
    let payload;
    try {
      const raw = await readBody(req);
      payload = JSON.parse(raw);
    } catch {
      sendJson(res, 400, { ok: false, error: { message: 'Invalid JSON request' } });
      return;
    }

    if (!payload || payload.v !== 1 || payload.method !== 'usage.read') {
      sendJson(res, 400, { ok: false, error: { message: 'Unsupported quota request' } });
      return;
    }

    try {
      const data = await fetchAgyQuota();
      sendJson(res, 200, { ok: true, data });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to read Antigravity usage';
      sendJson(res, 200, { ok: false, error: { message } });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: { message: 'Not found' } });
});

server.listen(PORT, '127.0.0.1', () => {
  // Ready for OpenChamber health checks
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
