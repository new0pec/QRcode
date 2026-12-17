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
const COLS = IS_DEP ? 8 : 6;
const PLACE_WORD = IS_DEP ? 'destinos' : 'origens';

let allFlights = [], selected = null, filterActive = false, searchTimeout = null;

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
  return head + `<td>${esc(f.ata)}</td><td class="remarks ${remCls}">${rem}</td>`;
}

function renderTable(list) {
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

// Só nas Chegadas: tocar numa linha copia VOO|MATRÍCULA|ORIGEM e abre o busdriverlis
function selectFlight(f, tr) {
  selected = f;
  document.querySelectorAll('#tbody tr.selected').forEach(r => r.classList.remove('selected'));
  if (tr) tr.classList.add('selected');
  const text = `${f.fullFlight}|${f.registration || ''}|${f.place || ''}`;
  navigator.clipboard.writeText(text)
    .then(() => showToast(`Copiado: ${text}`))
    .catch(() => showToast('Não foi possível copiar. Tenta de novo.', true));
  // Abrir diretamente no gesto do utilizador para o Safari não bloquear
  window.open(ANA_URL, '_blank');
}

function getFiltered() {
  let list = allFlights;
  if (filterActive) list = list.filter(f => !HIDDEN_STANDS.includes(String(f.stand || '').trim()) && !HIDDEN_PLACES.includes(String(f.place || '').trim().toUpperCase()));
  const q = (document.getElementById('search').value || '').toUpperCase().trim();
  if (!q) return list;
  // Com exatamente 3 caracteres: fim da matrícula, origem/destino ou voo
  if (q.length === 3) {
    return list.filter(f => (f.registration || '').toUpperCase().slice(-3) === q || (f.place || '').toUpperCase() === q || (f.fullFlight || '').toUpperCase().includes(q));
  }
  // Outras pesquisas: resultados no topo
  const matches = [], others = [];
  list.forEach(f => {
    const hay = [f.fullFlight, f.place, f.registration, f.remarks, f.gate].map(v => (v || '').toUpperCase());
    (hay.some(v => v.includes(q)) ? matches : others).push(f);
  });
  return [...matches, ...others];
}

function doSearch() { clearTimeout(searchTimeout); renderTable(getFiltered()); }

function openRow(tr) {
  if (!tr || !tr.dataset.idx) return;
  const f = getFiltered()[parseInt(tr.dataset.idx, 10)];
  if (f) (IS_DEP ? showTicket : selectFlight)(f, tr);
}
document.getElementById('tbody').addEventListener('click', e => openRow(e.target.closest('tr')));
document.getElementById('tbody').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); openRow(e.target.closest('tr')); } });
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
  YUL: 'Montreal', YYZ: 'Toronto', ZAG: 'Zagreb', ZRH: 'Zurique'
};
const AIRCRAFT = {
  221: 'Airbus A220-100', 223: 'Airbus A220-300', 318: 'Airbus A318', 319: 'Airbus A319', 320: 'Airbus A320', 321: 'Airbus A321', '32A': 'Airbus A320', '32B': 'Airbus A321', '32N': 'Airbus A320neo', '32Q': 'Airbus A321neo',
  332: 'Airbus A330-200', 333: 'Airbus A330-300', 338: 'Airbus A330-800neo', 339: 'Airbus A330-900neo', 343: 'Airbus A340-300', 346: 'Airbus A340-600', 351: 'Airbus A350-1000', 359: 'Airbus A350-900', 388: 'Airbus A380',
  738: 'Boeing 737-800', 739: 'Boeing 737-900', '73G': 'Boeing 737-700', '73H': 'Boeing 737-800', '73J': 'Boeing 737-900', '73W': 'Boeing 737-700', '7S8': 'Boeing 737-800', '7M8': 'Boeing 737 MAX 8', '7M9': 'Boeing 737 MAX 9',
  752: 'Boeing 757-200', '75W': 'Boeing 757-200', 763: 'Boeing 767-300', '76W': 'Boeing 767-300', 764: 'Boeing 767-400', 772: 'Boeing 777-200', '77L': 'Boeing 777-200LR', '77W': 'Boeing 777-300ER', 781: 'Boeing 787-10', 788: 'Boeing 787-8', 789: 'Boeing 787-9',
  290: 'Embraer E190-E2', 295: 'Embraer E195-E2', E70: 'Embraer E170', E75: 'Embraer E175', E7W: 'Embraer E175', E90: 'Embraer E190', E95: 'Embraer E195',
  AT4: 'ATR 42', AT7: 'ATR 72', CR7: 'CRJ-700', CR9: 'CRJ-900', CRK: 'CRJ-1000', DH4: 'Dash 8-400'
};

// Minutos de atraso face ao STD (0 se sair a horas, adiantado ou sem hora nova); conta a passagem da meia-noite
function delayMinutes(f) {
  const t = f.atd || f.etd, ok = /^\d{2}:\d{2}$/;
  if (!ok.test(t) || !ok.test(f.std) || /^CANCEL/.test(f.remarks)) return 0;
  const mins = v => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
  const diff = (mins(t) - mins(f.std) + 1440) % 1440;
  return diff > 720 ? 0 : diff;
}
function delayText(min) { return min < 60 ? `+${min} min` : `+${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`; }

