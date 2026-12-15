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
if (IS_DEP) document.body.classList.add('no-tap', 'dep');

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

function standCell(f) {
  const stand = String(f.stand || '').trim();
  const cls = HIDDEN_STANDS.includes(stand) ? 'stand-red' : GREEN_STANDS.includes(stand) ? 'stand-green' : '';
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

if (!IS_DEP) {
  document.getElementById('tbody').addEventListener('click', e => {
    const tr = e.target.closest('tr');
    if (!tr || !tr.dataset.idx) return;
    const f = getFiltered()[parseInt(tr.dataset.idx, 10)];
    if (f) selectFlight(f, tr);
  });
}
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

// Aviso "Confirma a matrícula do AVIÃO": depois de confirmado, só volta passados 30 minutos fora da app.
// localStorage guarda a última vez que a app esteve em uso com a matrícula confirmada,
// por isso fechar e reabrir o link, ou trocar entre Chegadas e Partidas, não volta a perguntar.
const CONFIRM_AGAIN_MS = 30 * 60 * 1000;
const CONFIRM_KEY = 'matriculaConfirmada';
let confirmMemory = 0;
function confirmStamp() {
  confirmMemory = Date.now();
  try { localStorage.setItem(CONFIRM_KEY, confirmMemory); } catch { /* sem armazenamento: vale só nesta página */ }
}
function isConfirmed() {
  let last = confirmMemory;
  try { last = Math.max(last, Number(localStorage.getItem(CONFIRM_KEY)) || 0); } catch { /* idem */ }
  return last > 0 && Date.now() - last < CONFIRM_AGAIN_MS;
}

function showConfirm() {
  if (document.querySelector('.confirm')) return;
  const page = document.querySelector('.container');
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
    confirmStamp();
    setTimeout(() => { overlay.classList.add('done'); page.inert = false; }, 420);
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

function checkConfirm() {
  if (!isConfirmed()) { showConfirm(); return; }
  confirmStamp();
  // Já confirmado noutro separador: fecha o aviso que ficou aberto neste
  const open = document.querySelector('.confirm');
  if (open && !open.querySelector('.slide.ok')) {
    open.remove();
    document.querySelector('.container').inert = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkConfirm();
  else if (isConfirmed()) confirmStamp();
});
// Enquanto a app está à vista, o tempo fora não conta
setInterval(() => { if (!document.hidden) checkConfirm(); }, 60 * 1000);
checkConfirm();
