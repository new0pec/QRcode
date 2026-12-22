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
// Chegadas: o interruptor ao lado da pesquisa deixa gerar o QR code fora do stand (desligado sempre que a página abre)
let offStandOK = false;

function applyTheme() {
  const h = new Date().getHours(), day = h >= 7 && h < 19;
  document.documentElement.dataset.theme = day ? 'day' : 'night';
  document.querySelector('meta[name=theme-color]').content = day ? '#FFD200' : '#202020';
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

// A lista atualiza-se sozinha: de 2 em 2 minutos com a página à vista, ao voltar a ela, e mais cedo se a última leitura falhou
const REFRESH_EVERY = 2 * 60 * 1000, REFRESH_RETRY = 30 * 1000;
let loading = false, failing = false, lastTry = 0, lastRead = null;
function refreshIfDue(every) {
  if (loading || document.hidden || closeTicket) return; // com um cartão aberto espera, para não mexer na lista por baixo
  if (Date.now() - lastTry >= (failing ? REFRESH_RETRY : every)) loadFlights();
}
async function loadFlights() {
  if (loading) return;
  loading = true; lastTry = Date.now();
  const tbody = document.getElementById('tbody');
  if (!allFlights.length && !failing) tbody.innerHTML = `<tr><td colspan="${COLS}" class="loading">A ler o FLIC…</td></tr>`;
  try {
    const response = await fetch(PROXY + PAGE.url, { signal: AbortSignal.timeout(25000) });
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
    failing = false; lastRead = now;
  } catch (err) {
    // Avisa só na primeira falha seguida, com a hora dos dados que estão no ecrã
    if (lastRead) { if (!failing) showToast('Não foi possível atualizar. A mostrar os dados das ' + lastRead.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }) + '.', true); }
    else tbody.innerHTML = `<tr><td colspan="${COLS}" class="no-results">Não foi possível ler o FLIC (${esc(err.message)}).<br>A tentar de novo daqui a pouco…</td></tr>`;
    failing = true;
  } finally {
    loading = false;
  }
}

function standClass(stand) { return HIDDEN_STANDS.includes(stand) ? 'stand-red' : GREEN_STANDS.includes(stand) ? 'stand-green' : ''; }