// Ligações ao Flightradar24: com o avião no ar abre o mapa ao vivo; antes disso (ou se cancelado) o voo ainda
// não existe no mapa, por isso abre a página do avião. Depois de aterrar, o histórico continua a funcionar.
function radarLinks(f) {
  const code = v => String(v || '').replace(/[^A-Z0-9]/gi, '');
  const flight = code(f.fullFlight), reg = code(f.registration).toLowerCase();
  const link = (cls, path, text) => `<a class="${cls}" href="https://www.flightradar24.com/${path}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const icon = '<svg width="24" height="24" viewBox="3 1 20 20" aria-hidden="true"><path transform="rotate(45 13 11)" d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z" fill="currentColor"/></svg>';
  const plane = `data/aircraft/${reg}`;
  let links = '';
  if (/^(DEPARTED|AIRBORNE)/i.test(f.remarks) && flight) links = link('ticket-radar', flight, `${icon}Ver voo ao vivo`) + (reg ? link('ticket-history', plane, 'Histórico do avião') : '');
  else if (reg) links = link('ticket-radar', plane, `${icon}Ver avião`);
  return links && `<div class="ticket-links">${links}<small>Abre no Flightradar24</small></div>`;
}

let closeTicket = null;
function showTicket(f, tr) {
  if (closeTicket) return;
  selected = f;
  document.querySelectorAll('#tbody tr.selected').forEach(r => r.classList.remove('selected'));
  tr.classList.add('selected');
  const page = document.querySelector('.container');
  const item = (name, value) => `<div><dt>${name}</dt><dd>${value || '–'}</dd></div>`;
  const stops = f.place.split(/\s+/).filter(Boolean); // voos com escala trazem mais de um código: "ACC TMS"
  const stand = String(f.stand || '').trim(), standCls = standClass(stand), late = delayMinutes(f);
  const overlay = document.createElement('div');
  overlay.className = 'ticket-scrim';
  overlay.innerHTML = `<div class="ticket" role="dialog" aria-modal="true" aria-labelledby="ticketTitle" tabindex="-1">
    <div class="ticket-top">
      <div class="ticket-head"><h2 id="ticketTitle">${esc(f.fullFlight)}</h2><span class="remarks ${esc(f.remarks).replace(/[^A-Z]/gi, '')}">${esc(f.remarks) || 'SEM ESTADO'}</span></div>
      <button type="button" class="ticket-close" aria-label="Fechar"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <div class="ticket-route"><strong>LIS</strong><i></i><svg width="30" height="30" viewBox="3 1 20 20" aria-hidden="true"><path transform="rotate(90 13 11)" d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z" fill="currentColor"/></svg><i></i><strong class="${stops.length > 1 ? 'multi' : ''}">${esc(stops.join(' · ')) || '–'}</strong></div>
      <div class="ticket-cities"><span>Lisboa</span><span>${esc(stops.map(c => CITIES[c]).filter(Boolean).join(' · '))}</span></div>
      <dl>${item('STD', esc(f.std))}${item('ETD', esc(f.etd))}${item('ATD', esc(f.atd))}</dl>
      ${late ? `<p class="ticket-late">${delayText(late)}</p>` : ''}
    </div>
    <div class="ticket-stub">
      <dl>${item('Stand', stand && `<span class="${standCls}"><span>${esc(stand)}</span></span>`)}${item('Gate', esc(f.gate))}</dl>
      <dl class="ticket-reg">${item('Matrícula', esc(f.registration))}</dl>
      <p class="ticket-type">${esc(AIRCRAFT[f.eqt] || f.eqt)}</p>
      ${radarLinks(f)}
    </div>
  </div>`;
  const onKey = e => { if (e.key === 'Escape' && !confirmOpen) closeTicket(); };
  closeTicket = () => {
    closeTicket = null;
    document.removeEventListener('keydown', onKey);
    page.inert = false;
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 260);
    if (tr.isConnected) tr.focus({ preventScroll: true });
  };
  overlay.addEventListener('click', e => { if (closeTicket && (e.target === overlay || e.target.closest('.ticket-close'))) closeTicket(); });
  document.addEventListener('keydown', onKey);
  page.inert = true;
  document.body.appendChild(overlay);
  overlay.querySelector('.ticket').focus({ preventScroll: true });
}

// Aviso "Confirma a matrícula do AVIÃO": aparece sempre que se abre o link e sempre que se volta à página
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
  if (ticket) ticket.inert = true;
  const overlay = document.createElement('div');
  overlay.className = 'confirm';
  overlay.innerHTML = `<div class="confirm-card" role="dialog" aria-modal="true" aria-labelledby="confirmTitle" tabindex="-1">
    <div class="confirm-icon"><svg width="42" height="42" viewBox="3 1 20 20" aria-hidden="true"><path transform="rotate(45 13 11)" d="M13 3c.7 0 1.2.6 1.2 1.4V9l6.3 3.6v1.7l-6.3-1.8v3.8l1.8 1.4V19L13 18.2l-3 .8v-1.3l1.8-1.4v-3.8l-6.3 1.8v-1.7L11.8 9V4.4C11.8 3.6 12.3 3 13 3z" fill="currentColor"/></svg></div>
    <h2 class="confirm-title" id="confirmTitle">Confirma a matrícula do <strong>AVIÃO</strong></h2>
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
    setTimeout(() => {
      overlay.classList.add('done');
      if (confirmOpen) return;
      page.inert = !!closeTicket;
      if (ticket) { ticket.inert = false; ticket.querySelector('.ticket').focus({ preventScroll: true }); }
    }, 420);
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
  page.inert = true;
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
