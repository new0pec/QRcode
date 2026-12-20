// Código partilhado por Chegadas (index.html) e Partidas (partidas.html).
// Cada página define window.FLIC_PAGE = { kind: 'arr' | 'dep', url: '...' } antes de carregar este ficheiro.
const PAGE = window.FLIC_PAGE;
const IS_DEP = PAGE.kind === 'dep';
const PROXY = 'https://proxy.cors.dev/';
const ANA_URL = 'https://busdriverlis.ana.pt/pt/bus-driver/search';
const HIDDEN_STANDS = ['141','142','143','144','145','146','147','114','115','116','117','122','123','124','125','126'];
const GREEN_STANDS = ['200','201','202','203','204','205','206','207','208','209'];
// Origens (chegadas) ou destinos (partidas) escondidos pelo filtro
const HIDDEN_PLACES = ['YYZ','BOS','IAD','MIA','EWR','LAX','JFK','LHR','DUB','DXB'];
const COLS = IS_DEP ? 8 : 7;
const PLACE_WORD = IS_DEP ? 'destinos' : 'origens';

let allFlights = [], shownFlights = [], selected = null, filterActive = false, searchTimeout = null;

function applyTheme() {
  const h = new Date().getHours(), day = h >= 7 && h < 19;
  document.documentElement.dataset.theme = day ? 'day' : 'night';
  document.querySelector('meta[name=theme-color]').content = day ? '#E6ECF5' : '#0B1B33';
}
applyTheme();
setInterval(applyTheme, 5 * 60 * 1000);
if (IS_DEP) document.body.classList.add('dep');

function esc(v) { return String(v || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function flightTimeFrom(timeStr, pageDate) {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return null;
  const [h, m] = timeStr.split(':').map(Number);
  const t = new Date(pageDate);
  t.setHours(h, m, 0, 0);
  if (t.getTime() > Date.now() + 12 * 60 * 60 * 1000) t.setDate(t.getDate() - 1);
  return t;
}

function parseRow(cells, pageDate) {
  const base = { airline: cells[0], number: cells[1], fullFlight: cells[0] + cells[1], registration: cells[3] || '', eqt: cells[4] || '', stand: cells[5] || '' };
  if (IS_DEP) {
    // companhia | número | DESTIN | REG | EQT | STAND | GATE | STD | ETD | ATD | REMARKS
    const std = cells[7] || '', etd = cells[8] || '', atd = cells[9] || '';
    return { ...base, place: cells[2] || '', gate: cells[6] || '', std, etd, atd, remarks: cells[10] || '', flightTime: flightTimeFrom(atd || etd || std, pageDate) };
  }
  // companhia | número | ORIGEM | REG | EQT | STAND | STA | ETA | ATA | REMARKS
  const sta = cells[6] || '', eta = cells[7] || '', ata = cells[8] || '';
  return { ...base, place: cells[2] || '', sta, eta, ata, remarks: cells[9] || '', flightTime: flightTimeFrom(ata || eta || sta, pageDate) };
}

async function loadFlights() {
  const tbody = document.getElementById('tbody');
  const btn = document.getElementById('refreshBtn');
  btn.setAttribute('aria-busy', 'true');
  btn.textContent = 'A atualizar…';
  if (!allFlights.length) tbody.innerHTML = `<tr><td colspan="${COLS}" class="loading">A ler o FLIC…</td></tr>`;
  try {
    const response = await fetch(PROXY + PAGE.url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const html = await response.text();
    const dateMatch = html.match(/(\d{2})(\w{3})(\d{2})\s+(\d{2}):(\d{2})/);
    let pageDate = new Date();
    if (dateMatch) {
      const months = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
      pageDate = new Date(2000 + parseInt(dateMatch[3]), months[dateMatch[2]] ?? new Date().getMonth(), parseInt(dateMatch[1]));
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const flights = [];
    for (const tr of doc.querySelectorAll('tr')) {
      const cells = Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim());
      if (cells.length >= 4 && /^[A-Z0-9]{2,3}$/.test(cells[0]) && /^\d+$/.test(cells[1])) flights.push(parseRow(cells, pageDate));
    }
    const now = new Date(), cutoff = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    allFlights = flights.filter(f => !f.flightTime || f.flightTime >= cutoff);
    if (tracked && allFlights.length) { // dados novos do voo escolhido; se já saiu da lista, deixa de estar escolhido
      const fresh = allFlights.find(f => sameFlight(f, tracked));
      setTracked(fresh && fresh.registration ? fresh : null);
    }
    renderTable(getFiltered());
    document.getElementById('updated').innerHTML = '<span class="upd-label">Atualizado às </span>' + now.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    if (allFlights.length) showToast('Não foi possível atualizar (' + err.message + '). A mostrar dados anteriores.', true);
    else tbody.innerHTML = `<tr><td colspan="${COLS}" class="no-results">Não foi possível ler o FLIC (${esc(err.message)}).<br>Toca em Atualizar para tentar de novo.</td></tr>`;
  } finally {
    btn.removeAttribute('aria-busy');
    btn.textContent = 'Atualizar';
  }
}

function standClass(stand) { return HIDDEN_STANDS.includes(stand) ? 'stand-red' : GREEN_STANDS.includes(stand) ? 'stand-green' : ''; }

function standCell(f) {
  const stand = String(f.stand || '').trim(), cls = standClass(stand);
  return `<td class="${cls}">${cls ? `<span>${esc(stand)}</span>` : esc(stand)}</td>`;
}

function rowHtml(f) {
  const rem = esc(f.remarks), remCls = rem.replace(/[^A-Z]/gi, '');
  const head = `<td><strong>${esc(f.fullFlight)}</strong></td><td>${esc(f.place)}</td><td>${esc(f.registration) || '—'}</td>${standCell(f)}`;
  if (IS_DEP) return head + `<td>${esc(f.gate)}</td><td>${esc(f.std)}</td><td>${esc(f.etd)}</td><td class="remarks ${remCls}">${rem}</td>`;
  // Sem matrícula não há avião para procurar no mapa
  const box = `<td class="pick"><label><input type="checkbox" aria-label="Ver ${esc(f.fullFlight)} no mapa"${f.registration ? '' : ' disabled'}${tracked && sameFlight(f, tracked) ? ' checked' : ''}></label></td>`;
  return box + head + `<td>${esc(f.ata)}</td><td class="remarks ${remCls}">${rem}</td>`;
}

function renderTable(list) {
  shownFlights = list || []; // os toques usam a lista que está no ecrã, mesmo com uma pesquisa a meio
  const tbody = document.getElementById('tbody');
  if (!list || list.length === 0) {
    const q = esc(document.getElementById('search').value.trim());
    const hint = q
      ? `Nenhum voo com «${q}».<br>` + (filterActive ? 'Desliga o filtro ou limpa a pesquisa.' : 'Limpa a pesquisa para ver todos.')
      : (filterActive ? `Sem voos nas últimas horas.<br>Desliga o filtro para ver os stands e ${PLACE_WORD} escondidos.` : 'Sem voos nas últimas horas.');
    tbody.innerHTML = `<tr><td colspan="${COLS}" class="no-results">${hint}</td></tr>`;
    return;
  }
  const maxRows = 80;
  const frag = document.createDocumentFragment();
  list.slice(0, maxRows).forEach((f, i) => {
    const tr = document.createElement('tr');
    tr.dataset.idx = i;
    if (IS_DEP) tr.tabIndex = 0;
    if (selected && selected.fullFlight === f.fullFlight) tr.classList.add('selected');
    tr.innerHTML = rowHtml(f);
    frag.appendChild(tr);
  });
  tbody.innerHTML = '';
  tbody.appendChild(frag);
  if (list.length > maxRows) {
    const more = document.createElement('tr');
    more.innerHTML = `<td colspan="${COLS}" class="no-results">A mostrar ${maxRows} de ${list.length}. Pesquisa para encontrar os restantes.</td>`;
    tbody.appendChild(more);
  }
}

let toastTimer = null;
function showToast(msg, isErr) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.toggle('err', !!isErr);
  toast.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.style.display = 'none', isErr ? 3500 : 1500);
}

// Só nas Chegadas: a caixa de uma linha escolhe o voo do botão "Mapa ao vivo", um de cada vez. Não interfere com o
// toque na linha. Guarda-se no separador porque o iPhone pode recarregar a página ao voltar do busdriverlis.
const TRACKED_KEY = 'vooNoMapa', COPIED_KEY = 'vooCopiado';
let tracked = null;
const sameFlight = (a, b) => a.fullFlight === b.fullFlight && a.sta === b.sta && a.place === b.place;
function setTracked(f) {
  const btn = document.getElementById('mapBtn');
  if (!btn) return;
  tracked = f;
  tabSet(TRACKED_KEY, f ? JSON.stringify(f) : '');
  btn.disabled = !f;
  btn.querySelector('.map-flight').textContent = f ? [f.fullFlight, f.registration, f.place].filter(Boolean).join(' · ') : 'Escolhe um voo na lista';
}
function pickRow(box) {
  const f = shownFlights[parseInt(box.closest('tr').dataset.idx, 10)];
  document.querySelectorAll('#tbody .pick input').forEach(b => { if (b !== box) b.checked = false; });
  setTracked(box.checked && f ? f : null);
}

// Só nas Chegadas: tocar numa linha copia VOO|MATRÍCULA|ORIGEM e abre o busdriverlis
function selectFlight(f, tr) {
  selected = f;
  document.querySelectorAll('#tbody tr.selected').forEach(r => r.classList.remove('selected'));
  if (tr) tr.classList.add('selected');
  const text = `${f.fullFlight}|${f.registration || ''}|${f.place || ''}`;
  navigator.clipboard.writeText(text)
    .then(() => showToast(`Copiado: ${text}`))
    .catch(() => showToast('Não foi possível copiar. Tenta de novo.', true));
  tabSet(COPIED_KEY, JSON.stringify(f)); // a linha continua marcada se a página recarregar
  // Abrir diretamente no gesto do utilizador para o Safari não bloquear.
  // O voo vai também no fim do endereço: no Android é daí que o android.user.js o lê
  window.open(`${ANA_URL}#voo=${encodeURIComponent(text)}`, '_blank');
}

function getFiltered() {
  let list = allFlights;
  if (filterActive) list = list.filter(f => !HIDDEN_STANDS.includes(String(f.stand || '').trim()) && !HIDDEN_PLACES.includes(String(f.place || '').trim().toUpperCase()));
  const q = plain(document.getElementById('search').value);
  if (!q) return list;
  // Campos de cada voo: códigos (voo, origem/destino, matrícula, stand, gate) e nomes das cidades, sem acentos
  const fields = f => {
    const codes = String(f.place || '').toUpperCase().split(/\s+/).filter(Boolean);
    return { flight: plain(f.fullFlight), codes, reg: plain(f.registration), stand: plain(f.stand), gate: plain(f.gate),
      remarks: plain(f.remarks), cities: codes.map(c => plain(CITIES[c])).filter(Boolean) };
  };
  const cityStarts = v => v.cities.some(c => c.split(/[\s-]+/).some(w => w.startsWith(q)) || c.startsWith(q));
  // Com exatamente 3 caracteres: só os voos que batem (fim da matrícula, origem/destino, voo, stand, gate ou cidade)
  if (q.length === 3) {
    return list.filter(f => {
      const v = fields(f);
      return v.reg.slice(-3) === q || v.codes.includes(q) || v.flight.includes(q) || v.stand === q || v.gate === q || cityStarts(v);
    });
  }
  // Outras pesquisas: primeiro o que bate certo (stand 12, gate 12, voo, matrícula, cidade), depois o que contém o texto, depois o resto
  const exact = [], partial = [], others = [];
  list.forEach(f => {
    const v = fields(f);
    const same = [v.flight, v.reg, v.stand, v.gate, ...v.codes].includes(q) || cityStarts(v);
    const part = [v.flight, v.reg, v.stand, v.gate, v.remarks, ...v.codes, ...v.cities].some(x => x.includes(q));
    (same ? exact : part ? partial : others).push(f);
  });
  return [...exact, ...partial, ...others];
}
// Maiúsculas e sem acentos, para "Bogotá" e "BOGOTA" serem iguais
function plain(v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim(); }

function doSearch() { clearTimeout(searchTimeout); renderTable(getFiltered()); }

function openRow(tr) {
  if (!tr || !tr.dataset.idx) return;
  const f = shownFlights[parseInt(tr.dataset.idx, 10)];
  if (f) (IS_DEP ? showTicket : showStandCheck)(f, tr);
}
document.getElementById('tbody').addEventListener('click', e => { if (!e.target.closest('.pick')) openRow(e.target.closest('tr')); });
document.getElementById('tbody').addEventListener('change', e => { if (e.target.closest('.pick')) pickRow(e.target); });
document.getElementById('tbody').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.target.closest('.pick')) { e.preventDefault(); openRow(e.target.closest('tr')); } });
const searchInput = document.getElementById('search');
searchInput.addEventListener('input', () => {
  searchInput.value = searchInput.value.toUpperCase();
  const q = searchInput.value.trim();
  // Atualiza sozinho com 3 letras (matrícula) ou quando limpa
  if (q.length === 3 || q.length === 0) { clearTimeout(searchTimeout); searchTimeout = setTimeout(doSearch, 100); }
});
searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); searchInput.blur(); } });
document.getElementById('clearBtn').addEventListener('click', () => { searchInput.value = ''; doSearch(); searchInput.focus(); });
document.getElementById('filterToggle').addEventListener('change', e => { filterActive = e.target.checked; doSearch(); });
document.getElementById('refreshBtn').addEventListener('click', () => loadFlights());
loadFlights();

