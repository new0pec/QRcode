// PIN da pausa: POST /api/pausa com o PIN no corpo (texto simples). Responde { ok: true } se estiver certo.
// O PIN não está no código: vive na variável BREAK_PIN do projeto na Vercel (Settings › Environment Variables).
// Depois de 5 tentativas erradas, o mesmo endereço fica bloqueado 10 minutos (por instância da função).
import { createHash, timingSafeEqual } from 'node:crypto';

const ORIGIN = 'https://new0pec.github.io';
const MAX_TRIES = 5, LOCK_MS = 10 * 60 * 1000;
const tries = new Map(); // ip → { n, until }

function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': ORIGIN, 'cache-control': 'no-store' }
  });
}
const digest = v => createHash('sha256').update(String(v)).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function POST(request) {
  const secret = String(process.env.BREAK_PIN || '').trim();
  if (!/^\d{4,12}$/.test(secret)) return reply(503, { error: 'PIN não configurado' });
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  const now = Date.now(), t = tries.get(ip);
  if (t && t.until > now) return reply(429, { error: 'bloqueado', wait: Math.ceil((t.until - now) / 1000) });

  const pin = (await request.text()).trim().slice(0, 20);
  if (timingSafeEqual(digest(pin), digest(secret))) { tries.delete(ip); return reply(200, { ok: true }); }

  const n = (t && t.until === 0 ? t.n : 0) + 1;
  tries.set(ip, n >= MAX_TRIES ? { n: 0, until: now + LOCK_MS } : { n, until: 0 });
  if (tries.size > 5000) tries.clear();
  await sleep(700); // abranda quem tenta adivinhar
  return n >= MAX_TRIES ? reply(429, { error: 'bloqueado', wait: LOCK_MS / 1000 }) : reply(401, { error: 'PIN errado', left: MAX_TRIES - n });
}
