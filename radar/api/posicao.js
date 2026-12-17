// Posição real de um avião pela matrícula: GET /api/posicao?reg=CSTUR
// Os serviços ADS-B livres não aceitam pedidos diretos de páginas web. Esta função pede por elas, e a resposta
// fica em cache alguns segundos para que vários telemóveis a ver o mesmo avião contem como um só pedido.
const ORIGIN = 'https://new0pec.github.io';
const SOURCES = [
  { name: 'adsb.fi', url: regs => `https://opendata.adsb.fi/api/v2/registration/${regs}` },
  { name: 'adsb.lol', url: regs => `https://api.adsb.lol/v2/reg/${regs}` }
];
const plain = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function reply(status, body, cache) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': ORIGIN, 'cache-control': cache }
  });
}

async function ask(source, reg) {
  // A FLIC traz a matrícula sem hífen (CSTUR); pede as formas possíveis e fica só com a que corresponde
  const regs = [reg, `${reg[0]}-${reg.slice(1)}`, `${reg.slice(0, 2)}-${reg.slice(2)}`].join(',');
  const r = await fetch(source.url(regs), { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`${source.name} ${r.status}`);
  const data = await r.json();
  const plane = (data.ac || []).find(a => plain(a.r) === reg && num(a.lat) !== null && num(a.lon) !== null);
  if (!plane) return null;
  const ground = plane.alt_baro === 'ground';
  return {
    found: true, reg: plane.r, flight: String(plane.flight || '').trim(), lat: plane.lat, lon: plane.lon, ground,
    alt: ground ? 0 : num(plane.alt_baro) ?? num(plane.alt_geom), speed: num(plane.gs),
    track: num(plane.track) ?? num(plane.true_heading) ?? num(plane.mag_heading),
    at: Date.now() - Math.round((num(plane.seen_pos) || 0) * 1000), source: source.name
  };
}

export async function GET(request) {
  const reg = plain(new URL(request.url, 'http://localhost').searchParams.get('reg'));
  if (reg.length < 4 || reg.length > 8) return reply(400, { error: 'matrícula inválida' }, 'no-store');
  let failed = 0;
  for (const source of SOURCES) {
    try {
      const plane = await ask(source, reg);
      if (plane) return reply(200, { ...plane, now: Date.now() }, 'public, max-age=0, s-maxage=10');
    } catch (e) { failed++; console.warn(e.message); }
  }
  // Só diz "sem sinal" se algum serviço respondeu mesmo; se falharam todos é uma avaria, não falta de sinal
  return failed === SOURCES.length ? reply(502, { error: 'serviços indisponíveis' }, 'no-store') : reply(200, { found: false, now: Date.now() }, 'public, max-age=0, s-maxage=15');
}