// Só nas Partidas: tocar numa linha abre os detalhes do voo em forma de cartão de embarque.
// O FLIC só envia códigos; um código que não esteja nestas listas aparece tal como vem.
const CITIES = {
  ABJ: 'Abidjan', ACC: 'Acra', ACE: 'Lanzarote', AGA: 'Agadir', AGP: 'Málaga', ALC: 'Alicante', ALG: 'Argel', AMM: 'Amã', AMS: 'Amesterdão', ARN: 'Estocolmo', ATH: 'Atenas', AUH: 'Abu Dhabi', AYT: 'Antália',
  BCN: 'Barcelona', BEG: 'Belgrado', BEL: 'Belém', BER: 'Berlim', BFS: 'Belfast', BGY: 'Bérgamo', BHX: 'Birmingham', BIO: 'Bilbau', BJL: 'Banjul', BLL: 'Billund', BLQ: 'Bolonha', BOD: 'Bordéus', BOS: 'Boston', BRI: 'Bari', BRS: 'Bristol', BRU: 'Bruxelas', BSB: 'Brasília', BSL: 'Basileia', BUD: 'Budapeste', BVA: 'Paris Beauvais', BVC: 'Boa Vista',
  CAG: 'Cagliari', CAI: 'Cairo', CCS: 'Caracas', CDG: 'Paris', CGN: 'Colónia', CIA: 'Roma Ciampino', CMN: 'Casablanca', CNF: 'Belo Horizonte', CPH: 'Copenhaga', CRL: 'Charleroi', CTA: 'Catânia', CUN: 'Cancún', CWB: 'Curitiba',
  DKR: 'Dakar', DOH: 'Doha', DSS: 'Dakar', DUB: 'Dublin', DUS: 'Dusseldórfia', DXB: 'Dubai', EDI: 'Edimburgo', EIN: 'Eindhoven', EWR: 'Nova Iorque Newark', FAO: 'Faro', FCO: 'Roma', FLN: 'Florianópolis', FLR: 'Florença', FNC: 'Funchal', FOR: 'Fortaleza', FRA: 'Frankfurt', FUE: 'Fuerteventura',
  GIG: 'Rio de Janeiro', GLA: 'Glasgow', GOT: 'Gotemburgo', GRU: 'São Paulo', GRX: 'Granada', GVA: 'Genebra', HAJ: 'Hanôver', HAM: 'Hamburgo', HEL: 'Helsínquia', HER: 'Heraklion', HOR: 'Horta', HRG: 'Hurghada', IAD: 'Washington', IBZ: 'Ibiza', ICN: 'Seul', IST: 'Istambul', JFK: 'Nova Iorque JFK', JMK: 'Míconos', JTR: 'Santorini',
  KEF: 'Reiquejavique', KRK: 'Cracóvia', LAD: 'Luanda', LAX: 'Los Angeles', LBA: 'Leeds', LCG: 'Corunha', LCY: 'Londres City', LEJ: 'Leipzig', LGW: 'Londres Gatwick', LHR: 'Londres Heathrow', LIL: 'Lille', LIN: 'Milão Linate', LIS: 'Lisboa', LPA: 'Gran Canaria', LPL: 'Liverpool', LTN: 'Londres Luton', LUX: 'Luxemburgo', LYS: 'Lyon',
  MAD: 'Madrid', MAH: 'Menorca', MAN: 'Manchester', MCO: 'Orlando', MCZ: 'Maceió', MIA: 'Miami', MLA: 'Malta', MPL: 'Montpellier', MPM: 'Maputo', MRS: 'Marselha', MUC: 'Munique', MXP: 'Milão Malpensa', NAP: 'Nápoles', NAT: 'Natal', NBJ: 'Luanda', NCE: 'Nice', NCL: 'Newcastle', NTE: 'Nantes', NUE: 'Nuremberga',
  OPO: 'Porto', ORD: 'Chicago', ORK: 'Cork', ORY: 'Paris Orly', OSL: 'Oslo', OTP: 'Bucareste', OVD: 'Astúrias', OXB: 'Bissau', PDL: 'Ponta Delgada', PHL: 'Filadélfia', PIK: 'Glasgow Prestwick', PIX: 'Pico', PMI: 'Palma de Maiorca', PMO: 'Palermo', POA: 'Porto Alegre', PRG: 'Praga', PSA: 'Pisa', PUJ: 'Punta Cana', PXO: 'Porto Santo',
  RAI: 'Praia', RAK: 'Marraquexe', REC: 'Recife', RIX: 'Riga', RNS: 'Rennes', SAW: 'Istambul Sabiha', SDQ: 'Santo Domingo', SFO: 'São Francisco', SID: 'Sal', SMA: 'Santa Maria', SOF: 'Sófia', SSA: 'Salvador', STN: 'Londres Stansted', STR: 'Estugarda', SVQ: 'Sevilha', SXB: 'Estrasburgo',
  TER: 'Terceira', TFN: 'Tenerife Norte', TFS: 'Tenerife Sul', TLL: 'Tallinn', TLS: 'Toulouse', TLV: 'Telavive', TMS: 'São Tomé', TNG: 'Tânger', TRN: 'Turim', TUN: 'Tunes', VCE: 'Veneza', VCP: 'Campinas', VIE: 'Viena', VLC: 'Valência', VNO: 'Vílnius', VXE: 'São Vicente', WAW: 'Varsóvia', WMI: 'Varsóvia Modlin',
  YUL: 'Montreal', YYZ: 'Toronto', ZAG: 'Zagreb', ZRH: 'Zurique', FAB: 'Farnborough', HGH: 'Hangzhou', MLH: 'Mulhouse', VIT: 'Vitoria-Gasteiz', WRO: 'Breslávia'
};
const AIRCRAFT = {
  221: 'Airbus A220-100', 223: 'Airbus A220-300', 318: 'Airbus A318', 319: 'Airbus A319', 320: 'Airbus A320', 321: 'Airbus A321', '32A': 'Airbus A320', '32B': 'Airbus A321', '32N': 'Airbus A320neo', '32Q': 'Airbus A321neo',
  332: 'Airbus A330-200', 333: 'Airbus A330-300', 338: 'Airbus A330-800neo', 339: 'Airbus A330-900neo', 343: 'Airbus A340-300', 346: 'Airbus A340-600', 351: 'Airbus A350-1000', 359: 'Airbus A350-900', 388: 'Airbus A380',
  738: 'Boeing 737-800', 739: 'Boeing 737-900', '73G': 'Boeing 737-700', '73H': 'Boeing 737-800', '73J': 'Boeing 737-900', '73W': 'Boeing 737-700', '7S8': 'Boeing 737-800', '7M8': 'Boeing 737 MAX 8', '7M9': 'Boeing 737 MAX 9',
  752: 'Boeing 757-200', '75W': 'Boeing 757-200', 763: 'Boeing 767-300', '76W': 'Boeing 767-300', 764: 'Boeing 767-400', 772: 'Boeing 777-200', '77L': 'Boeing 777-200LR', '77W': 'Boeing 777-300ER', 781: 'Boeing 787-10', 788: 'Boeing 787-8', 789: 'Boeing 787-9',
  290: 'Embraer E190-E2', 295: 'Embraer E195-E2', E70: 'Embraer E170', E75: 'Embraer E175', E7W: 'Embraer E175', E90: 'Embraer E190', E95: 'Embraer E195',
  AT4: 'ATR 42', AT7: 'ATR 72', CR7: 'CRJ-700', CR9: 'CRJ-900', CRK: 'CRJ-1000', DH4: 'Dash 8-400', ER3: 'Embraer ERJ-135', DF9: 'Dassault Falcon 900'
};

