// Servidor para testar no computador: a app e a função de posição no mesmo endereço (node radar/local.mjs)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GET } from './api/posicao.js';
import { POST } from './api/pausa.js';
// PIN de teste, só neste servidor local (o verdadeiro está na Vercel, na variável BREAK_PIN)
process.env.BREAK_PIN ||= '0000';
const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/posicao') {
    const r = await GET(new Request(url));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
  }
  if (url.pathname === '/api/pausa' && req.method === 'POST') {
    let body = ''; for await (const c of req) body += c;
    const r = await POST(new Request(url, { method: 'POST', body, headers: { 'x-forwarded-for': req.socket.remoteAddress } }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
  }
  const path = normalize(url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname), type = types[extname(path)];
  try { if (!type) throw 0; const body = await readFile(join(root, path)); res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(8766, '127.0.0.1', () => console.log('http://localhost:8766'));