function standCell(f) {
  const stand = String(f.stand || '').trim(), cls = standClass(stand);
  return `<td class="stand ${cls}">${stand ? `<span>${esc(stand)}</span>` : ''}</td>`;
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
document.getElementById('filterToggle').addEventListener('change', e => {
  const sw = e.target;
  if (IS_DEP) { filterActive = sw.checked; doSearch(); return; }
  if (!sw.checked) { offStandOK = false; showToast('QR code só no stand'); return; }
  // Ligar pede o PIN da pausa; o interruptor só fica ligado se o servidor o aceitar
  sw.checked = false;
  showBreakPin(sw, () => { sw.checked = true; offStandOK = true; showToast('QR code na zona da pausa: permitido'); });
});
loadFlights();
setInterval(() => refreshIfDue(REFRESH_EVERY), 5000);
document.addEventListener('visibilitychange', () => refreshIfDue(REFRESH_RETRY));
window.addEventListener('pageshow', () => refreshIfDue(REFRESH_RETRY));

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
const awareUrl = f => { const reg = String(f.registration || '').replace(/[^A-Z0-9]/gi, '').toUpperCase(); return reg && `https://www.flightaware.com/live/flight/${reg}`; };
function radarLinks(f) {
  const url = awareUrl(f);
  return url ? `<div class="ticket-links"><a class="ticket-aware" href="${url}" target="_blank" rel="noopener noreferrer">Ver no FlightAware</a></div>` : '';
}

// Mapa de mosaicos do OpenStreetMap com gestos: um dedo arrasta, dois dedos aproximam ou afastam, a roda do rato faz zoom.
// Usado pelo radar das Chegadas e pelo mapa de confirmar o stand. view = { z, x, y } (z pode ter casas decimais).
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

// Posição de cada stand. Os stands marcados à mão no Google Maps usam esse ponto; os restantes usam o centro do avião,
// 20 m para trás da paragem do nariz na linha de entrada do stand no OpenStreetMap (© contribuidores do OpenStreetMap, ODbL).
// Os que faltam aparecem no cartão como "ainda sem posição no mapa".
const STAND_POS = {
  '102': [38.765242, -9.132274], '103': [38.765322, -9.131802], '104': [38.766421, -9.129828], '105': [38.766787, -9.129930], '106': [38.767165, -9.130001],
  '107': [38.767597, -9.130182], '108': [38.767856, -9.130493], '114': [38.768938, -9.130401], '115': [38.769400, -9.130507], '116': [38.769854, -9.130617],
  '117': [38.770305, -9.130731], '122': [38.771188, -9.130982], '123': [38.771634, -9.131118], '124': [38.772100, -9.131230], '125': [38.772579, -9.131364],
  '126': [38.772962, -9.131612], '141': [38.773770, -9.131223], '142': [38.774331, -9.131214], '143': [38.774940, -9.131419], '144': [38.775532, -9.131569],
  '145': [38.776142, -9.131723], '146': [38.776626, -9.131917], '147': [38.776694, -9.131123], '200': [38.764951, -9.135916], '201': [38.764817, -9.136137],
  '202': [38.764777, -9.136396], '203': [38.764705, -9.136854], '204': [38.764598, -9.137090], '205': [38.764626, -9.137359], '206': [38.764554, -9.137813],
  '207': [38.764448, -9.138046], '208': [38.764475, -9.138318], '209': [38.764574, -9.138812], '221': [38.764587, -9.133625], '222': [38.764936, -9.133783],
  '223': [38.765285, -9.133905], '224': [38.765635, -9.134031], '225': [38.765992, -9.134124], '231': [38.766365, -9.131907], '232': [38.766220, -9.132162],
  '233': [38.766272, -9.132471], '301': [38.767165, -9.139710], '302': [38.767565, -9.139822], '401': [38.767430, -9.138942], '402': [38.767880, -9.139062],
  '403': [38.768245, -9.139346], '404': [38.768419, -9.139446], '405': [38.768642, -9.139397], '411': [38.767621, -9.137037], '412': [38.767801, -9.137085],
  '413': [38.767977, -9.137158], '414': [38.768391, -9.137306], '415': [38.768585, -9.137324], '416': [38.768767, -9.137411], '421': [38.769232, -9.137490],
  '422': [38.769396, -9.137503], '423': [38.769569, -9.137610], '424': [38.769942, -9.137651], '425': [38.770127, -9.137707], '426': [38.770310, -9.137717],
  '501': [38.767805, -9.135663], '502': [38.768274, -9.135761], '503': [38.768848, -9.135897], '504': [38.769474, -9.136067], '505': [38.770120, -9.136251],
  '506': [38.770685, -9.136399], '600': [38.771579, -9.135531], '601': [38.771486, -9.135974], '602': [38.771302, -9.136080], '603': [38.771439, -9.136435],
  '604': [38.771404, -9.136912], '605': [38.771093, -9.137065], '606': [38.771297, -9.137360], '607': [38.771251, -9.137806], '608': [38.770907, -9.138014],
  '609': [38.771034, -9.138240], '701': [38.777983, -9.132718], '702': [38.778306, -9.132812], '703': [38.778637, -9.132897], '704': [38.778964, -9.132988],
  '705': [38.778624, -9.132066], '706': [38.778245, -9.131786], '801': [38.779299, -9.129778], '802': [38.779736, -9.129421], '803': [38.780176, -9.129067],
  '804': [38.780523, -9.128670], '805': [38.780816, -9.128408], '806': [38.781122, -9.128184]
};

// Só nas Chegadas: mapa pequeno com a posição real do avião. A posição vem dos recetores ADS-B
// (adsb.fi e adsb.lol) através da função em radar/api/posicao.js. Devolve a função que o desliga.
const RADAR_API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/api/posicao' : 'https://qrcode-radar.vercel.app/api/posicao';
const LIS = { lat: 38.7742, lon: -9.1342 };
const RADAR_EVERY = 15 * 1000;
const SOURCE_URL = { 'adsb.fi': 'https://adsb.fi', 'adsb.lol': 'https://adsb.lol' };
// half: metade de baixo do cartão das Chegadas; o stand já está no mapa de cima, por isso sem sinal mostra a região de Lisboa
function startRadar(box, reg, stand, half = false) {
  const $ = s => box.querySelector(s);
  const map = $('.radar-map'), planeEl = $('.radar-plane'), lisEl = $('.radar-lis'), text = $('.radar-text'), age = $('.radar-age'), source = $('.radar-source');
  let plane = null, stopped = false, timer = null, busy = false, askedAt = 0, offset = 0, me = null, watch = null;
  // O stand do voo: um alfinete no mapa, na cor da lista. Sem posição conhecida, uma nota por baixo do mapa
  const standEl = $('.radar-stand'), meEl = $('.radar-me'), pos = STAND_POS[stand], spot = pos && { lat: pos[0], lon: pos[1] };
  if (stand) {
    standEl.querySelector('b').textContent = stand;
    standEl.classList.add(standClass(stand) || 'stand-plain');
    if (!spot && !half) { const note = $('.radar-note'); note.textContent = `Stand ${stand} ainda sem posição no mapa`; note.hidden = false; }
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
      if (spot) { m.put(standEl, spot); standEl.hidden = half && !m.view.atLis; }
      if (half) lisEl.style.display = spot && m.view.atLis ? 'none' : ''; // um só alfinete: o stand no aeroporto, LIS ao longe
      if (me) { m.put(meEl, me); meEl.hidden = false; }
    },
    onTakeOver: () => box.classList.add('manual'),
  });
  const edge = h => Math.min(90, h * .5); // num mapa baixo a margem encolhe, para não afastar demais
  // Enquadra o avião e Lisboa; se estiver no aeroporto aproxima até se ver a placa
  const fit = p => {
    const w = map.clientWidth, h = map.clientHeight;
    const gap = z => { const a = m.project(p, z), b = m.project(LIS, z); return { x: Math.abs(a.x - b.x), y: Math.abs(a.y - b.y) }; };
    const atLis = Math.hypot(gap(15).x, gap(15).y) < 450; // a cerca de 3 km: é o próprio aeroporto
    let z = 15;
    if (!atLis) for (z = 13; z > 1 && (gap(z).x > w - 110 || gap(z).y > h - edge(h)); z--);
    return { z, atLis };
  };
  // No aeroporto (ou sem sinal do avião) mostra o stand, o avião e a tua posição juntos, o mais perto possível
  const around = pts => {
    const w = map.clientWidth, h = map.clientHeight;
    let z = 17, a, b;
    for (;; z--) {
      const q = pts.map(p => m.project(p, z));
      a = { x: Math.min(...q.map(p => p.x)), y: Math.min(...q.map(p => p.y)) };
      b = { x: Math.max(...q.map(p => p.x)), y: Math.max(...q.map(p => p.y)) };
      if ((b.x - a.x <= w - 110 && b.y - a.y <= h - edge(h)) || z <= 11) break; // a e b são sempre do nível z
    }
    return { z, a, b };
  };
  const frame = p => {
    const w = map.clientWidth, h = map.clientHeight, { z: zFit, atLis } = p ? fit(p) : { z: 8, atLis: false };
    const local = spot && (atLis || (!p && !half)) ? [p, spot, nearLis(me) && me].filter(Boolean) : null;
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
    } else if (!plane) { box.dataset.state = 'none'; text.textContent = half ? 'Sem sinal aqui. Vê no FlightAware.' : spot ? `Sem sinal do avião · a mostrar o stand ${stand}` : 'Sem sinal: sobre o mar ou desligado'; }
  };
  const ask = async () => {
    if (busy || stopped || document.hidden || Date.now() - askedAt < RADAR_EVERY) return;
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
  // O mapa muda de altura quando se roda o telemóvel ou a barra do Safari aparece
  const sized = new ResizeObserver(() => { if (m.manual) m.render(); else frame(plane ? place() : null); });
  sized.observe(map);
  ask();
  timer = setInterval(() => { ask(); draw(); }, 1000);
  return () => { stopped = true; m.stop(); sized.disconnect(); clearInterval(timer); if (watch !== null) navigator.geolocation.clearWatch(watch); };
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
  const top = closeTicket ? document.querySelector('.ticket-scrim:not(.done) .ticket') : null;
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
  overlay.className = IS_DEP ? 'ticket-scrim duo-scrim' : 'ticket-scrim';
  const closeBtn = `<button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>`;
  overlay.innerHTML = `<div class="ticket${IS_DEP ? ' duo' : ''}" role="dialog" aria-modal="true" aria-labelledby="ticketTitle" tabindex="-1">
    ${IS_DEP ? `<section class="duo-stand" aria-label="Localização do stand"><div class="duo-head">${stand ? `<b class="duo-plate" aria-hidden="true">${esc(stand)}</b>` : ''}${standState}${closeBtn}</div>${standMap}</section>` : ''}
    <div class="ticket-top">
      <div class="ticket-head"><h2 id="ticketTitle">${esc(f.fullFlight)}</h2><span class="remarks ${esc(f.remarks).replace(/[^A-Z]/gi, '')}">${esc(f.remarks) || 'SEM ESTADO'}</span></div>
      ${IS_DEP ? '' : closeBtn}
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
  const onKey = e => { if (e.key === 'Escape') closeTicket(); };
  let stopRadar = () => {}, place = null;
  closeTicket = () => {
    closeTicket = null;
    stopRadar();
    if (place) place.stop();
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
  if (IS_DEP) { place = startStand(overlay, stand); place.frame(); }
  if (radar) stopRadar = startRadar(overlay.querySelector('.radar'), f.registration, stand);
}

const PARK_WEAK_GPS = 40; // com uma margem de erro maior do que esta (metros) não se diz se está dentro ou fora
// Posição de b em metros a partir de a (x para leste, y para norte); chega para distâncias dentro do aeroporto
const metres = (a, b) => ({ x: (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), y: (b.lat - a.lat) * 110574 });
const farText = d => d < 1000 ? `${Math.max(1, Math.round(d))} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`;

// Chegadas: o interruptor ao lado da pesquisa só liga com o PIN da pausa. O PIN não está aqui: a função
// radar/api/pausa.js na Vercel compara-o com a variável BREAK_PIN e bloqueia depois de 5 tentativas erradas.
const PAUSA_API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/api/pausa' : 'https://qrcode-radar.vercel.app/api/pausa';
function showBreakPin(opener, onOK) {
  if (closeTicket) return;
  const page = document.querySelector('.container');
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim';
  overlay.innerHTML = `<div class="ticket pin" role="dialog" aria-modal="true" aria-labelledby="pinTitle" aria-describedby="pinText" tabindex="-1">
    <form class="park-card pin-card" novalidate>
      <button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <span class="pin-icon" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H15.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8 3.5c-.8.9.8 1.6 0 2.6M12 3.5c-.8.9.8 1.6 0 2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>
      <h2 id="pinTitle" class="pin-title">Usar só durante a pausa</h2>
      <p id="pinText" class="park-sub">Isto deixa gerar o QR code fora do stand, só dentro da zona da pausa. Escreve o PIN para ligar.</p>
      <input class="pin-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" aria-label="PIN" aria-describedby="pinMsg">
      <p id="pinMsg" class="pin-msg" role="alert"></p>
      <button type="submit" class="check-go">Desbloquear</button>
    </form>
  </div>`;
  const $ = s => overlay.querySelector(s);
  const form = $('.pin-card'), input = $('.pin-input'), msg = $('.pin-msg'), go = $('.check-go');
  let busy = false;
  const fail = text => {
    msg.textContent = text;
    input.value = '';
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    input.focus();
  };
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); msg.textContent = ''; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const pin = input.value;
    if (pin.length < 4) return fail('O PIN tem pelo menos 4 números.');
    busy = true; go.disabled = true; go.textContent = 'A confirmar…'; msg.textContent = '';
    let r = null, data = {};
    try {
      r = await fetch(PAUSA_API, { method: 'POST', body: pin, signal: AbortSignal.timeout(10000) });
      data = await r.json().catch(() => ({}));
    } catch { r = null; }
    busy = false; go.disabled = false; go.textContent = 'Desbloquear';
    if (!closeTicket) return; // fechado entretanto
    if (r && r.ok && data.ok) { closeTicket(); onOK(); return; }
    if (!r) fail('Sem ligação. Tenta de novo.');
    else if (r.status === 401) fail(data.left === 1 ? 'PIN errado. Última tentativa.' : 'PIN errado.');
    else if (r.status === 429) fail(`Demasiadas tentativas. Espera ${Math.max(1, Math.ceil((data.wait || 600) / 60))} min.`);
    else if (r.status === 503) fail('O PIN ainda não foi definido no servidor.');
    else fail('O servidor não respondeu. Tenta de novo.');
  });

  const onKey = e => { if (e.key === 'Escape') closeTicket(); };
  closeTicket = () => {
    closeTicket = null;
    document.removeEventListener('keydown', onKey);
    hideFromReaders(page, false);
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  };
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  input.focus({ preventScroll: true });
}

// Chegadas: antes de abrir o QR code, um mapa com o stand do voo e a tua posição diz se já estás no stand certo.
// Longe do stand ou com GPS fraco o botão fica bloqueado, a não ser que o interruptor da pausa esteja ligado.
// Zona de cada stand: um círculo à medida do avião, centrado no avião (não no ponto do nariz).
const STAND_WIDE = ['404', '412', '415', '422', '425', '503', '504', '505', '602', '605', '608']; // wide-body: A330, A350, 787, 777
const STAND_R_NARROW = 23, STAND_R_WIDE = 35; // metros: A320/A321 e wide-body
const STAND_GPS_SLACK = 10; // margem para o erro do GPS, fora do círculo desenhado
// Stands marcados no nariz do avião: o centro fica 20 m para trás, ao longo da linha de entrada do stand
const STAND_CENTRE = {
  '114': [38.768901, -9.130627], '115': [38.769368, -9.130734], '116': [38.769820, -9.130843], '117': [38.770270, -9.130957], '122': [38.771156, -9.131209],
  '123': [38.771599, -9.131344], '124': [38.772066, -9.131456], '125': [38.772543, -9.131590], '126': [38.772925, -9.131838], '141': [38.773733, -9.131448],
  '142': [38.774296, -9.131440], '143': [38.774906, -9.131645], '144': [38.775499, -9.131796], '145': [38.776108, -9.131949], '146': [38.776720, -9.132114]
};
function standZone(k) {
  const p = STAND_CENTRE[k] || STAND_POS[k];
  return p && { lat: p[0], lon: p[1], r: STAND_WIDE.includes(k) ? STAND_R_WIDE : STAND_R_NARROW };
}
const distM = (a, b) => { const v = metres(a, b); return Math.hypot(v.x, v.y); };
// Dentro do círculo desenhado: estás no stand. Na margem do GPS (até 10 m fora): só conta se não estiveres
// dentro do círculo de outro stand, para a margem nunca dar o stand do lado.
function inStand(k, me) {
  const z = standZone(k), d = distM(z, me);
  if (d <= z.r) return true;
  if (d > z.r + STAND_GPS_SLACK) return false;
  return !Object.keys(STAND_POS).some(o => { if (o === k) return false; const oz = standZone(o); return distM(oz, me) <= oz.r; });
}
// Zona da pausa: com o interruptor ligado, o QR code fora do stand só se gera dentro deste círculo (junto aos stands 114–117)
const BREAK_ZONE = { lat: 38.769344, lon: -9.130650, r: 150 };
const inBreakZone = me => distM(BREAK_ZONE, me) <= BREAK_ZONE.r;
// O stand no mapa e a tua posição, em direto: partilhado pelo cartão das Chegadas e pelo das Partidas.
const standState = `<div class="park-state" data-state="wait" role="status">
  <span class="park-badge" aria-hidden="true"></span>
  <span class="park-words"><strong class="park-title">A procurar a tua posição…</strong><span class="park-detail">Permite a localização se o Safari perguntar.</span></span>
</div>`;
const standMap = `<div class="radar park-radar">
  <div class="radar-map park-map check-map"><div class="radar-tiles"></div><svg class="park-layer" aria-hidden="true"></svg>
    <span class="radar-stand" hidden><b></b></span><span class="park-me" hidden></span>
    <button type="button" class="radar-auto" aria-label="Voltar a enquadrar"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/><path d="M8 .8v2.6M8 12.6v2.6M.8 8h2.6M12.6 8h2.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>Auto</button>
    <small class="radar-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small></div>
</div>`;
// Liga o estado e o mapa que estão dentro de root. onState recebe ok, locked, gps, free ou plain sempre que o estado muda.
function startStand(root, stand, onState = () => {}) {
  const pos = STAND_POS[stand], spot = pos && { lat: pos[0], lon: pos[1] };
  const zone = spot && standZone(stand); // círculo do avião; spot é o ponto vermelho (o pino)
  const $ = s => root.querySelector(s);
  const box = $('.park-radar'), map = $('.check-map'), layer = $('.park-layer'), meEl = $('.park-me'), standEl = $('.radar-stand'), state = $('.park-state');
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
        const q = m.onMap(zone);
        shape('circle', { class: 'check-area', cx: q.x, cy: q.y, r: zone.r / m.mpp(zone.lat) });
        m.put(standEl, spot); standEl.hidden = false;
      }
      if (offStandOK) {
        const q = m.onMap(BREAK_ZONE);
        shape('circle', { class: 'check-break', cx: q.x, cy: q.y, r: BREAK_ZONE.r / m.mpp(BREAK_ZONE.lat) });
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
    const w = map.clientWidth, h = map.clientHeight, near = me && spot && distM(zone, me) < 4000;
    const pts = [spot, near && me, !spot && me].filter(Boolean);
    if (!pts.length) pts.push(LIS);
    const r = spot ? (zone.r + 25) / 110574 : 0;
    if (spot) pts.push({ lat: zone.lat + r, lon: zone.lon }, { lat: zone.lat - r, lon: zone.lon });
    // Pausa ligada e fora do stand: mostra também a zona da pausa
    if (offStandOK && spot && me && !inStand(stand, me)) { const br = BREAK_ZONE.r / 110574; pts.push({ lat: BREAK_ZONE.lat + br, lon: BREAK_ZONE.lon }, { lat: BREAK_ZONE.lat - br, lon: BREAK_ZONE.lon }); }
    let z = pts.length > 1 ? 18 : 15, a, b;
    const edge = Math.min(80, h * .4); // num mapa baixo a margem encolhe, para o stand não ficar minúsculo
    for (;; z -= .5) {
      const q = pts.map(p => m.project(p, z));
      a = { x: Math.min(...q.map(p => p.x)), y: Math.min(...q.map(p => p.y)) };
      b = { x: Math.max(...q.map(p => p.x)), y: Math.max(...q.map(p => p.y)) };
      if ((b.x - a.x <= w - 70 && b.y - a.y <= h - edge) || z <= 11) break; // a e b são sempre do nível z
    }
    m.view = { z, x: Math.round((a.x + b.x) / 2 - w / 2), y: Math.round((a.y + b.y) / 2 - h / 2) };
    m.render();
  };
  const say = (kind, title, detail, button) => {
    state.dataset.state = kind === 'away' ? 'near' : kind;
    $('.park-title').textContent = title;
    $('.park-detail').textContent = detail;
    onState(button);
  };
  const update = () => {
    if (!spot) return;
    const d = distM(zone, me), acc = Math.round(me.acc), gps = `GPS\u00a0±${acc}\u00a0m`;
    if (me.acc > PARK_WEAK_GPS) say('weak', `GPS pouco preciso (±${acc} m)`, 'Ainda não dá para confirmar o stand. Espera uns segundos ao ar livre.', 'gps');
    else if (inStand(stand, me)) say('in', `Estás no stand ${stand}`, `A ${farText(d)} do centro do avião · ${gps}`, 'ok');
    else if (offStandOK && inBreakZone(me)) say('away', 'Estás na zona da pausa', `Fora do stand ${stand}, a ${farText(d)} do avião · ${gps}`, 'free');
    else if (offStandOK) say('away', `Fora do stand ${stand} e da zona da pausa`, `Estás a ${farText(d)} do avião · ${gps}`, 'locked');
    else say('away', `Ainda não estás no stand ${stand}`, `Estás a ${farText(d)} do avião · ${gps}`, 'locked');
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
  // O mapa muda de altura quando se roda o telemóvel ou a barra do Safari aparece
  const sized = new ResizeObserver(() => { if (!m.view) return; if (m.manual) m.render(); else frame(); });
  sized.observe(map);
  return { frame, stop: () => { if (watch !== null) navigator.geolocation.clearWatch(watch); sized.disconnect(); m.stop(); } };
}
// Em cima o stand e a tua posição; em baixo onde está o avião agora, com o botão do QR code. O FlightAware não deixa
// mostrar o seu mapa dentro de outra página, por isso o mapa é o da app e o FlightAware abre com um toque.
function showStandCheck(f, tr) {
  if (closeTicket) return;
  const page = document.querySelector('.container');
  const stand = String(f.stand || '').trim();
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim duo-scrim';
  const aware = awareUrl(f);
  overlay.innerHTML = `<div class="ticket duo duo-arr" role="dialog" aria-modal="true" aria-labelledby="checkTitle" tabindex="-1">
    <section class="duo-stand" aria-label="Localização do stand"><div class="duo-head">${stand ? `<b class="duo-plate" aria-hidden="true">${esc(stand)}</b>` : ''}${standState}<button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>${standMap}</section>
    <section class="duo-plane" aria-label="Localização do avião">
      <div class="plane-head">
        <div class="plane-name"><h2 id="checkTitle">${esc(f.fullFlight)}</h2><span>${esc([f.registration, f.place].filter(Boolean).join(' · '))}</span></div>
        ${aware ? `<a class="plane-aware" href="${aware}" target="_blank" rel="noopener noreferrer" aria-label="Ver o avião no FlightAware">FlightAware<svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><path d="M3 10L10 3M4.5 3H10v5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : ''}
      </div>
      ${aware ? radarBox : '<p class="plane-none">Ainda sem matrícula no FLIC. Não dá para localizar o avião.</p>'}
      <button type="button" class="check-go">Continuar para o QR code</button>
    </section>
  </div>`;
  const go = overlay.querySelector('.check-go');
  // ok: estás no stand (botão verde); locked: longe do stand, bloqueado até lá chegares; gps: GPS fraco,
  // bloqueado até a posição ficar precisa; free: interruptor ligado e dentro da zona da pausa, deixa continuar fora do stand;
  // plain (sem stand, sem posição, sem localização): botão normal
  const place = startStand(overlay.querySelector('.duo-stand'), stand, button => {
    go.dataset.kind = button;
    go.disabled = button === 'locked' || button === 'gps';
    go.textContent = button === 'locked' ? (offStandOK ? 'Vai para o stand ou para a zona da pausa' : 'Vai para o stand para gerar o QR code!') : button === 'gps' ? 'À espera de GPS preciso…' : button === 'free' ? 'Continuar fora do stand' : 'Continuar para o QR code';
  });
  let stopRadar = () => {};
  const onKey = e => { if (e.key === 'Escape') closeTicket(); };
  closeTicket = () => {
    closeTicket = null;
    place.stop();
    stopRadar();
    document.removeEventListener('keydown', onKey);
    hideFromReaders(page, false);
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (tr && tr.isConnected) tr.focus({ preventScroll: true });
  };
  // Continuar: copia e abre o QR code no próprio toque, como antes (o Safari só deixa fazê-lo durante um toque)
  go.addEventListener('click', () => { if (go.disabled) return; closeTicket(); selectFlight(f, tr); });
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  hideFromReaders(page, true);
  document.body.appendChild(overlay);
  overlay.querySelector('.ticket').focus({ preventScroll: true });
  place.frame();
  if (aware) stopRadar = startRadar(overlay.querySelector('.duo-plane .radar'), f.registration, stand, true);
}

// Guarda dados só deste separador (o voo copiado e o voo no mapa)
function tabGet(key) { try { return sessionStorage.getItem(key); } catch { return null; } }
function tabSet(key, value) { try { value ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key); } catch { /* sem armazenamento */ } }

if (!IS_DEP) {
  document.getElementById('mapBtn').addEventListener('click', e => { if (tracked) showTicket(tracked, e.currentTarget); });
  try { selected = JSON.parse(tabGet(COPIED_KEY)); setTracked(JSON.parse(tabGet(TRACKED_KEY))); } catch { /* sem voo guardado */ }
}