// Minutos de atraso face ao STD (0 se sair a horas, adiantado ou sem hora nova); conta a passagem da meia-noite
function delayMinutes(f) {
  const t = IS_DEP ? f.atd || f.etd : f.ata || f.eta, plan = IS_DEP ? f.std : f.sta, ok = /^\d{2}:\d{2}$/;
  if (!ok.test(t) || !ok.test(plan) || /^CANCEL/.test(f.remarks)) return 0;
  const mins = v => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
  const diff = (mins(t) - mins(plan) + 1440) % 1440;
  return diff > 720 ? 0 : diff;
}
function delayText(min) { return min < 60 ? `+${min} min` : `+${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`; }

// Ligação ao FlightAware pela matrícula: mostra o voo atual do avião, também sobre o oceano.
// Pelo código IATA (TP941) o FlightAware não encontra o voo; sem matrícula não há botão.
function radarLinks(f) {
  const reg = String(f.registration || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return reg ? `<div class="ticket-links"><a class="ticket-aware" href="https://www.flightaware.com/live/flight/${reg}" target="_blank" rel="noopener noreferrer">Ver no FlightAware</a></div>` : '';
}

// Mapa de mosaicos do OpenStreetMap com gestos: um dedo arrasta, dois dedos aproximam ou afastam, a roda do rato faz zoom.
// Usado pelo radar das Chegadas e pelo mapa das zonas para estacionar. view = { z, x, y } (z pode ter casas decimais).
// manual: o utilizador mexeu no mapa e o enquadramento automático fica parado até tocar em "Auto".
const TILE = 128, TILE_LEVEL_MAX = 19; // mosaicos de 256 px mostrados a 128 para ficarem nítidos no iPhone; o OSM vai até ao nível 19
function tileMap(map, tiles, { maxZ = 17, onDraw = () => {}, onTakeOver = () => {} } = {}) {
  const m = { view: null, manual: false, stopped: false };
  const shown = new Map(); // mosaicos no ecrã, por "nível/x/y", para não piscarem ao arrastar
  const world = z => TILE * 2 ** z;
  m.world = world;
  m.project = (p, z) => {
    const s = Math.sin(p.lat * Math.PI / 180);
    return { x: (p.lon + 180) / 360 * world(z), y: (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world(z) };
  };
  m.onMap = p => { const q = m.project(p, m.view.z); return { x: q.x - m.view.x, y: q.y - m.view.y }; };
  m.put = (el, p) => { const q = m.onMap(p); el.style.left = `${q.x}px`; el.style.top = `${q.y}px`; };
  // Metros por píxel no ecrã, à latitude dada
  m.mpp = lat => 40075016.686 * Math.cos(lat * Math.PI / 180) / world(m.view.z);
  // Desenha os mosaicos para view.z: usa o nível inteiro mais próximo, esticado. Os do nível anterior ficam por baixo
  // até os novos chegarem, para o mapa não ficar vazio ao aproximar.
  m.render = () => {
    if (m.stopped || !m.view) return;
    const view = m.view, w = map.clientWidth, h = map.clientHeight, level = Math.min(TILE_LEVEL_MAX, Math.round(view.z)), n = 2 ** level;
    const size = l => TILE * 2 ** (view.z - l), current = new Set();
    let ready = true;
    for (let ty = Math.floor(view.y / size(level)); ty * size(level) < view.y + h; ty++) for (let tx = Math.floor(view.x / size(level)); tx * size(level) < view.x + w; tx++) {
      if (ty < 0 || ty >= n) continue;
      const key = `${level}/${tx}/${ty}`;
      let img = shown.get(key);
      if (!img) {
        img = new Image();
        img.alt = ''; img.draggable = false;
        Object.assign(img.dataset, { l: level, x: tx, y: ty });
        img.onload = () => { img.classList.add('in'); m.render(); };
        img.src = `https://tile.openstreetmap.org/${level}/${((tx % n) + n) % n}/${ty}.png`;
        shown.set(key, img); tiles.append(img);
      }
      current.add(key);
      ready = ready && img.classList.contains('in');
    }
    for (const [key, img] of shown) {
      const l = Number(img.dataset.l), s = size(l), left = img.dataset.x * s - view.x, top = img.dataset.y * s - view.y;
      const away = left > w || top > h || left + s < 0 || top + s < 0;
      if (!current.has(key) && (ready || away || Math.abs(l - level) > 2)) { img.remove(); shown.delete(key); continue; }
      img.style.cssText = `left:${left}px;top:${top}px;width:${s}px;height:${s}px;z-index:${current.has(key) ? 1 : 0}`;
    }
    onDraw();
  };
  const MIN_Z = 2, fingers = new Map();
  let last = null, travel = 0;
  const here = e => { const r = map.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const sample = () => {
    const a = [...fingers.values()], mid = { x: a.reduce((t, q) => t + q.x, 0) / a.length, y: a.reduce((t, q) => t + q.y, 0) / a.length };
    return { mid, count: a.length, dist: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 };
  };
  const zoomAt = (z, at) => {
    const view = m.view;
    z = Math.max(MIN_Z, Math.min(maxZ, z));
    const k = 2 ** (z - view.z);
    view.x = (view.x + at.x) * k - at.x; view.y = (view.y + at.y) * k - at.y; view.z = z;
  };
  const keepInside = () => { const h = map.clientHeight; m.view.y = Math.max(-h / 2, Math.min(world(m.view.z) - h / 2, m.view.y)); };
  const takeOver = () => { if (!m.manual) { m.manual = true; onTakeOver(); } };
  map.addEventListener('pointerdown', e => {
    if (!m.view || e.target.closest('a,button') || fingers.size >= 2) return;
    try { map.setPointerCapture(e.pointerId); } catch { /* sem captura o gesto continua dentro do mapa */ }
    fingers.set(e.pointerId, here(e));
    last = sample(); travel = 0;
  });
  map.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, here(e));
    const now = sample();
    if (now.count !== last.count) { last = now; return; }
    const dx = now.mid.x - last.mid.x, dy = now.mid.y - last.mid.y, pinch = now.count > 1 && last.dist > 0 ? now.dist / last.dist : 1;
    travel += Math.abs(dx) + Math.abs(dy) + Math.abs(now.dist - last.dist);
    if (travel < 6 && !m.manual) return; // um toque com o dedo a tremer não desliga o automático
    takeOver();
    m.view.x -= dx; m.view.y -= dy;
    if (pinch !== 1) zoomAt(m.view.z + Math.log2(pinch), now.mid);
    keepInside(); last = now; m.render();
  });
  const lift = e => { fingers.delete(e.pointerId); last = fingers.size ? sample() : null; };
  map.addEventListener('pointerup', lift);
  map.addEventListener('pointercancel', lift);
  map.addEventListener('wheel', e => {
    if (!m.view) return;
    e.preventDefault(); takeOver();
    zoomAt(m.view.z - e.deltaY * (e.deltaMode ? .05 : .002), here(e));
    keepInside(); m.render();
  }, { passive: false });
  // No iPhone, impede que o gesto faça zoom à página inteira ou desloque o cartão
  ['touchmove', 'gesturestart', 'gesturechange'].forEach(type => map.addEventListener(type, e => e.preventDefault(), { passive: false }));
  m.stop = () => { m.stopped = true; };
  return m;
}

