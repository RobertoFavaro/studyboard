import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/logic.js': ['logic.js', 'text/javascript'],
};

// VoiceStudio is proxied so the page does not depend on its CORS settings.
const VOICESTUDIO = {
  'GET /vs/voices': '/v1/audio/voices',
  'POST /vs/speech': '/v1/audio/speech',
};

async function proxy(req, res, path) {
  // Requiring JSON stops other websites from posting here without a CORS preflight.
  if (req.method === 'POST' && req.headers['content-type'] !== 'application/json') return res.writeHead(415).end();
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const up = await fetch(`http://127.0.0.1:3900${path}`, {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
      body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    });
    const body = Buffer.from(await up.arrayBuffer());
    res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') ?? 'application/octet-stream' }).end(body);
  } catch {
    // 204 on the voice list keeps the browser console clean when VoiceStudio is closed.
    res.writeHead(req.method === 'GET' ? 204 : 502).end();
  }
}

createServer(async (req, res) => {
  const target = VOICESTUDIO[`${req.method} ${req.url}`];
  if (target) return proxy(req, res, target);
  const file = FILES[req.url.split('?')[0]];
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
  res.end(await readFile(new URL(file[0], import.meta.url)));
}).listen(8791, '127.0.0.1', () => console.log('StudyBoard: http://localhost:8791'));