// Posição de cada stand (onde o avião pára), do OpenStreetMap (© contribuidores do OpenStreetMap, licença ODbL).
// Os que faltam aparecem no cartão como "ainda sem posição no mapa".
const STAND_POS = {
  '102': [38.765065, -9.132227], '103': [38.765145, -9.131754], '104': [38.766459, -9.129603], '105': [38.766824, -9.129705], '106': [38.767202, -9.129776],
  '107': [38.767635, -9.129957], '108': [38.767894, -9.130268], '114': [38.768942, -9.130402], '115': [38.769392, -9.130501], '116': [38.769839, -9.130618],
  '117': [38.770295, -9.130741], '122': [38.771168, -9.130977], '123': [38.771621, -9.131118], '125': [38.77257, -9.131373], '126': [38.772992, -9.131472],
  '141': [38.77377, -9.131173], '142': [38.774324, -9.131215], '143': [38.77493, -9.131341], '144': [38.775521, -9.131537], '145': [38.776127, -9.13169],
  '146': [38.776596, -9.131912], '147': [38.776626, -9.13111], '200': [38.764774, -9.135869], '201': [38.76464, -9.136089], '202': [38.7646, -9.136349],
  '203': [38.764528, -9.136807], '204': [38.764421, -9.137043], '205': [38.764449, -9.137311], '206': [38.764377, -9.137767], '207': [38.764271, -9.137999],
  '208': [38.764298, -9.138272], '209': [38.764397, -9.138764], '221': [38.764635, -9.133361], '222': [38.764989, -9.13349], '223': [38.765342, -9.133619],
  '225': [38.766045, -9.133875], '231': [38.766188, -9.13186], '232': [38.766043, -9.132115], '233': [38.766095, -9.132424], '301': [38.767199, -9.139455],
  '302': [38.767594, -9.139575], '401': [38.767376, -9.139188], '402': [38.767828, -9.139298], '403': [38.768209, -9.139539], '404': [38.768376, -9.139583],
  '405': [38.768585, -9.139639], '411': [38.767644, -9.136836], '412': [38.767855, -9.136718], '413': [38.768012, -9.136947], '414': [38.768428, -9.137073],
  '415': [38.768636, -9.13698], '416': [38.768814, -9.13704], '421': [38.769246, -9.137315], '422': [38.769446, -9.13716], '423': [38.769598, -9.137407],
  '424': [38.769953, -9.1375], '425': [38.770158, -9.137421], '426': [38.770322, -9.137596], '501': [38.767766, -9.135817], '502': [38.768229, -9.135967],
  '503': [38.768793, -9.136113], '504': [38.769445, -9.136204], '600': [38.771271, -9.135479], '601': [38.771208, -9.135899], '602': [38.772284, -9.135784],
  '603': [38.771138, -9.136359], '605': [38.772146, -9.136598], '606': [38.770998, -9.137283], '607': [38.770929, -9.137737], '608': [38.772008, -9.137411],
  '609': [38.770861, -9.138183], '701': [38.777993, -9.132524], '702': [38.77834, -9.132587], '703': [38.778662, -9.132732], '704': [38.778948, -9.133057],
  '705': [38.77878, -9.13195], '706': [38.778418, -9.131719], '801': [38.779438, -9.129926], '802': [38.779836, -9.129613], '803': [38.780275, -9.12926],
  '804': [38.780621, -9.128864], '805': [38.780915, -9.128601], '806': [38.781219, -9.128379],
};

// Só nas Chegadas: mapa pequeno com a posição real do avião. A posição vem dos recetores ADS-B
// (adsb.fi e adsb.lol) através da função em radar/api/posicao.js. Devolve a função que o desliga.
const RADAR_API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/api/posicao' : 'https://qrcode-radar.vercel.app/api/posicao';
const LIS = { lat: 38.7742, lon: -9.1342 };
const RADAR_EVERY = 15 * 1000;
const SOURCE_URL = { 'adsb.fi': 'https://adsb.fi', 'adsb.lol': 'https://adsb.lol' };
function startRadar(box, reg, stand) {
  const $ = s => box.querySelector(s);
  const map = $('.radar-map'), planeEl = $('.radar-plane'), lisEl = $('.radar-lis'), text = $('.radar-text'), age = $('.radar-age'), source = $('.radar-source');
  let plane = null, stopped = false, timer = null, busy = false, askedAt = 0, offset = 0, me = null, watch = null;
  // O stand do voo: um alfinete no mapa, na cor da lista. Sem posição conhecida, uma nota por baixo do mapa
  const standEl = $('.radar-stand'), meEl = $('.radar-me'), pos = STAND_POS[stand], spot = pos && { lat: pos[0], lon: pos[1] };
  if (stand) {
    standEl.querySelector('b').textContent = stand;
    standEl.classList.add(standClass(stand) || 'stand-plain');
    if (!spot) { const note = $('.radar-note'); note.textContent = `Stand ${stand} ainda sem posição no mapa`; note.hidden = false; }
  }
  const nearLis = p => p && Math.hypot(metres(LIS, p).x, metres(LIS, p).y) < 4000;
  // Entre duas leituras o avião avança com a velocidade e o rumo reais, no máximo durante um minuto
  const place = () => {
    const secs = Math.max(0, Math.min(60, (Date.now() + offset - plane.at) / 1000));
    if (plane.ground || plane.track === null || !plane.speed) return plane;
    const far = plane.speed * secs / 3600 / 60, rad = plane.track * Math.PI / 180;
    return { lat: plane.lat + far * Math.cos(rad), lon: plane.lon + far * Math.sin(rad) / Math.cos(plane.lat * Math.PI / 180) };
  };
  const m = tileMap(map, $('.radar-tiles'), {
    maxZ: 17,
    onDraw: () => {
      m.put(lisEl, LIS);
      if (plane) m.put(planeEl, place());
      if (spot) { m.put(standEl, spot); standEl.hidden = false; }
      if (me) { m.put(meEl, me); meEl.hidden = false; }
    },
    onTakeOver: () => box.classList.add('manual'),
  });
  // Enquadra o avião e Lisboa; se estiver no aeroporto aproxima até se ver a placa
  const fit = p => {
    const w = map.clientWidth, h = map.clientHeight;
    const gap = z => { const a = m.project(p, z), b = m.project(LIS, z); return { x: Math.abs(a.x - b.x), y: Math.abs(a.y - b.y) }; };
    const atLis = Math.hypot(gap(15).x, gap(15).y) < 450; // a cerca de 3 km: é o próprio aeroporto
    let z = 15;
    if (!atLis) for (z = 13; z > 1 && (gap(z).x > w - 110 || gap(z).y > h - 90); z--);
    return { z, atLis };
  };
  // No aeroporto (ou sem sinal do avião) mostra o stand, o avião e a tua posição juntos, o mais perto possível
  const around = pts => {
    const w = map.clientWidth, h = map.clientHeight;
    let z = 17, a, b;
    for (; z > 13; z--) {
      const q = pts.map(p => m.project(p, z));
      a = { x: Math.min(...q.map(p => p.x)), y: Math.min(...q.map(p => p.y)) };
      b = { x: Math.max(...q.map(p => p.x)), y: Math.max(...q.map(p => p.y)) };
      if (b.x - a.x <= w - 110 && b.y - a.y <= h - 90) break;
    }
    return { z, a, b };
  };
  const frame = p => {
    const w = map.clientWidth, h = map.clientHeight, { z: zFit, atLis } = p ? fit(p) : { z: 8, atLis: false };
    const local = spot && (atLis || !p) ? [p, spot, nearLis(me) && me].filter(Boolean) : null;
    let z = zFit, a, b;
    if (local) ({ z, a, b } = around(local));
    else { a = m.project(p || LIS, z); b = atLis ? a : m.project(LIS, z); }
    m.view = { z, x: Math.round((a.x + b.x) / 2 - w / 2), y: Math.round((a.y + b.y) / 2 - h / 2), w, atLis: !!local || atLis, seen: !!p };
    m.render();
  };
  const since = secs => secs < 60 ? `há ${Math.round(secs)} s` : `há ${Math.floor(secs / 60)} min`;
  const draw = () => {
    if (!plane) return;
    const p = place(), q = m.onMap(p), want = fit(p), view = m.view;
    // Volta a enquadrar na primeira posição, quando o avião se aproxima do aeroporto ou quando chega à margem
    if (!m.manual && (!view.seen || want.atLis !== view.atLis || (!spot && want.z > view.z + 1) || view.w !== map.clientWidth || q.x < 26 || q.y < 26 || q.x > map.clientWidth - 26 || q.y > map.clientHeight - 40)) frame(p);
    m.put(planeEl, p);
    // Sem rumo conhecido mostra um ponto, para não apontar o avião para o lado errado
    planeEl.classList.toggle('dot', plane.track === null);
    planeEl.style.setProperty('--turn', `${plane.track || 0}deg`);
    const secs = Math.max(0, (Date.now() + offset - plane.at) / 1000), old = secs > 60;
    box.classList.toggle('old', old);
    age.textContent = old ? `Último sinal ${since(secs)}` : secs < 20 ? 'Agora' : since(secs);
  };
  const show = data => {
    // Só corrige um relógio realmente desacertado: a resposta pode vir da cache, com alguns segundos
    offset = data.now - Date.now();
    if (Math.abs(offset) < 60 * 1000) offset = 0;
    if (data.found) {
      plane = data;
      const whole = v => Math.round(v).toString().replace(/\B(?=(\d{3})+$)/g, '\u00a0');
      text.textContent = [plane.flight, plane.ground ? 'No solo' : plane.alt === null ? '' : `${whole(plane.alt)} ft`, plane.speed === null || (plane.ground && plane.speed < 3) ? '' : `${whole(plane.speed)} kt`].filter(Boolean).join('  ·  ');
      source.textContent = plane.source; source.href = SOURCE_URL[plane.source] || '#'; source.hidden = !SOURCE_URL[plane.source];
      box.dataset.state = 'on';
      draw();
    } else if (!plane) { box.dataset.state = 'none'; text.textContent = spot ? `Sem sinal do avião · a mostrar o stand ${stand}` : 'Sem sinal: sobre o mar ou desligado'; }
  };
  const ask = async () => {
    if (busy || stopped || document.hidden || confirmOpen || Date.now() - askedAt < RADAR_EVERY) return;
    busy = true; askedAt = Date.now();
    const abort = new AbortController(), limit = setTimeout(() => abort.abort(), 15 * 1000);
    try {
      const r = await fetch(`${RADAR_API}?reg=${encodeURIComponent(reg)}`, { signal: abort.signal });
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      if (!stopped) show(data);
    } catch {
      if (!stopped && !plane) { box.dataset.state = 'none'; text.textContent = 'Posição indisponível. A tentar de novo…'; }
    }
    clearTimeout(limit); busy = false;
  };
  $('.radar-auto').addEventListener('click', () => {
    m.manual = false; box.classList.remove('manual');
    frame(plane ? place() : null);
  });

  if (navigator.geolocation && navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then(r => {
    if (r.state !== 'granted' || stopped) return;
    let first = true;
    watch = navigator.geolocation.watchPosition(g => {
      me = { lat: g.coords.latitude, lon: g.coords.longitude };
      if (first && !m.manual && nearLis(me) && (!plane || m.view.atLis)) frame(plane ? place() : null); else m.render();
      first = false;
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
  }).catch(() => {});
  text.textContent = 'A localizar o avião…';
  frame(null);
  ask();
  timer = setInterval(() => { ask(); draw(); }, 1000);
  return () => { stopped = true; m.stop(); clearInterval(timer); if (watch !== null) navigator.geolocation.clearWatch(watch); };
}
const radarBox = `<div class="radar" data-state="wait">
  <div class="radar-map"><div class="radar-tiles"></div><span class="radar-lis"><i></i>LIS</span><span class="radar-stand" hidden><b></b></span><span class="radar-me park-me" hidden></span>
    <span class="radar-plane"><svg width="34" height="34" viewBox="3 1 20 20" aria-hidden="true"><path d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z"/></svg></span>
    <button type="button" class="radar-auto" aria-label="Voltar a mostrar o avião e Lisboa"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/><path d="M8 .8v2.6M8 12.6v2.6M.8 8h2.6M12.6 8h2.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Auto</button>
    <small class="radar-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> <a class="radar-source" target="_blank" rel="noopener" hidden></a></small></div>
  <p class="radar-info"><span class="radar-text" aria-live="polite"></span><span class="radar-age"></span></p>
  <p class="radar-note" hidden></p>
</div>`;

// Não se usa "inert" para bloquear a página por baixo dos avisos: no iPhone (Safari) uma zona que foi inert pode
// continuar a ignorar o primeiro toque depois de voltar ao normal (bug 259684 do WebKit). Os avisos cobrem o ecrã
// todo, por isso os toques já não passam; aqui só se esconde a página aos leitores de ecrã e se segura o foco.
function hideFromReaders(el, on) { if (on) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden'); }
document.addEventListener('focusin', e => {
  const top = confirmOpen ? [...document.querySelectorAll('.confirm .confirm-card')].pop() : closeTicket ? document.querySelector('.ticket-scrim:not(.done) .ticket') : null;
  if (top && !top.contains(e.target)) top.focus({ preventScroll: true });
});

let closeTicket = null;
function showTicket(f, tr) { // tr: o elemento que abriu o cartão (linha ou botão), que recebe o foco ao fechar
  if (closeTicket) return;
  if (IS_DEP) {
    selected = f;
    document.querySelectorAll('#tbody tr.selected').forEach(r => r.classList.remove('selected'));
    tr.classList.add('selected');
  }
  const page = document.querySelector('.container');
  const item = (name, value) => `<div><dt>${name}</dt><dd>${value || '–'}</dd></div>`;
  const stops = f.place.split(/\s+/).filter(Boolean); // voos com escala trazem mais de um código: "ACC TMS"
  const lis = '<strong>LIS</strong>', away = `<strong class="${stops.length > 1 ? 'multi' : ''}">${esc(stops.join(' · ')) || '–'}</strong>`;
  const cities = esc(stops.map(c => CITIES[c]).filter(Boolean).join(' · ')), radar = !IS_DEP && f.registration;
  const stand = String(f.stand || '').trim(), standCls = standClass(stand), late = delayMinutes(f);
  const standHtml = stand && `<span class="${standCls}"><span>${esc(stand)}</span></span>`;
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim';
  overlay.innerHTML = `<div class="ticket" role="dialog" aria-modal="true" aria-labelledby="ticketTitle" tabindex="-1">
    <div class="ticket-top">
      <div class="ticket-head"><h2 id="ticketTitle">${esc(f.fullFlight)}</h2><span class="remarks ${esc(f.remarks).replace(/[^A-Z]/gi, '')}">${esc(f.remarks) || 'SEM ESTADO'}</span></div>
      <button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <div class="ticket-route">${IS_DEP ? lis : away}<i></i><svg width="30" height="30" viewBox="3 1 20 20" aria-hidden="true"><path transform="rotate(90 13 11)" d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z" fill="currentColor"/></svg><i></i>${IS_DEP ? away : lis}</div>
      <div class="ticket-cities">${IS_DEP ? `<span>Lisboa</span><span>${cities}</span>` : `<span>${cities}</span><span>Lisboa</span>`}</div>
      ${radar ? radarBox : ''}
      <dl>${IS_DEP ? item('STD', esc(f.std)) + item('ETD', esc(f.etd)) + item('ATD', esc(f.atd)) : item('STA', esc(f.sta)) + item('ETA', esc(f.eta)) + item('ATA', esc(f.ata))}</dl>
      ${late ? `<p class="ticket-late">${delayText(late)}</p>` : ''}
    </div>
    <div class="ticket-stub">
      ${IS_DEP ? `<dl class="ticket-dep">${item('Gate', esc(f.gate))}${item('Stand', standHtml)}</dl>
      <dl class="ticket-reg ticket-dep-reg">${item('Matrícula', esc(f.registration))}</dl>` : `<dl class="ticket-reg ticket-arr">${item('Matrícula', esc(f.registration))}${item('Stand', standHtml)}</dl>`}
      <p class="ticket-type${IS_DEP ? ' ticket-dep-type' : ''}">${esc(AIRCRAFT[f.eqt] || f.eqt)}</p>
      ${radarLinks(f)}
    </div>
  </div>`;
  const onKey = e => { if (e.key === 'Escape' && !confirmOpen) closeTicket(); };
  let stopRadar = () => {};
  closeTicket = () => {
    closeTicket = null;
    stopRadar();
    document.removeEventListener('keydown', onKey);
    hideFromReaders(page, false);
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (tr.isConnected) tr.focus({ preventScroll: true });
  };
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  overlay.querySelector('.ticket').focus({ preventScroll: true });
  if (radar) stopRadar = startRadar(overlay.querySelector('.radar'), f.registration, stand);
}

// Zonas seguras para estacionar veículos grandes. Cada zona é um círculo (centro lat/lon e raio r em metros) ou uma área
// com os cantos em pts: [[lat, lon], ...]. note é opcional, por exemplo "Autocarros, máx. 2".
const PARK_ZONES = [
  { name: 'Stand 600', lat: 38.771578, lon: -9.135532, r: 12.5 },
  { name: 'Stand 601', lat: 38.771510, lon: -9.135996, r: 12.5 },
  { name: 'Stand 603', lat: 38.771451, lon: -9.136438, r: 12.5 },
  { name: 'Stand 604', lat: 38.771434, lon: -9.136919, r: 12.5 },
  { name: 'Stand 605', lat: 38.771193, lon: -9.137111, r: 12.5 },
  { name: 'Stand 606', lat: 38.771361, lon: -9.137373, r: 12.5 },
  { name: 'Stand 607', lat: 38.771285, lon: -9.137828, r: 12.5 },
  { name: 'Stand 608', lat: 38.771003, lon: -9.137990, r: 12.5 },
  { name: 'Stand 609', lat: 38.771209, lon: -9.138279, r: 12.5 },
];
const PARK_WEAK_GPS = 40; // com uma margem de erro maior do que esta (metros) não se diz se está dentro ou fora
// Posição de b em metros a partir de a (x para leste, y para norte); chega para distâncias dentro do aeroporto
const metres = (a, b) => ({ x: (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), y: (b.lat - a.lat) * 110574 });
const zoneCorners = z => z.pts ? z.pts.map(([lat, lon]) => ({ lat, lon })) : null;
const zoneCentre = z => {
  const c = zoneCorners(z);
  return c ? { lat: c.reduce((t, p) => t + p.lat, 0) / c.length, lon: c.reduce((t, p) => t + p.lon, 0) / c.length } : z;
};
// Distância à margem da zona, em metros: negativa quando p está lá dentro
function zoneEdge(z, p) {
  const c = zoneCorners(z);
  if (!c) { const d = metres(z, p); return Math.hypot(d.x, d.y) - z.r; }
  const q = c.map(k => metres(p, k)); // p na origem
  let inside = false, best = Infinity;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const a = q[i], b = q[j];
    if ((a.y > 0) !== (b.y > 0) && a.x - a.y * (b.x - a.x) / (b.y - a.y) > 0) inside = !inside;
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  return inside ? -best : best;
}
// Pontos que a zona ocupa, para a enquadrar no mapa
function zoneBounds(z) {
  const c = zoneCorners(z);
  if (c) return c;
  const dLat = z.r / 110574, dLon = z.r / (111320 * Math.cos(z.lat * Math.PI / 180));
  return [{ lat: z.lat - dLat, lon: z.lon - dLon }, { lat: z.lat + dLat, lon: z.lon + dLon }];
}
const farText = d => d < 1000 ? `${Math.max(1, Math.round(d))} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`;

function showPark(opener) {
  if (closeTicket) return;
  const page = document.querySelector('.container');
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim';
  overlay.innerHTML = `<div class="ticket park" role="dialog" aria-modal="true" aria-labelledby="parkTitle" tabindex="-1">
    <div class="park-card">
      <div class="ticket-head"><h2 id="parkTitle">Estacionar</h2></div>
      <button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <p class="park-sub">Zonas seguras para veículos grandes</p>
      <div class="park-state" data-state="wait" role="status">
        <span class="park-badge" aria-hidden="true"></span>
        <span class="park-words"><strong class="park-title">A procurar a tua posição…</strong><span class="park-detail">Permite a localização se o Safari perguntar.</span></span>
      </div>
      <div class="radar park-radar">
        <div class="radar-map park-map"><div class="radar-tiles"></div><svg class="park-layer" aria-hidden="true"></svg><div class="park-labels" aria-hidden="true"></div><span class="park-me" hidden></span>
          <button type="button" class="radar-auto" aria-label="Voltar a enquadrar"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/><path d="M8 .8v2.6M8 12.6v2.6M.8 8h2.6M12.6 8h2.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Auto</button>
          <small class="radar-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small></div>
      </div>
      <p class="park-legend"><span class="park-key zone"></span>Zona segura<span class="park-key me"></span>Tu</p>
    </div>
  </div>`;
  const $ = s => overlay.querySelector(s);
  const box = $('.park-radar'), map = $('.park-map'), layer = $('.park-layer'), labels = $('.park-labels'), meEl = $('.park-me'), state = $('.park-state');
  const NS = 'http://www.w3.org/2000/svg';
  let me = null, nearest = null, inZone = null, watch = null;
  const m = tileMap(map, $('.radar-tiles'), {
    maxZ: 20,
    onTakeOver: () => box.classList.add('manual'),
    onDraw: () => {
      const w = map.clientWidth, h = map.clientHeight, showNames = m.view.z >= 16, taken = [];
      layer.setAttribute('viewBox', `0 0 ${w} ${h}`);
      layer.replaceChildren();
      labels.replaceChildren();
      const shape = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); layer.append(el); return el; };
      PARK_ZONES.forEach(z => {
        const cls = `park-zone${z === inZone ? ' here' : ''}`, c = zoneCorners(z);
        if (c) shape('polygon', { class: cls, points: c.map(p => { const q = m.onMap(p); return `${q.x},${q.y}`; }).join(' ') });
        else { const q = m.onMap(z); shape('circle', { class: cls, cx: q.x, cy: q.y, r: Math.max(4, z.r / m.mpp(z.lat)) }); }
        // O nome fica por cima da zona, para o ponto azul não o tapar
        if (showNames) {
          const tag = document.createElement('span'), q = m.onMap(zoneCentre(z));
          const top = c ? Math.min(...c.map(p => m.onMap(p).y)) : q.y - z.r / m.mpp(z.lat);
          // Nomes que se sobrepõem a outro já escrito ficam de fora (ao afastar o mapa, as zonas ficam juntas)
          const area = { x: q.x - 40, y: top - 22, w: 80, h: 20 };
          if (taken.some(t => Math.abs(t.x - area.x) < area.w && Math.abs(t.y - area.y) < area.h)) return;
          taken.push(area);
          tag.textContent = z.name; tag.style.left = `${q.x}px`; tag.style.top = `${top - 4}px`; labels.append(tag);
        }
      });
      if (me) {
        shape('circle', { class: 'park-acc', ...(q => ({ cx: q.x, cy: q.y }))(m.onMap(me)), r: me.acc / m.mpp(me.lat) });
        m.put(meEl, me);
      }
    },
  });
  // Enquadra a tua posição e a zona mais perto; sem posição, todas as zonas
  const frame = () => {
    const w = map.clientWidth, h = map.clientHeight, pad = 46;
    const pts = me && nearest ? [me, ...zoneBounds(nearest.z)] : PARK_ZONES.flatMap(zoneBounds);
    let z = 19, a, b;
    for (; z > 3; z--) {
      const q = pts.map(p => m.project(p, z));
      a = { x: Math.min(...q.map(p => p.x)), y: Math.min(...q.map(p => p.y)) };
      b = { x: Math.max(...q.map(p => p.x)), y: Math.max(...q.map(p => p.y)) };
      if (b.x - a.x <= w - 2 * pad && b.y - a.y <= h - 2 * pad) break;
    }
    m.view = { z, x: Math.round((a.x + b.x) / 2 - w / 2), y: Math.round((a.y + b.y) / 2 - h / 2) };
    m.render();
  };
  const say = (kind, title, detail) => {
    state.dataset.state = kind;
    $('.park-title').textContent = title;
    $('.park-detail').textContent = detail;
  };
  const update = () => {
    const before = nearest && nearest.z;
    nearest = PARK_ZONES.map(z => ({ z, d: zoneEdge(z, me) })).sort((a, b) => a.d - b.d)[0];
    const acc = Math.round(me.acc), gps = `GPS ±${acc} m`;
    inZone = null;
    if (me.acc > PARK_WEAK_GPS) say('weak', `GPS pouco preciso (±${acc} m)`, 'Espera uns segundos ao ar livre, longe de edifícios.');
    else if (nearest.d <= 0) { inZone = nearest.z; say('in', 'Zona segura: podes estacionar aqui', [nearest.z.name, nearest.z.note, gps].filter(Boolean).join(' · ')); }
    else if (nearest.d <= me.acc) say('near', `Mesmo ao lado de ${nearest.z.name}`, `A ${farText(nearest.d)} da zona · ${gps}. Confirma no local.`);
    else say('out', 'Fora de zona segura', `Mais perto: ${nearest.z.name}, a ${farText(nearest.d)}`);
    meEl.hidden = false;
    const q = m.onMap(me);
    if (!m.manual && (!m.seen || before !== nearest.z || q.x < 30 || q.y < 30 || q.x > map.clientWidth - 30 || q.y > map.clientHeight - 30)) { m.seen = true; frame(); }
    else m.render();
  };
  if (!navigator.geolocation) say('off', 'Sem localização', 'Este browser não dá a posição. As zonas estão no mapa.');
  else watch = navigator.geolocation.watchPosition(
    pos => { me = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy || 999 }; update(); },
    err => {
      if (err.code === 1) say('off', 'Localização desligada', 'Para veres se estás numa zona segura, permite a localização ao Safari (Definições › Privacidade › Localização).');
      else if (!me) say('wait', 'Ainda sem posição GPS', 'A tentar de novo…');
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
  );
  $('.radar-auto').addEventListener('click', () => { m.manual = false; box.classList.remove('manual'); frame(); });

  const onKey = e => { if (e.key === 'Escape' && !confirmOpen) closeTicket(); };
  closeTicket = () => {
    closeTicket = null;
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    m.stop();
    document.removeEventListener('keydown', onKey);
    hideFromReaders(page, false);
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (opener.isConnected) opener.focus({ preventScroll: true });
  };
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  $('.ticket').focus({ preventScroll: true });
  frame();
}

// Chegadas: antes de abrir o QR code, um mapa com o stand do voo e a tua posição diz se já estás no stand certo.
// É só um aviso: "Continuar" funciona sempre (o GPS pode falhar junto aos edifícios e há stands sem posição).
const STAND_NEAR = 80; // metros à volta do ponto do stand (nariz do avião) que contam como "no stand"
function showStandCheck(f, tr) {
  if (closeTicket) return;
  const page = document.querySelector('.container');
  const stand = String(f.stand || '').trim(), pos = STAND_POS[stand], spot = pos && { lat: pos[0], lon: pos[1] };
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim';
  overlay.innerHTML = `<div class="ticket park check" role="dialog" aria-modal="true" aria-labelledby="checkTitle" tabindex="-1">
    <div class="park-card">
      <div class="ticket-head"><h2 id="checkTitle">${esc(f.fullFlight)}</h2><span class="check-reg">${esc([f.registration, f.place].filter(Boolean).join(' · '))}</span></div>
      <button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <p class="park-sub">${stand ? `Confirma que estás no stand <strong>${esc(stand)}</strong>` : 'Voo sem stand atribuído'}</p>
      <div class="park-state" data-state="wait" role="status">
        <span class="park-badge" aria-hidden="true"></span>
        <span class="park-words"><strong class="park-title">A procurar a tua posição…</strong><span class="park-detail">Permite a localização se o Safari perguntar.</span></span>
      </div>
      <div class="radar park-radar">
        <div class="radar-map park-map check-map"><div class="radar-tiles"></div><svg class="park-layer" aria-hidden="true"></svg>
          <span class="radar-stand" hidden><b></b></span><span class="park-me" hidden></span>
          <button type="button" class="radar-auto" aria-label="Voltar a enquadrar"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/><path d="M8 .8v2.6M8 12.6v2.6M.8 8h2.6M12.6 8h2.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Auto</button>
          <small class="radar-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small></div>
      </div>
      <button type="button" class="check-go">Continuar para o QR code</button>
    </div>
  </div>`;
  const $ = s => overlay.querySelector(s);
  const box = $('.park-radar'), map = $('.check-map'), layer = $('.park-layer'), meEl = $('.park-me'), standEl = $('.radar-stand'), state = $('.park-state'), go = $('.check-go');
  const NS = 'http://www.w3.org/2000/svg';
  if (stand) { standEl.querySelector('b').textContent = stand; standEl.classList.add(standClass(stand) || 'stand-plain'); }
  let me = null, watch = null;
  const m = tileMap(map, $('.radar-tiles'), {
    maxZ: 19,
    onTakeOver: () => box.classList.add('manual'),
    onDraw: () => {
      layer.setAttribute('viewBox', `0 0 ${map.clientWidth} ${map.clientHeight}`);
      layer.replaceChildren();
      const shape = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); layer.append(el); };
      if (spot) {
        const q = m.onMap(spot);
        shape('circle', { class: 'check-area', cx: q.x, cy: q.y, r: STAND_NEAR / m.mpp(spot.lat) });
        m.put(standEl, spot); standEl.hidden = false;
      }
      if (me) {
        const q = m.onMap(me);
        shape('circle', { class: 'park-acc', cx: q.x, cy: q.y, r: me.acc / m.mpp(me.lat) });
        m.put(meEl, me); meEl.hidden = false;
      }
    },
  });
  // Enquadra o stand e a tua posição (se estiveres no aeroporto); sem stand conhecido, o aeroporto
  const frame = () => {
    const w = map.clientWidth, h = map.clientHeight, near = me && spot && Math.hypot(metres(spot, me).x, metres(spot, me).y) < 4000;
    const pts = [spot, near && me, !spot && me].filter(Boolean);
    if (!pts.length) pts.push(LIS);
    const r = spot ? STAND_NEAR / 110574 : 0;
    if (spot) pts.push({ lat: spot.lat + r, lon: spot.lon }, { lat: spot.lat - r, lon: spot.lon });
    let z = pts.length > 1 ? 18 : 15, a, b;
    for (; z > 12; z--) {
      const q = pts.map(p => m.project(p, z));
      a = { x: Math.min(...q.map(p => p.x)), y: Math.min(...q.map(p => p.y)) };
      b = { x: Math.max(...q.map(p => p.x)), y: Math.max(...q.map(p => p.y)) };
      if (b.x - a.x <= w - 70 && b.y - a.y <= h - 80) break;
    }
    m.view = { z, x: Math.round((a.x + b.x) / 2 - w / 2), y: Math.round((a.y + b.y) / 2 - h / 2) };
    m.render();
  };
  // ok: estás no stand (botão verde); away: aviso e "Continuar mesmo assim"; o resto: botão normal
  const say = (kind, title, detail, button) => {
    state.dataset.state = kind === 'away' ? 'near' : kind;
    $('.park-title').textContent = title;
    $('.park-detail').textContent = detail;
    go.dataset.kind = button;
    go.textContent = button === 'anyway' ? 'Continuar mesmo assim' : 'Continuar para o QR code';
  };
  const update = () => {
    if (!spot) return;
    const d = Math.hypot(metres(spot, me).x, metres(spot, me).y), acc = Math.round(me.acc), gps = `GPS ±${acc} m`;
    if (me.acc > PARK_WEAK_GPS) say('weak', `GPS pouco preciso (±${acc} m)`, 'Ainda não dá para confirmar o stand. Espera uns segundos ao ar livre.', 'anyway');
    else if (d <= STAND_NEAR) say('in', `Estás no stand ${stand}`, `A ${farText(d)} do stand · ${gps}`, 'ok');
    else say('away', `Ainda não estás no stand ${stand}`, `Estás a ${farText(d)} · ${gps}. Confirma o stand antes de continuar.`, 'anyway');
  };
  if (!stand) say('off', 'Sem stand para confirmar', 'O FLIC ainda não tem stand para este voo.', 'plain');
  else if (!spot) say('off', `Stand ${stand} ainda sem posição no mapa`, 'Não dá para confirmar aqui. Confirma o stand no local.', 'plain');
  if (!navigator.geolocation) { if (spot) say('off', 'Sem localização', 'Este browser não dá a posição. Confirma o stand no local.', 'plain'); }
  else watch = navigator.geolocation.watchPosition(g => {
    const first = !me;
    me = { lat: g.coords.latitude, lon: g.coords.longitude, acc: g.coords.accuracy || 999 };
    update();
    const q = m.onMap(me);
    if (!m.manual && (first || q.x < 24 || q.y < 24 || q.x > map.clientWidth - 24 || q.y > map.clientHeight - 24)) frame(); else m.render();
  }, err => {
    if (!spot) return;
    if (err.code === 1) say('off', 'Localização desligada', 'Para confirmar o stand, permite a localização ao Safari (Definições › Privacidade › Localização).', 'plain');
    else if (!me) say('wait', 'Ainda sem posição GPS', 'A tentar de novo…', 'plain');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  $('.radar-auto').addEventListener('click', () => { m.manual = false; box.classList.remove('manual'); frame(); });

  const onKey = e => { if (e.key === 'Escape' && !confirmOpen) closeTicket(); };
  closeTicket = () => {
    closeTicket = null;
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    m.stop();
    document.removeEventListener('keydown', onKey);
    hideFromReaders(page, false);
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (tr && tr.isConnected) tr.focus({ preventScroll: true });
  };
  // Continuar: copia e abre o QR code no próprio toque, como antes (o Safari só deixa fazê-lo durante um toque)
  go.addEventListener('click', () => { closeTicket(); selectFlight(f, tr); });
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  $('.ticket').focus({ preventScroll: true });
  frame();
}

// Aviso "Confirma a matrícula do AVIÃO antes de escolher o voo": aparece sempre que se abre o link e sempre que se volta à página
// depois de ela ficar em segundo plano. Só não aparece ao trocar entre Chegadas e Partidas.
const SWITCH_KEY = 'trocaPagina', PENDING_KEY = 'matriculaPorConfirmar';
let confirmOpen = false, switchingAt = 0;
function tabGet(key) { try { return sessionStorage.getItem(key); } catch { return null; } }
function tabSet(key, value) { try { value ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key); } catch { /* sem armazenamento: o aviso aparece sempre */ } }

function showConfirm() {
  if (confirmOpen) return;
  confirmOpen = true;
  tabSet(PENDING_KEY, '1');
  document.querySelectorAll('.confirm').forEach(old => old.remove());
  const page = document.querySelector('.container');
  // Um cartão de embarque aberto fica por baixo, bloqueado, e volta depois de confirmar
  const ticket = document.querySelector('.ticket-scrim:not(.done)');
  if (ticket) hideFromReaders(ticket, true);
  const overlay = document.createElement('div');
  overlay.className = 'confirm';
  overlay.innerHTML = `<div class="confirm-card" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" tabindex="-1">
    <div class="confirm-icon"><svg width="42" height="42" viewBox="3 1 20 20" aria-hidden="true"><path transform="rotate(45 13 11)" d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z" fill="currentColor"/></svg></div>
    <h2 class="confirm-title" id="confirmTitle">Confirma a matrícula do <strong>AVIÃO</strong> antes de escolher o voo</h2>
    <div class="slide">
      <div class="slide-fill"></div>
      <span class="slide-label" aria-hidden="true">Desliza para confirmar</span>
      <button type="button" class="slide-knob" aria-label="Confirmar matrícula">
        <svg class="go-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6-6 6M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg class="ok-icon" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
  </div>`;
  const slide = overlay.querySelector('.slide'), knob = overlay.querySelector('.slide-knob');
  const fill = overlay.querySelector('.slide-fill'), label = overlay.querySelector('.slide-label');
  let pointer = null, startX = 0, pos = 0, done = false;
  const range = () => slide.clientWidth - 60;
  const move = x => {
    pos = Math.max(0, Math.min(range(), x));
    knob.style.transform = `translateX(${pos}px)`;
    fill.style.width = `${60 + pos}px`;
    label.style.opacity = Math.max(0, 1 - pos / (range() * .6));
  };
  const release = () => { pointer = null; slide.classList.add('settle'); move(0); };
  const confirm = () => {
    if (done) return;
    done = true; pointer = null;
    slide.classList.add('settle', 'ok');
    move(range());
    confirmOpen = false;
    tabSet(PENDING_KEY, '');
    // A página fica logo utilizável: o aviso continua visível com o visto e desvanece, mas já não apanha toques.
    // Antes bloqueava durante 0,4 s e o primeiro toque (por exemplo em "Partidas") perdia-se.
    overlay.style.pointerEvents = 'none';
    hideFromReaders(page, !!closeTicket);
    if (ticket) { hideFromReaders(ticket, false); ticket.querySelector('.ticket').focus({ preventScroll: true }); }
    // O clique que o próprio gesto de deslizar gera não pode cair na linha que está por baixo da barra
    const bar = slide.getBoundingClientRect(), until = Date.now() + 600;
    const guard = e => {
      if (Date.now() > until) return document.removeEventListener('click', guard, true);
      if (e.detail && e.clientX >= bar.left - 24 && e.clientX <= bar.right + 24 && e.clientY >= bar.top - 24 && e.clientY <= bar.bottom + 24) { e.preventDefault(); e.stopPropagation(); }
    };
    document.addEventListener('click', guard, true);
    setTimeout(() => document.removeEventListener('click', guard, true), 650);
    setTimeout(() => overlay.classList.add('done'), 420);
    setTimeout(() => overlay.remove(), 760);
  };
  knob.addEventListener('pointerdown', e => {
    if (done || pointer !== null) return;
    pointer = e.pointerId; startX = e.clientX - pos;
    slide.classList.remove('settle');
    knob.setPointerCapture(pointer);
  });
  knob.addEventListener('pointermove', e => { if (e.pointerId === pointer) move(e.clientX - startX); });
  knob.addEventListener('pointerup', e => { if (e.pointerId === pointer) pos >= range() * .9 ? confirm() : release(); });
  knob.addEventListener('pointercancel', e => { if (e.pointerId === pointer) release(); });
  // Teclado e leitores de ecrã: um toque normal (detail > 0) não confirma
  knob.addEventListener('click', e => { if (e.detail === 0) confirm(); });
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  overlay.querySelector('.confirm-card').focus({ preventScroll: true });
}

const isSwitching = () => Date.now() - switchingAt < 10 * 1000;
document.querySelector('.nav-link').addEventListener('click', e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  switchingAt = Date.now();
  tabSet(SWITCH_KEY, switchingAt);
});
// Mostra logo ao sair, para o aviso já lá estar quando se volta
document.addEventListener('visibilitychange', () => { if (document.hidden && !isSwitching()) showConfirm(); });
// Botão "voltar" do browser entre as duas páginas: só aparece se ficou por confirmar
window.addEventListener('pageshow', e => { if (e.persisted) { switchingAt = 0; if (tabGet(PENDING_KEY)) showConfirm(); } });

const switched = Date.now() - (Number(tabGet(SWITCH_KEY)) || 0) < 60 * 1000;
tabSet(SWITCH_KEY, '');
if (!switched || tabGet(PENDING_KEY)) showConfirm();

document.getElementById('parkBtn').addEventListener('click', e => showPark(e.currentTarget));
if (!IS_DEP) {
  document.getElementById('mapBtn').addEventListener('click', e => { if (tracked) showTicket(tracked, e.currentTarget); });
  try { selected = JSON.parse(tabGet(COPIED_KEY)); setTracked(JSON.parse(tabGet(TRACKED_KEY))); } catch { /* sem voo guardado */ }
}
