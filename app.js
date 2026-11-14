const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9,
  uploadSecret: 'treino2026'
};

const MODELS_INFO = {
  'gemini-2.5-flash':      { name: 'Gemini 2.5 Flash',        provider: 'google',   limit: 250,  rpm: 10 },
  'gemini-2.5-flash-lite': { name: 'Gemini 2.5 Flash-Lite',   provider: 'google',   limit: 1000, rpm: 15 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { name: 'Groq — Llama 4 Scout', provider: 'groq', limit: 1000, rpm: 30 },
  'openai/gpt-oss-120b':   { name: 'Groq — GPT-OSS 120B',     provider: 'groq',     limit: 1000, rpm: 30 },
  'mistral-small-latest':  { name: 'Mistral Small',           provider: 'mistral',  limit: null, rpm: null },
  'gpt-oss-120b':          { name: 'Cerebras — GPT-OSS 120B',  provider: 'cerebras', limit: 9999, rpm: 30 }
};

// API seleccionada — persiste no localStorage
let selectedModel    = localStorage.getItem('selectedModel')    || 'gemini-2.5-flash';
// Migrar modelos antigos
if (['llama-4-scout','llama-4-maverick','llama3.3-70b'].includes(selectedModel)) {
  const migration = {'llama-4-scout':'meta-llama/llama-4-scout-17b-16e-instruct','llama-4-maverick':'openai/gpt-oss-120b','llama3.3-70b':'gpt-oss-120b','llama-3.3-70b':'gpt-oss-120b'};
  selectedModel = migration[selectedModel] || 'gemini-2.5-flash';
  localStorage.setItem('selectedModel', selectedModel);
}
let selectedProvider = localStorage.getItem('selectedProvider') || 'google';

// Detectar plataforma automaticamente
const API_BASE = window.location.hostname.includes('netlify')
  ? '/.netlify/functions'
  : '/api';

let appState = {
  lastAnalysis: null,
  athleteData: null,
  workouts: [],
  recommendations: [],
  analise: null,
  wellnessData: null,
  manualFtp: null,
  selectedDuration: 60
};


// ── API Dashboard ─────────────────────────────────────────────────────────────
async function loadApiCounters() {
  try {
    const res  = await fetch(`${API_BASE}/utils`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, action: 'get' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    updateApiDashboard(data.counters, data.redisAvailable, data.rpmCounters);
  } catch(e) {
    console.log('Contador API indisponível:', e.message);
  }
}

async function incrementApiCounter(model) {
  try {
    await fetch(`${API_BASE}/utils`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, action: 'increment', model })
    });
    // Recarregar contadores
    await loadApiCounters();
  } catch(e) {
    console.log('Erro ao incrementar contador:', e.message);
  }
}

function updateApiDashboard(counters, redisAvailable, rpmCounters) {
  if (!counters) return;

  const model    = selectedModel;
  const info     = MODELS_INFO[model];
  const count    = counters[model] || 0;
  const limit    = info?.limit ?? null;
  const hasLimit = limit !== null && limit < 9999;
  const pct      = hasLimit ? Math.min((count / limit) * 100, 100) : 0;

  const nameEl  = document.getElementById('api-counter-name');
  const barEl   = document.getElementById('api-counter-bar');
  const valEl   = document.getElementById('api-counter-val');
  const statEl  = document.getElementById('api-redis-status');

  if (nameEl) nameEl.textContent = info?.name || model;
  if (barEl) {
    barEl.style.width = pct + '%';
    barEl.className   = 'api-counter-bar' + (pct > 85 ? ' danger' : pct > 60 ? ' warn' : '');
  }
  if (valEl) {
    if (limit === null) valEl.textContent = `${count} req (sem limite diário conhecido)`;
    else if (limit >= 9999) valEl.textContent = `${count} req`;
    else valEl.textContent = `${count} / ${limit}`;
  }
  if (statEl) statEl.textContent = redisAvailable ? '🟢 Redis' : '🟡 local';

  // RPM (requests por minuto) — janela móvel de 60s
  const rpmCount = (rpmCounters && rpmCounters[model]) || 0;
  const rpmLimit = info?.rpm ?? null;
  const rpmPct   = rpmLimit ? Math.min((rpmCount / rpmLimit) * 100, 100) : 0;

  const rpmItemEl = document.getElementById('api-counter-rpm-item');
  const rpmBarEl  = document.getElementById('api-counter-rpm-bar');
  const rpmValEl  = document.getElementById('api-counter-rpm-val');

  if (rpmItemEl) rpmItemEl.style.display = rpmLimit ? '' : 'none';
  if (rpmBarEl) {
    rpmBarEl.style.width = rpmPct + '%';
    rpmBarEl.className   = 'api-counter-bar' + (rpmPct > 85 ? ' danger' : rpmPct > 60 ? ' warn' : '');
  }
  if (rpmValEl) rpmValEl.textContent = rpmLimit ? `${rpmCount} / ${rpmLimit}` : '—';
}

function initApiSelector() {
  const sel = document.getElementById('api-select');
  if (!sel) return;

  // Restaurar selecção guardada
  const savedVal = `${selectedModel}|${selectedProvider}`;
  if ([...sel.options].some(o => o.value === savedVal)) sel.value = savedVal;

  sel.addEventListener('change', () => {
    const [model, provider] = sel.value.split('|');
    selectedModel    = model;
    selectedProvider = provider;
    localStorage.setItem('selectedModel',    model);
    localStorage.setItem('selectedProvider', provider);
    loadApiCounters();
  });
}

// ── Estado ────────────────────────────────────────────────────────────────────
function loadState() {
  try {
    const s = localStorage.getItem('treinoAppState');
    if (s) appState = { ...appState, ...JSON.parse(s) };
  } catch(e) {}
}

function saveState() {
  localStorage.setItem('treinoAppState', JSON.stringify(appState));
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function showLoading(text = '') {
  document.getElementById('loading').style.display = 'flex';
  document.getElementById('loading-text').textContent = text;
}
function hideLoading() {
  document.getElementById('loading').style.display = 'none';
}

function showAlert(msg, type = 'error') {
  const c = document.getElementById('alert-container');
  const a = document.createElement('div');
  a.className = `alert ${type}`;
  a.textContent = msg;
  c.innerHTML = '';
  c.appendChild(a);
  setTimeout(() => a.remove(), 6000);
}

function formatDate(str) {
  return new Date(str).toLocaleDateString('pt-PT');
}

function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h${m}min` : `${m}min`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('pt-PT')} às ${d.toLocaleTimeString('pt-PT', { hour:'2-digit', minute:'2-digit' })}`;
}

function todayPrefix() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2,'0')}_${String(d.getMonth()+1).padStart(2,'0')}`;
}

// ── FTP ───────────────────────────────────────────────────────────────────────
function getActiveFtp() {
  const v = parseInt(document.getElementById('ftp-input').value);
  if (v >= 100 && v <= 500) return v;
  return appState.athleteData?.ftp || null;
}

// Badge "FTP inteligente" — só visual, não altera nada automaticamente.
// Compara o eFTP já calculado pelo Intervals.icu (wellness) com o FTP activo.
function renderEftpBadge() {
  const a       = appState.athleteData;
  const ftp     = getActiveFtp();
  const temEftp = a && Number.isFinite(a.eftp);

  // Tabela informativa — mostra as 3 fontes em separado, "N/A" quando não existir.
  [
    { table: 'eftp-table', mmp: 'eftp-cell-mmp', ativ: 'eftp-cell-activity', local: 'eftp-cell-local' }
  ].forEach(ids => {
    const tabela = document.getElementById(ids.table);
    if (!tabela) return;
    if (!ftp) { tabela.style.display = 'none'; return; }
    tabela.style.display = '';

    const setCell = (id, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = Number.isFinite(val) ? `${val}W` : 'N/A';
      el.style.color = Number.isFinite(val) ? 'var(--ink)' : 'var(--muted)';
    };
    setCell(ids.mmp,   a?.eftpMmp);
    setCell(ids.ativ,  a?.eftpActivityVal);
    setCell(ids.local, a?.eftpEstimadoVal);
  });

  // Sugestão de acção — SEMPRE aparece (nunca esconde). Por defeito "mantém";
  // só sugere subir quando há eFTP real e está ≥5% acima. Nunca sugere descer.
  ['eftp-suggestion-badge'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!ftp) { el.style.display = 'none'; return; }
    el.style.display = '';

    const diff = temEftp ? Math.round(((a.eftp - ftp) / ftp) * 100) : 0;
    if (diff >= 5) {
      el.style.color       = '#f59e0b';
      el.style.borderColor = '#f59e0b';
      el.textContent       = `💡 Sugestão: sobe para ${temEftp && a.eftpEstimadoLocal ? '~' : ''}${Math.round(a.eftp)}W`;
    } else {
      el.style.color       = '#4ade80';
      el.style.borderColor = '#4ade80';
      el.textContent       = `✅ Sugestão: mantém ${ftp}W`;
    }
  });
}

function syncFtpToInput() {
  const input  = document.getElementById('ftp-input');
  const status = document.getElementById('ftp-status');
  if (appState.manualFtp) {
    input.value      = appState.manualFtp;
    status.textContent = '✏️ manual';
    status.className = 'ftp-status manual';
  } else if (appState.athleteData?.ftp) {
    input.value      = appState.athleteData.ftp;
    status.textContent = '✅ sincronizado';
    status.className = 'ftp-status synced';
  } else {
    input.value = '';
    status.textContent = 'não encontrado';
    status.className = 'ftp-status';
  }
  const ftp = getActiveFtp();
  document.getElementById('stat-ftp').textContent = ftp ? ftp : '---';
}

// ── Intervals.icu ─────────────────────────────────────────────────────────────
async function fetchIntervalsData() {
  try {
    showLoading('A sincronizar com Intervals.icu...');
    const res  = await fetch(`${API_BASE}/intervals-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro Intervals.icu');

    appState.athleteData   = data.athlete;
    appState.wellnessData  = data.wellnessData || null;
    appState.weightHistory = data.weightHistory || [];
    appState.workouts      = (data.workouts || []).map(w => ({
      ...w,
      perceived_exertion: w.perceived_exertion || null,
      average_heartrate:  w.average_heartrate  || null,
      max_heartrate:      w.max_heartrate       || null
    }));

    if (!appState.manualFtp) syncFtpToInput();
    saveState();
    updateStatsUI();
    updateHistoryUI();
    checkOverreaching();
    checkDestreino();
    atualizarResumoSemanalStats();
    checkPlateau();
  } catch(err) {
    console.error('fetchIntervalsData:', err);
    showAlert('Aviso: não foi possível sincronizar com Intervals.icu.');
  } finally {
    hideLoading();
  }
}

// ── Stats UI ──────────────────────────────────────────────────────────────────
function updateStatsUI() {
  const a = appState.athleteData;
  if (!a) return;

  const ftp = getActiveFtp();
  document.getElementById('stat-ftp').textContent = ftp ? ftp : '---';

  const ctlEl = document.getElementById('stat-ctl');
  ctlEl.textContent = a.ctl ? Math.round(a.ctl) : '---';
  ctlEl.className = 'mv or';
  const atlEl = document.getElementById('stat-atl');
  atlEl.textContent = a.atl ? Math.round(a.atl) : '---';
  atlEl.className = 'mv';

  const tsb = Math.round((a.ctl || 0) - (a.atl || 0));
  document.getElementById('stat-tsb').textContent = tsb > 0 ? `+${tsb}` : `${tsb}`;
  let form = 'Normal';
  if      (tsb >  15) form = 'Ótima';
  else if (tsb >   5) form = 'Boa';
  else if (tsb < -20) form = 'Alta fadiga';
  else if (tsb < -10) form = 'Fadiga';
  document.getElementById('stat-tsb-sub').textContent = form;

  // eFTP
  const eftpEl = document.getElementById('stat-eftp');
  eftpEl.innerHTML = a.eftp
    ? `${a.eftp}<span style="font-size:13px;color:var(--text-4)">W</span>`
    : '---';

  // Ramp Rate
  const rEl = document.getElementById('stat-ramprate');
  if (a.rampRate != null) {
    const warn = a.rampRate > 5 ? ' ⚠️' : a.rampRate > 3 ? ' 📈' : '';
    rEl.textContent = `${a.rampRate.toFixed(1)}${warn}`;
  } else {
    rEl.textContent = '---';
  }

  // Treinos semana
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const ww    = (appState.workouts || []).filter(w => new Date(w.start_date_local) >= weekAgo);
  const wTSS  = ww.reduce((s,w) => s + (w.icu_training_load||0), 0);
  document.getElementById('stat-workouts-sub').textContent = ww.length + ' treinos';
  const statTssVal = document.getElementById('stat-tss-val');
  if (statTssVal) statTssVal.textContent = Math.round(wTSS);

  renderEftpBadge();

  // RPE médio
  const rpeList = (appState.workouts||[]).filter(w => w.perceived_exertion).slice(0,5);
  const rpeEl   = document.getElementById('stat-rpe');
  rpeEl.textContent = rpeList.length
    ? (rpeList.reduce((s,w) => s + w.perceived_exertion, 0) / rpeList.length).toFixed(1) + '/10'
    : '---';

  // ── Cards de Wellness ────────────────────────────────────────────────────────
  const w = appState.wellnessData;
  const wellnessRow = document.getElementById('wellness-divider');

  // Sono
  const cardSono = document.getElementById('card-sono');
  if (w && (w.sleepSecs || w.sleepScore)) {
    cardSono.style.display = '';
    const sonoEl    = document.getElementById('stat-sono');
    const sonoSubEl = document.getElementById('stat-sono-sub');
    if (w.sleepSecs) {
      const h = Math.floor(w.sleepSecs / 3600);
      const m = Math.floor((w.sleepSecs % 3600) / 60);
      sonoEl.textContent = `${h}h${m > 0 ? m + 'min' : ''}`;
    } else {
      sonoEl.textContent = '---';
    }
    sonoSubEl.textContent = w.sleepScore ? `Score: ${w.sleepScore}/100` : '---';
  } else {
    cardSono.style.display = 'none';
  }

  // HRV
  const cardHrv = document.getElementById('card-hrv');
  if (w && w.hrv) {
    cardHrv.style.display = '';
    document.getElementById('stat-hrv').textContent = Math.round(w.hrv);
  } else {
    cardHrv.style.display = 'none';
  }

  // FC Repouso
  const cardRhr = document.getElementById('card-restinghr');
  if (w && w.restingHR) {
    cardRhr.style.display = '';
    document.getElementById('stat-restinghr').textContent = Math.round(w.restingHR);
  } else {
    cardRhr.style.display = 'none';
  }

  // SpO2
  const cardSpo2 = document.getElementById('card-spo2');
  if (w && w.spO2) {
    cardSpo2.style.display = '';
    document.getElementById('stat-spo2').textContent = w.spO2.toFixed(1);
  } else {
    cardSpo2.style.display = 'none';
  }

  // Peso + W/kg
  const cardWeight = document.getElementById('card-weight');
  const weightVal  = (w && w.weight) ? w.weight : a.weight;
  if (weightVal) {
    cardWeight.style.display = '';
    document.getElementById('stat-weight').textContent = weightVal.toFixed(1) + 'kg';
    const ftp2 = getActiveFtp();
    if (ftp2 && weightVal) {
      document.getElementById('stat-wpkg').textContent = (ftp2 / weightVal).toFixed(2) + ' W/kg';
    } else {
      document.getElementById('stat-wpkg').textContent = '---';
    }
  } else {
    cardWeight.style.display = 'none';
  }
  // Mostrar/esconder wellness-row completa
  if (wellnessRow) {
    const anyWellness = (w && (w.sleepSecs || w.sleepScore || w.hrv || w.restingHR || w.spO2)) || weightVal;
    if (wellnessRow) wellnessRow.style.display = anyWellness ? '' : 'none';
    // Data dos dados de wellness
    const dateEl = document.getElementById('wellness-date');
    if (dateEl && w && w.date) {
      const d = new Date(w.date);
      dateEl.textContent = d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } else if (dateEl) {
      dateEl.textContent = '';
    }
    // também mostrar os well-blocks
    document.querySelectorAll('.well-block').forEach(el => el.style.display = '');
  }
}

// ── History UI ────────────────────────────────────────────────────────────────
function updateHistoryUI() {
  const tbody = document.getElementById('history-tbody');
  const list  = appState.workouts || [];
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;padding:2rem;color:var(--text-3)">Sem treinos recentes</td></tr>';
    return;
  }
  const corrections = appState.hrCorrections || {};
  tbody.innerHTML = list.slice(0,10).map(w => {
    const corr    = corrections[w.id] || {};
    const avgHr   = corr.avgHr ?? w.average_heartrate;
    const maxHr   = corr.maxHr ?? w.max_heartrate;
    const hasCorr = !!(corr.avgHr || corr.maxHr);
    const rowBg   = hasCorr ? 'background:rgba(245,158,11,0.06);' : '';
    const outdoor = isOutdoorRideOuRun(w);
    const iconeRota = outdoor
      ? `<button class="wk-btn-zwo" style="padding:4px 9px;font-size:13px" onclick="verificarPercursoIgualLinha('${w.id}', this)" title="Verificar percursos iguais">🔁</button>`
      : `<span style="color:var(--text-3)">—</span>`;
    const iconeVoltas = outdoor
      ? `<button class="wk-btn-zwo" style="padding:4px 9px;font-size:13px" onclick="verVoltasLinha('${w.id}', this)" title="Ver voltas desta saída">🏁</button>`
      : `<span style="color:var(--text-3)">—</span>`;
    const iconePotencia = (w.icu_weighted_avg_watts && w.icu_weighted_avg_watts > 0)
      ? `<button class="wk-btn-zwo" style="padding:4px 9px;font-size:13px" onclick="verPotenciaLinha('${w.id}', this)" title="Ver curva de potência e PRs">⚡</button>`
      : `<span style="color:var(--text-3)">—</span>`;
    return `<tr style="${rowBg}">
      <td>${formatDate(w.start_date_local)}</td>
      <td>${w.name || 'Treino'}</td>
      <td>${(w.moving_time || w.elapsed_time) ? formatDuration(w.moving_time || w.elapsed_time) : '—'}</td>
      <td>${(w.distance && w.distance > 0) ? (w.distance/1000).toFixed(1) + 'km' : '—'}</td>
      <td>${(w.icu_weighted_avg_watts && w.icu_weighted_avg_watts > 0) ? Math.round(w.icu_weighted_avg_watts) + 'W' : '—'}</td>
      <td>${(w.icu_training_load && w.icu_training_load > 0) ? Math.round(w.icu_training_load) : '—'}</td>
      <td>${hrEditCell(w.id, 'avgHr', avgHr, !!corr.avgHr)}</td>
      <td>${hrEditCell(w.id, 'maxHr', maxHr, !!corr.maxHr)}</td>
      <td style="text-align:center">${iconeRota}</td>
      <td style="text-align:center">${iconeVoltas}</td>
      <td style="text-align:center">${iconePotencia}</td>
    </tr>`;
  }).join('');
}

function hrEditCell(activityId, field, value, isCorrected) {
  const display = value ? Math.round(value) : '—';
  const color   = isCorrected ? 'color:var(--orange);font-weight:600' : '';
  const title   = isCorrected ? 'Valor corrigido manualmente — clica para editar' : 'Clica para corrigir o RC';
  return `<span
    style="cursor:pointer;${color};border-bottom:1px dashed var(--border2)"
    title="${title}"
    onclick="editHrCell(this, '${activityId}', '${field}', ${value || 0})"
  >${display}${isCorrected ? ' ✏️' : ''}</span>`;
}

// ── HR Corrections ────────────────────────────────────────────────────────────
function getWorkoutsWithCorrections() {
  const corrections = appState.hrCorrections || {};
  return (appState.workouts || []).slice(0, 14).map(w => {
    const corr = corrections[w.id];
    if (!corr) return w;
    return {
      ...w,
      average_heartrate: corr.avgHr ?? w.average_heartrate,
      max_heartrate:     corr.maxHr ?? w.max_heartrate,
      _hr_corrected:     true
    };
  });
}

async function loadHrCorrections() {
  try {
    const res  = await fetch(`${API_BASE}/utils?recurso=hr`);
    const data = await res.json();
    appState.hrCorrections = data.corrections || {};
    updateHistoryUI();
  } catch (err) {
    console.warn('Erro ao carregar correcções RC:', err.message);
  }
}

async function editHrCell(el, activityId, field, currentValue) {
  // Se já está em edição, ignorar
  if (el.querySelector('input')) return;

  const corrections = appState.hrCorrections || {};
  const corrActual  = corrections[activityId] || {};
  const isCorrected = !!(field === 'avgHr' ? corrActual.avgHr : corrActual.maxHr);
  const label       = field === 'avgHr' ? 'RC Médio' : 'RC Máximo';

  // Substituir conteúdo da célula por input inline
  const prevHTML = el.innerHTML;
  el.innerHTML = `
    <span style="display:inline-flex;align-items:center;gap:4px">
      <input id="hr-edit-input"
        type="number" min="30" max="250"
        value="${currentValue || ''}"
        placeholder="bpm"
        style="width:52px;padding:2px 4px;font-size:12px;border:1px solid var(--orange);border-radius:4px;background:var(--paper2);color:var(--ink);font-family:'JetBrains Mono',monospace;-moz-appearance:textfield"
      >
      <button onclick="confirmHrEdit(event,'${activityId}','${field}','${label}')" style="background:var(--orange);border:none;border-radius:4px;color:#fff;padding:2px 6px;cursor:pointer;font-size:11px;font-weight:600">✓</button>
      <button onclick="cancelHrEdit(event,this,'${activityId}','${field}')" style="background:var(--paper3);border:1px solid var(--border);border-radius:4px;color:var(--muted);padding:2px 6px;cursor:pointer;font-size:11px">${isCorrected ? '🗑' : '✗'}</button>
    </span>`;

  // Focar e seleccionar
  const input = document.getElementById('hr-edit-input');
  if (input) { input.focus(); input.select(); }

  // Guardar o html anterior como atributo para cancelar
  el.dataset.prevHtml = prevHTML;
}

async function confirmHrEdit(e, activityId, field, label) {
  e.stopPropagation();
  const input = document.getElementById('hr-edit-input');
  if (!input) return;
  const val = input.value.trim();

  const corrections = appState.hrCorrections || {};
  const corrActual  = corrections[activityId] || {};

  // Vazio = apagar correcção deste campo
  if (!val) {
    delete corrActual[field];
    if (!Object.keys(corrActual).filter(k => k !== 'activityId' && k !== 'savedAt').length) {
      await fetch(`${API_BASE}/utils?recurso=hr`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId })
      });
      delete corrections[activityId];
    } else {
      await fetch(`${API_BASE}/utils?recurso=hr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId, ...corrActual })
      });
      corrections[activityId] = corrActual;
    }
    appState.hrCorrections = corrections;
    updateHistoryUI();
    showAlert('✅ Correcção de RC removida.', 'success');
    return;
  }

  const num = parseInt(val);
  if (isNaN(num) || num < 30 || num > 250) {
    showAlert('⚠️ Valor inválido. Introduz um RC entre 30 e 250 bpm.', 'error');
    return;
  }

  const payload = { activityId, ...corrActual, [field]: num };
  try {
    const res = await fetch(`${API_BASE}/utils?recurso=hr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Erro ao guardar');
    corrections[activityId] = { ...corrActual, [field]: num };
    appState.hrCorrections  = corrections;
    updateHistoryUI();
    showAlert(`✅ ${label} corrigido para ${num} bpm.`, 'success');
  } catch (err) {
    showAlert('❌ Erro ao guardar correcção: ' + err.message, 'error');
  }
}

async function cancelHrEdit(e, btn, activityId, field) {
  e.stopPropagation();
  const cell = btn.closest('td span') || btn.closest('span');
  const td   = btn.closest('td');

  // Se é lixo (apagar correcção existente)
  if (btn.textContent === '🗑') {
    const corrections = appState.hrCorrections || {};
    const corrActual  = corrections[activityId] || {};
    delete corrActual[field];
    if (!Object.keys(corrActual).filter(k => k !== 'activityId' && k !== 'savedAt').length) {
      await fetch(`${API_BASE}/utils?recurso=hr`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId })
      });
      delete corrections[activityId];
    } else {
      await fetch(`${API_BASE}/utils?recurso=hr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId, ...corrActual })
      });
      corrections[activityId] = corrActual;
    }
    appState.hrCorrections = corrections;
    updateHistoryUI();
    showAlert('✅ Correcção de RC removida.', 'success');
    return;
  }

  // Cancelar — restaurar HTML anterior
  if (td) {
    const spanEl = td.querySelector('span[data-prev-html]');
    if (spanEl && spanEl.dataset.prevHtml) spanEl.innerHTML = spanEl.dataset.prevHtml;
    else updateHistoryUI();
  } else {
    updateHistoryUI();
  }
}
function updateAnaliseUI() {
  const analise = appState.analise;
  const box     = document.getElementById('analise-box');
  if (!box) return;
  if (!analise) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const elGeral = document.getElementById('analise-geral');
  const elRec   = document.getElementById('analise-recomendacao');
  if (elGeral) elGeral.textContent = analise.analise_geral || '';
  if (elRec)   elRec.innerHTML = `<strong>💡 Recomendado: ${analise.recomendado || '—'}</strong><br><br>${analise.justificacao_detalhada || ''}`;
}

// ── Recommendations UI ────────────────────────────────────────────────────────
// ── Cores por tipo de treino para as barras de intervalo ──────────────────────
const ZONE_COLORS = {
  z1_recovery:  '#94a3b8',
  z2_endurance: '#22d3a0',
  z3_tempo:     '#3b82f6',
  z4_sweetspot: '#f59e0b',
  z5_threshold: '#f97316',
  z6_overunder: '#ef4444',
  z7_vo2max:    '#dc2626',
  z8_anaerobic: '#b91c1c',
  z9_sprint:    '#7f1d1d',
  warmup:       '#cbd5e1',
  recovery:     '#94a3b8',
  cooldown:     '#cbd5e1',
};

function buildIntervalBars(rec, height = 26) {
  if (!rec.rawIntervals || !rec.rawIntervals.length) return '';
  const total = rec.rawIntervals.reduce((s, i) => s + i.duracao, 0);
  const maxPct = Math.max(...rec.rawIntervals.map(i => i.ftp || 55));
  const bars = rec.rawIntervals.map(i => {
    const widthPct = (i.duracao / total) * 100;
    const barH     = Math.round((i.ftp / maxPct) * height);
    const color    = i.tipo === 'warmup' || i.tipo === 'cooldown'
      ? ZONE_COLORS.warmup
      : i.tipo === 'recovery'
      ? ZONE_COLORS.recovery
      : ZONE_COLORS[i.zona] || '#f97316';
    return `<div style="width:${widthPct.toFixed(1)}%;height:${barH}px;background:${color};border-radius:2px 2px 0 0;flex-shrink:0;min-width:3px"></div>`;
  }).join('');
  return `<div style="display:flex;gap:1.5px;height:${height}px;align-items:flex-end;width:100%">${bars}</div>`;
}


function calcHidratacao(rec) {
  const dur  = rec.duration || 60;
  const tipo = (rec.type || '').toLowerCase();
  const int  = rec.intensity || 70;

  // Hidratação ml/hora por intensidade
  const mlHora = int >= 100 ? 800 : int >= 88 ? 750 : int >= 76 ? 700 : int >= 65 ? 600 : 500;
  const mlTotal = Math.round((mlHora * dur / 60) / 50) * 50;

  // Hidratos g/hora — só acima de Z2 e duração relevante
  let hcHora = 0;
  if (int >= 65 && dur >= 45) {
    hcHora = dur > 90 ? (int >= 88 ? 90 : 60) : dur >= 60 ? (int >= 88 ? 60 : 45) : 30;
  }
  const hcTotal = hcHora > 0 ? Math.round(hcHora * dur / 60) : 0;

  // Sódio mg/hora — só para ≥60min
  let sodioTotal = 0;
  if (dur >= 60) {
    const sodioHora = int >= 88 ? 1000 : int >= 65 ? 700 : 500;
    sodioTotal = Math.round(sodioHora * dur / 60 / 50) * 50;
  }

  const partes = [`💧 ${mlTotal}ml`];
  if (hcTotal > 0) partes.push(`🍌 ${hcTotal}g HC`);
  if (sodioTotal > 0) partes.push(`🧂 ${sodioTotal}mg sódio`);

  return partes.join(' · ');
}

function buildRecCard(rec, icons) {
  const fallbackNote = rec.isFallback ? `<span class="fallback-badge">⚠️ fallback</span>` : '';
  const vizBars = buildIntervalBars(rec, 52);

  return `
    <div class="rtag">Recomendado hoje</div>
    <div class="rec-title">${icons[rec.type]||'🚴'} ${rec.title} ${fallbackNote}</div>
    ${vizBars ? `<div class="interval-viz">${vizBars}</div>` : ''}
    <div class="rec-struct">${rec.description}</div>
    ${rec.justificacao ? `<div class="card-justificacao">${rec.justificacao}</div>` : ''}
    ${rec.explicacao_blocos ? `
      <div class="logic-box">
        <div class="logic-lbl">💡 Lógica dos intervalos</div>
        <div class="logic-txt">${rec.explicacao_blocos}</div>
      </div>` : ''}
    <div class="rec-meta">
      <div class="meta-item"><div class="meta-lbl">Duração</div><div class="meta-val">${rec.duration}min</div></div>
      <div class="meta-item"><div class="meta-lbl">Potência</div><div class="meta-val">${rec.power}W</div></div>
      <div class="meta-item"><div class="meta-lbl">TSS</div><div class="meta-val">~${rec.tss}</div></div>
      <div class="meta-item"><div class="meta-lbl">Intensidade</div><div class="meta-val">${rec.intensity}%</div></div>
    </div>
    <div style="font-size:12px;color:var(--muted);padding:8px 0;border-top:1px solid var(--border);margin-top:4px;line-height:1.6">${calcHidratacao(rec)}</div>
    <div class="btn-row">
      <button class="btn-amber" onclick="downloadZWOV2(${rec.id})">📥 Exportar .zwo</button>
      <button class="btn-ghost" id="btn-upload-${rec.id}" onclick="uploadToMyWhooshV2(${rec.id})">📤 Enviar para MyWhoosh</button>
    </div>
    <div class="upload-status" id="upload-status-${rec.id}"></div>`;
}

// ── Análise + Recomendações ───────────────────────────────────────────────────

// ── Last sync ─────────────────────────────────────────────────────────────────
function updateLastSyncUI() {
  document.getElementById('last-sync-time').textContent = formatDateTime(appState.lastAnalysis);
}

// ── Auto análise ──────────────────────────────────────────────────────────────
function checkAutoAnalysis() {
  const now = new Date();
  if (now.getHours() < CONFIG.autoAnalyzeHour) return;
  if (appState.lastAnalysis) {
    if (new Date(appState.lastAnalysis).toDateString() === now.toDateString()) return;
  }
  if (getActiveFtp()) analyzeAndRecommendV2();
}

// ── Init ──────────────────────────────────────────────────────────────────────
function onCadenciaCheckboxChange(qual) {
  const chkBaixa = document.getElementById('chk-cadencia-baixa');
  const chkAlta  = document.getElementById('chk-cadencia-alta');
  if (qual === 'baixa' && chkBaixa.checked) { chkAlta.checked = false; localStorage.setItem('focoCadencia', 'baixa'); }
  else if (qual === 'alta' && chkAlta.checked) { chkBaixa.checked = false; localStorage.setItem('focoCadencia', 'alta'); }
  else { localStorage.removeItem('focoCadencia'); }
}

document.addEventListener('DOMContentLoaded', async () => {
  loadState();
  renderEftpBadge();

  if (appState.selectedDuration)
    document.getElementById('duration-select').value = appState.selectedDuration;

  // Restaurar estado da checkbox Sono
  const chkSono = document.getElementById('chk-sono');
  if (chkSono) chkSono.checked = localStorage.getItem('usarSono') === 'true';

  // Restaurar estado do foco de cadência
  const focoCadenciaGuardado = localStorage.getItem('focoCadencia');
  const chkCadBaixa = document.getElementById('chk-cadencia-baixa');
  const chkCadAlta  = document.getElementById('chk-cadencia-alta');
  if (chkCadBaixa) chkCadBaixa.checked = focoCadenciaGuardado === 'baixa';
  if (chkCadAlta)  chkCadAlta.checked  = focoCadenciaGuardado === 'alta';

  syncFtpToInput();
  if (appState.athleteData) { updateStatsUI(); updateHistoryUI(); }
  if (appState.analise)     updateAnaliseUI();
  // Resumo semanal — preencher estatísticas e texto guardado
  setTimeout(() => {
    atualizarResumoSemanalStats();
    const elIA = document.getElementById('resumo-semanal-ia');
    if (elIA && appState.resumoSemanalTexto) {
      elIA.textContent   = appState.resumoSemanalTexto;
      elIA.style.fontStyle = 'italic';
    }
  }, 500);
  renderWeeklyHeaderFromState();
  checkOverreaching();
  checkDestreino();
  checkPlateau();
  carregarProva();
  if ((appState.recommendationsV2||[]).length) updateRecommendationsUIV2();
  updateLastSyncUI();

  // FTP manual
  document.getElementById('ftp-input').addEventListener('change', e => {
    const v = parseInt(e.target.value);
    if (v >= 100 && v <= 500) {
      appState.manualFtp = v;
      document.getElementById('ftp-status').textContent = '✏️ manual';
      document.getElementById('ftp-status').className   = 'ftp-status manual';
      document.getElementById('stat-ftp').textContent     = `${v}<span style="font-size:13px;color:var(--text-4)">W</span>`;
      saveState();
      renderEftpBadge();
    } else if (!e.target.value) {
      appState.manualFtp = null;
      syncFtpToInput();
      saveState();
      renderEftpBadge();
    }
  });

  // Duração
  document.getElementById('duration-select').addEventListener('change', e => {
    appState.selectedDuration = parseInt(e.target.value);
    saveState();
  });

  // API selector e contadores
  initApiSelector();
  loadApiCounters();

  // Sincronizar dados em background
  try { await fetchIntervalsData(); } catch(e) {}

  // Carregar correcções de RC
  loadHrCorrections();

  checkAutoAnalysis();
});

// ── MyWhoosh Workouts ─────────────────────────────────────────────────────────
let myWhooshState = { workouts: [], whooshId: null };

async function loadMyWhooshWorkouts() {
  const btn   = document.getElementById('btn-refresh-mywhoosh');
  const tbody = document.getElementById('mywhoosh-tbody');

  btn.disabled    = true;
  btn.textContent = '⏳ A carregar...';
  tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:2rem;color:var(--text-3)">A carregar treinos do MyWhoosh...</td></tr>';

  try {
    const res  = await fetch(`${API_BASE}/mywhoosh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, action: 'list' })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');

    myWhooshState.workouts = data.workouts || [];
    myWhooshState.whooshId = data.whooshId;
    renderMyWhooshTable();

  } catch(err) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:1.5rem;color:#fca5a5">❌ ${err.message}</td></tr>`;
  } finally {
    btn.disabled    = false;
    btn.textContent = '🔄 Actualizar';
  }
}

function renderMyWhooshTable() {
  const tbody    = document.getElementById('mywhoosh-tbody');
  const workouts = myWhooshState.workouts;

  if (!workouts.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:2rem;color:var(--text-3)">Sem treinos custom no MyWhoosh</td></tr>';
    return;
  }

  tbody.innerHTML = workouts.map((w, idx) => {
    const durStr = w.duration ? formatDuration(w.duration) : '—';
    const tssStr = w.tss ? Math.round(w.tss) : '—';
    return `
    <tr id="mywhoosh-row-${idx}">
      <td style="color:var(--text-2)">${w.name}</td>
      <td style="text-align:center;color:var(--text-2)">${durStr}</td>
      <td style="text-align:center;color:var(--text-2)">${tssStr}</td>
      <td style="text-align:right">
        <button class="btn-delete" onclick="confirmDelete(${idx})">Eliminar</button>
      </td>
    </tr>`;
  }).join('');
}

let pendingDeleteIdx = null;

function confirmDelete(idx) {
  const workout = myWhooshState.workouts[idx];
  if (!workout) return;

  pendingDeleteIdx = idx;
  document.getElementById('modal-workout-name').textContent =
    `"${workout.name}" será eliminado do MyWhoosh. Esta acção não pode ser revertida.`;
  document.getElementById('modal-confirm').style.display = 'flex';
  document.getElementById('modal-btn-confirm').onclick = () => executeDelete(idx);
}

function closeModal() {
  document.getElementById('modal-confirm').style.display = 'none';
  pendingDeleteIdx = null;
}

async function executeDelete(idx) {
  closeModal();

  const workout = myWhooshState.workouts[idx];
  if (!workout) return;

  const row = document.getElementById(`mywhoosh-row-${idx}`);
  if (row) {
    row.style.opacity = '0.4';
    row.querySelector('.btn-delete').disabled = true;
    row.querySelector('.btn-delete').textContent = '⏳';
  }

  try {
    const res  = await fetch(`${API_BASE}/mywhoosh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret:    CONFIG.uploadSecret,
        action:    'delete',
        workoutId: workout.id || workout.fileName,
        whooshId:  myWhooshState.whooshId
      })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro ao eliminar');

    // Remover da lista local
    myWhooshState.workouts.splice(idx, 1);
    renderMyWhooshTable();
    showAlert(`✅ "${workout.name}" eliminado do MyWhoosh.`, 'success');

  } catch(err) {
    if (row) {
      row.style.opacity = '1';
      row.querySelector('.btn-delete').disabled = false;
      row.querySelector('.btn-delete').textContent = 'Eliminar';
    }
    showAlert('Erro ao eliminar: ' + err.message);
  }
}

// Fechar modal ao clicar fora
document.addEventListener('click', (e) => {
  if (e.target.id === 'modal-confirm') closeModal();
});

// ═══════════════════════════════════════════════════════════
// ── TAB SYSTEM ──────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════
function switchTab(tab) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`tab-${tab}`).classList.add('active');
  document.querySelector(`.tab-btn[onclick*="${tab}"]`).classList.add('active');
  if (tab === 'features') renderFeatures();
  if (tab === 'instagram') renderInstagramTab();
}

// ═══════════════════════════════════════════════════════════
// ── FEATURES — ponto de entrada ─────────────────────────────
// ═══════════════════════════════════════════════════════════
let featuresRendered = false;
let calWeekOffset   = 0; // 0 = semana actual

let _pesoChart = null;

function renderPesoChart() {
  const canvas  = document.getElementById('peso-chart');
  const empty   = document.getElementById('peso-empty');
  if (!canvas || !empty) return;

  const weightHistory = appState.weightHistory || [];
  const workouts      = appState.workouts || [];

  if (!weightHistory.length) {
    canvas.style.display = 'none';
    empty.style.display  = 'block';
    return;
  }

  canvas.style.display = 'block';
  empty.style.display  = 'none';

  // Calcular TSS semanal por semana
  const tssMap = {};
  workouts.forEach(w => {
    const d = new Date(w.start_date_local);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // início da semana (segunda)
    const key = d.toISOString().split('T')[0];
    tssMap[key] = (tssMap[key] || 0) + (w.icu_training_load || 0);
  });

  // Labels = datas do peso
  const labels  = weightHistory.map(w => {
    const d = new Date(w.date + 'T00:00:00');
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`;
  });
  const pesoDados = weightHistory.map(w => w.weight);

  // TSS por data (semana correspondente)
  const tssDados = weightHistory.map(w => {
    const d = new Date(w.date + 'T00:00:00');
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const key = d.toISOString().split('T')[0];
    return tssMap[key] || 0;
  });

  if (_pesoChart) { _pesoChart.destroy(); _pesoChart = null; }

  _pesoChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'TSS semanal',
          data: tssDados,
          backgroundColor: 'rgba(59,130,246,0.35)',
          borderColor: 'rgba(59,130,246,0.7)',
          borderWidth: 1,
          yAxisID: 'yTss',
          order: 2
        },
        {
          label: 'Peso (kg)',
          data: pesoDados,
          type: 'line',
          borderColor: '#F59E0B',
          backgroundColor: 'rgba(245,158,11,0.1)',
          borderWidth: 2,
          pointRadius: 3,
          pointBackgroundColor: '#F59E0B',
          tension: 0.3,
          yAxisID: 'yPeso',
          order: 1
        }
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: '#94a3b8', font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: ctx => ctx.dataset.label === 'Peso (kg)'
              ? `Peso: ${ctx.raw} kg`
              : `TSS: ${Math.round(ctx.raw)}`
          }
        }
      },
      scales: {
        x: { ticks: { color: '#64748b', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.05)' } },
        yPeso: {
          position: 'left',
          ticks: { color: '#F59E0B', font: { size: 10 }, callback: v => `${v}kg` },
          grid: { color: 'rgba(255,255,255,0.05)' }
        },
        yTss: {
          position: 'right',
          ticks: { color: '#3b82f6', font: { size: 10 } },
          grid: { display: false }
        }
      }
    }
  });
}

function renderFeatures() {
  renderHorasTreino();
  horasAutoCrossfit();
  renderCalendarioMes();
  renderMetrics();
  renderWeeklyTable();
  renderVolumeChart();
  renderFitnessChart();
  renderFtpChart();
  renderCalendar();
  renderPesoChart();
  renderTsbForecast();

  // Fase de treino
  const fase = detectTrainingPhase();
  const faseEl = document.getElementById('feat-fase');
  const faseSubEl = document.getElementById('feat-fase-sub');
  if (faseEl) { faseEl.textContent = fase.fase; faseEl.style.color = fase.color; }
  if (faseSubEl) faseSubEl.textContent = fase.sub;
}

// ═══════════════════════════════════════════════════════════
// ── 1. DIAS DESDE TREINO INTENSO ────────────────────────────
// ═══════════════════════════════════════════════════════════
function renderMetrics() {
  const workouts = appState.workouts || [];
  const today    = new Date(); today.setHours(0,0,0,0);

  // Nº 1 — dias desde último treino intenso (IF > 0.88)
  const lastIntense = workouts
    .filter(w => w.icu_intensity && w.icu_intensity >= 0.88)
    .sort((a, b) => new Date(b.start_date_local) - new Date(a.start_date_local))[0];

  const daysEl = document.getElementById('feat-days-intense');
  if (lastIntense) {
    const d = Math.floor((today - new Date(lastIntense.start_date_local)) / 86400000);
    daysEl.textContent = d;
    daysEl.className   = `metric-val ${d <= 1 ? 'red' : d <= 3 ? 'amber' : 'green'}`;
  } else {
    daysEl.textContent = '---';
    daysEl.className   = 'metric-val';
  }

  // Nº 2 — carga semanal vs anterior
  const startThisWeek = new Date(today);
  startThisWeek.setDate(today.getDate() - today.getDay() + (today.getDay() === 0 ? -6 : 1));
  const startLastWeek = new Date(startThisWeek);
  startLastWeek.setDate(startThisWeek.getDate() - 7);
  const endLastWeek = new Date(startThisWeek);

  const tssThis = workouts.filter(w => new Date(w.start_date_local) >= startThisWeek)
    .reduce((s, w) => s + (w.icu_training_load || 0), 0);
  const tssLast = workouts.filter(w => {
    const d = new Date(w.start_date_local);
    return d >= startLastWeek && d < endLastWeek;
  }).reduce((s, w) => s + (w.icu_training_load || 0), 0);

  const deltaEl    = document.getElementById('feat-load-delta');
  const deltaSubEl = document.getElementById('feat-load-delta-sub');
  if (tssLast > 0) {
    const pct  = Math.round(((tssThis - tssLast) / tssLast) * 100);
    const sign = pct >= 0 ? '+' : '';
    deltaEl.textContent    = `${sign}${pct}%`;
    deltaEl.className      = `metric-val ${pct > 15 ? 'red' : pct > 5 ? 'amber' : 'green'}`;
    deltaSubEl.textContent = `Esta semana: ${Math.round(tssThis)} TSS | Anterior: ${Math.round(tssLast)} TSS`;
  } else {
    deltaEl.textContent    = tssThis > 0 ? `${Math.round(tssThis)} TSS` : '---';
    deltaEl.className      = 'metric-val';
    deltaSubEl.textContent = 'Sem dados da semana anterior';
  }

}

// ═══════════════════════════════════════════════════════════
// ── 4. GRÁFICO CTL / ATL / TSB ──────────────────────────────
// ═══════════════════════════════════════════════════════════
let chartFitness = null;
function renderFitnessChart() {
  const days     = parseInt(document.getElementById('chart-fitness-days')?.value || 30);
  const workouts = appState.workouts || [];
  const a        = appState.athleteData;
  if (!a) return;

  const today = new Date(); today.setHours(0,0,0,0);
  const labels = [], ctlData = [], atlData = [], tsbData = [];

  // Simular CTL/ATL histórico a partir dos treinos
  // Usar valores actuais como âncora e calcular para trás
  let ctl = a.ctl || 0;
  let atl = a.atl || 0;

  // Construir TSS por dia (últimos N dias)
  const tssByDay = {};
  workouts.forEach(w => {
    const d = new Date(w.start_date_local);
    d.setHours(0,0,0,0);
    const key = d.toISOString().split('T')[0];
    tssByDay[key] = (tssByDay[key] || 0) + (w.icu_training_load || 0);
  });

  // Calcular CTL/ATL para cada dia (de hoje para trás, depois inverter)
  const dayPoints = [];
  for (let i = 0; i < days; i++) {
    const d   = new Date(today.getTime() - i * 86400000);
    const key = d.toISOString().split('T')[0];
    dayPoints.unshift({ date: d, key, tss: tssByDay[key] || 0 });
  }

  // Forward pass a partir de valores actuais aproximados
  let runCtl = Math.max(ctl - days * 0.1, 20);
  let runAtl = Math.max(atl - days * 0.5, 10);
  dayPoints.forEach(dp => {
    runCtl = runCtl + (dp.tss - runCtl) / 42;
    runAtl = runAtl + (dp.tss - runAtl) / 7;
    labels.push(dp.date.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }));
    ctlData.push(parseFloat(runCtl.toFixed(1)));
    atlData.push(parseFloat(runAtl.toFixed(1)));
    tsbData.push(parseFloat((runCtl - runAtl).toFixed(1)));
  });

  const ctx = document.getElementById('chart-fitness').getContext('2d');
  if (chartFitness) chartFitness.destroy();
  chartFitness = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'CTL — fitness', data: ctlData, borderColor: '#F59E0B', backgroundColor: 'rgba(245,158,11,0.08)', borderWidth: 2, pointRadius: 0, tension: 0.3 },
        { label: 'ATL — fadiga',  data: atlData, borderColor: '#f87171', backgroundColor: 'rgba(248,113,113,0.08)', borderWidth: 2, pointRadius: 0, tension: 0.3 },
        { label: 'TSB — forma',   data: tsbData, borderColor: '#4ade80', backgroundColor: 'rgba(74,222,128,0.06)', borderWidth: 1.5, pointRadius: 0, tension: 0.3, borderDash: [4,3] }
      ]
    },
    options: chartOptions({ yLabel: '', zero: true })
  });
}

// ═══════════════════════════════════════════════════════════
// ── 6. GRÁFICO EVOLUÇÃO FTP/eFTP ────────────────────────────
// ═══════════════════════════════════════════════════════════
let chartFtp = null;
function renderFtpChart() {
  // Usar histórico de FTP guardado no localStorage
  const ftpHistory = JSON.parse(localStorage.getItem('ftp_history') || '[]');
  const currentFtp = appState.athleteData?.ftp;
  const today      = new Date().toISOString().split('T')[0];

  // Guardar FTP actual se ainda não existe para hoje
  if (currentFtp && (!ftpHistory.length || ftpHistory[ftpHistory.length-1].date !== today)) {
    ftpHistory.push({ date: today, ftp: currentFtp, eftp: appState.athleteData?.eftp || null });
    if (ftpHistory.length > 180) ftpHistory.shift();
    localStorage.setItem('ftp_history', JSON.stringify(ftpHistory));
  }

  const emptyEl = document.getElementById('chart-ftp-empty');
  if (ftpHistory.length < 2) {
    emptyEl.style.display = '';
    document.getElementById('chart-ftp').style.display = 'none';
    return;
  }
  emptyEl.style.display = 'none';
  document.getElementById('chart-ftp').style.display = '';

  const labels  = ftpHistory.map(p => p.date.slice(5));
  const ftpData = ftpHistory.map(p => p.ftp);
  const eftpData= ftpHistory.map(p => p.eftp);

  const ctx = document.getElementById('chart-ftp').getContext('2d');
  if (chartFtp) chartFtp.destroy();
  chartFtp = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'FTP', data: ftpData, borderColor: '#F59E0B', backgroundColor: 'rgba(245,158,11,0.08)', borderWidth: 2, pointRadius: 3, tension: 0.2 },
        { label: 'eFTP', data: eftpData, borderColor: '#94a3b8', backgroundColor: 'transparent', borderWidth: 1.5, pointRadius: 2, tension: 0.2, borderDash: [4,3] }
      ]
    },
    options: chartOptions({ yLabel: 'W' })
  });
}

// ═══════════════════════════════════════════════════════════
// ── 9. CALENDÁRIO SEMANAL ───────────────────────────────────
// ═══════════════════════════════════════════════════════════
function calNav(dir) {
  calWeekOffset += dir;
  renderCalendar();
}

function renderCalendar() {
  const today    = new Date(); today.setHours(0,0,0,0);
  const workouts = appState.workouts || [];

  // Segunda-feira da semana actual + offset
  const monday = new Date(today);
  const day    = today.getDay() === 0 ? 6 : today.getDay() - 1;
  monday.setDate(today.getDate() - day + calWeekOffset * 7);

  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);

  // Título
  const fmt = d => d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
  document.getElementById('cal-title').textContent = `${fmt(monday)} — ${fmt(sunday)}`;

  // Botão "›" desactivado se já na semana actual ou futura
  document.querySelector('.cal-nav-btn:last-child').disabled = calWeekOffset >= 0;

  const grid = document.getElementById('cal-grid');
  const days = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
  grid.innerHTML = '';

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const isToday = d.getTime() === today.getTime();
    const isFuture = d > today;

    // Treinos neste dia
    const dayWorkouts = workouts.filter(w => {
      const wd = new Date(w.start_date_local); wd.setHours(0,0,0,0);
      return wd.getTime() === d.getTime();
    });

    const el = document.createElement('div');
    el.className = `cal-day${isToday ? ' today' : ''}`;

    let inner = `<div class="cal-day-name">${days[i]}</div><div class="cal-day-num">${d.getDate()}</div>`;

    if (dayWorkouts.length) {
      dayWorkouts.forEach(w => {
        const tss  = Math.round(w.icu_training_load || 0);
        const mins = Math.round((w.moving_time || w.elapsed_time || 0) / 60);
        inner += `<div class="cal-workout done" title="${w.name || 'Treino'}">${mins}min · ${tss}TSS</div>`;
      });
    } else if (!isFuture) {
      inner += `<div class="cal-workout rest">Descanso</div>`;
    }

    // Se é hoje e há recomendação da IA
    if (isToday && appState.recommendations?.length) {
      const rec = appState.recommendations.find(r => r.isRecomendado);
      if (rec && !dayWorkouts.length) {
        inner += `<div class="cal-workout" style="background:rgba(245,158,11,0.15);color:var(--amber)">IA: ${rec.title}</div>`;
      }
    }

    el.innerHTML = inner;
    grid.appendChild(el);
  }
}

// ═══════════════════════════════════════════════════════════
// ── 12. PREVISÃO TSB 7 DIAS ─────────────────────────────────
// ═══════════════════════════════════════════════════════════
function renderTsbForecast() {
  const container = document.getElementById('feat-tsb-forecast');
  const a         = appState.athleteData;
  const recs      = appState.recommendations;

  if (!a || !recs?.length) {
    container.innerHTML = '<div style="color:var(--text-3);font-size:12px;text-align:center;padding:20px 0">Gera uma análise para ver a previsão</div>';
    return;
  }

  const rec    = recs.find(r => r.isRecomendado) || recs[0];
  let ctl = a.ctl || 0;
  let atl = a.atl || 0;

  const days = ['Hoje','Amanhã','D+2','D+3','D+4','D+5','D+6'];
  const html = days.map((label, i) => {
    // Hoje: se fizer o treino recomendado
    // Restantes: assumir padrão baseado no TSS médio das últimas 2 semanas
    const workouts   = appState.workouts || [];
    const avgTss     = workouts.slice(0, 14).reduce((s, w) => s + (w.icu_training_load || 0), 0) / Math.max(workouts.slice(0,14).length, 1);
    const tssToday   = i === 0 ? (rec.tss || 0) : (i % 3 === 0 ? 0 : avgTss * 0.6); // padrão: 2 em 3 dias treino, 1 descanso

    ctl = ctl + (tssToday - ctl) / 42;
    atl = atl + (tssToday - atl) / 7;
    const tsb = parseFloat((ctl - atl).toFixed(1));

    const cls = tsb > 5 ? 'positive' : tsb < -10 ? 'negative' : 'neutral';
    const sign = tsb > 0 ? '+' : '';

    return `<div class="tsb-day">
      <div class="tsb-day-name">${label}</div>
      <div class="tsb-day-val ${cls}">${sign}${tsb}</div>
    </div>`;
  }).join('');

  container.innerHTML = `<div class="tsb-forecast">${html}</div>
    <div style="font-size:10px;color:var(--text-4);margin-top:8px">* Assumindo treino recomendado hoje + padrão médio dos próximos dias</div>`;
}

// ═══════════════════════════════════════════════════════════
// ── CHART OPTIONS HELPER ────────────────────────────────────
// ═══════════════════════════════════════════════════════════
function chartOptions({ yLabel = '', zero = false } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: true,
    interaction: { intersect: false, mode: 'index' },
    scales: {
      x: {
        grid: { color: 'rgba(12,12,16,0.06)' },
        ticks: { color: 'rgba(12,12,16,0.4)', font: { size: 11 }, maxTicksLimit: 8 }
      },
      y: {
        grid: { color: 'rgba(12,12,16,0.06)' },
        ticks: { color: 'rgba(12,12,16,0.4)', font: { size: 11 } },
        title: { display: !!yLabel, text: yLabel, color: 'rgba(12,12,16,0.3)', font: { size: 10 } },
        beginAtZero: zero
      }
    },
    plugins: {
      legend: {
        display: true,
        labels: { color: 'rgba(12,12,16,0.55)', font: { size: 12 }, boxWidth: 12, padding: 12 }
      },
      tooltip: {
        backgroundColor: 'rgba(17,17,24,0.95)',
        borderColor: 'rgba(255,255,255,0.1)', borderWidth: 0.5,
        titleColor: 'rgba(245,242,235,0.9)', bodyColor: 'rgba(245,242,235,0.7)',
        titleFont: { size: 11 }, bodyFont: { size: 11 }, padding: 10
      }
    }
  };
}

// ═══════════════════════════════════════════════════════════
// ── TABELA SEMANAL — Km & Altimetria ────────────────────────
// ═══════════════════════════════════════════════════════════

function renderWeeklyTable() {
  const workouts = appState.workouts || [];
  if (!workouts.length) return;

  const tbody      = document.getElementById('weekly-tbody');
  const yearSelect = document.getElementById('weekly-year-select');
  if (!tbody || !yearSelect) return;
  const modeEl = document.getElementById('weekly-mode');
  const mode   = modeEl ? (modeEl.value === 'semana' ? 'semana' : 'mes') : 'semana';
  const thPer  = document.getElementById('weekly-th-periodo');
  if (thPer) thPer.textContent = mode === 'mes' ? 'Mês' : 'Semana';

  // Semana começa no domingo (getDay() === 0)
  function getWeekStart(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    const day = d.getDay(); // 0=Dom, 1=Seg, ...
    d.setDate(d.getDate() - day);
    return d;
  }

  function getWeekEnd(weekStart) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 6);
    d.setHours(23, 59, 59, 999);
    return d;
  }

  function fmtDate(d) {
    return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
  }

  function fmtDuration(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return h > 0 ? `${h}h${m > 0 ? m + 'min' : ''}` : `${m}min`;
  }

  // Descobrir anos disponíveis
  const years = [...new Set(workouts.map(w =>
    new Date(w.start_date_local).getFullYear()
  ))].sort((a, b) => b - a);

  // Popular dropdown anos (só se vazio)
  if (yearSelect.options.length === 0) {
    years.forEach(y => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      yearSelect.appendChild(opt);
    });
  }

  const selectedYear = parseInt(yearSelect.value) || years[0];

  // Filtrar workouts do ano seleccionado
  const yearWorkouts = workouts.filter(w =>
    new Date(w.start_date_local).getFullYear() === selectedYear
  );

  // Agrupar por semana (domingo a sábado)
  const weekMap = new Map();

  yearWorkouts.forEach(w => {
    const d         = new Date(w.start_date_local);
    const weekStart = getWeekStart(d);
    const key       = weekStart.toISOString().split('T')[0];

    if (!weekMap.has(key)) {
      weekMap.set(key, {
        weekStart,
        weekEnd: getWeekEnd(weekStart),
        km:   0,
        elev: 0,
        tss:  0,
        time: 0,
        acts: 0
      });
    }
    const entry = weekMap.get(key);
    entry.km   += (w.distance || 0) / 1000;
    entry.elev += (w.total_elevation_gain || 0);
    entry.tss  += (w.icu_training_load || 0);
    entry.time += (w.moving_time || w.elapsed_time || 0);
    entry.acts += 1;
  });

  // Ordenar por semana (mais recente primeiro)
  const weeks = [...weekMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([, v]) => v);

  // Semana actual
  const today         = new Date();
  const thisWeekStart = getWeekStart(today);
  const thisWeek      = weeks.find(w =>
    w.weekStart.getTime() === thisWeekStart.getTime()
  );

  // Actualizar cabeçalho semana actual (Features)
  const header = document.getElementById('weekly-current-header');
  const hdrWeek = document.getElementById('header-week');

  function setWeekData(w, isEmpty) {
    const range = isEmpty
      ? `${fmtDate(thisWeekStart)} – ${fmtDate(getWeekEnd(thisWeekStart))}`
      : `${fmtDate(w.weekStart)} – ${fmtDate(w.weekEnd)}`;
    const km   = isEmpty ? '0 km'  : w.km.toFixed(1) + ' km';
    const elev = isEmpty ? '0 m'   : Math.round(w.elev) + ' m';
    const acts = isEmpty ? '0'     : w.acts;
    const tss  = isEmpty ? '0'     : Math.round(w.tss);
    const time = isEmpty ? '0min'  : (w.time > 0 ? fmtDuration(w.time) : '0min');

    // Features header
    if (header) {
      header.style.display = 'flex';
      document.getElementById('weekly-current-range').textContent = range;
      document.getElementById('weekly-current-km').textContent    = km;
      document.getElementById('weekly-current-elev').textContent  = elev;
      document.getElementById('weekly-current-acts').textContent  = acts;
      document.getElementById('weekly-current-tss').textContent   = tss;
      document.getElementById('weekly-current-time').textContent  = time;
    }

    // Global header (desktop)
    if (hdrWeek) {
      hdrWeek.style.display = 'flex';
      document.getElementById('hw-range').textContent = range;
      document.getElementById('hw-km').textContent    = km;
      document.getElementById('hw-elev').textContent  = elev;
      document.getElementById('hw-acts').textContent  = acts;
      document.getElementById('hw-tss').textContent   = tss;
      document.getElementById('hw-time').textContent  = time;
    }
  }

  if (thisWeek) {
    setWeekData(thisWeek, false);
  } else if (selectedYear === today.getFullYear()) {
    setWeekData(null, true);
  } else {
    if (header) header.style.display = 'none';
    if (hdrWeek) hdrWeek.style.display = 'none';
  }

  // Calcular totais do ano
  const totalKm   = weeks.reduce((s, w) => s + w.km,   0);
  const totalElev = weeks.reduce((s, w) => s + w.elev, 0);
  const totalTss  = weeks.reduce((s, w) => s + w.tss,  0);
  const totalTime = weeks.reduce((s, w) => s + w.time, 0);
  const totalActs = weeks.reduce((s, w) => s + w.acts, 0);

  if (!weeks.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:2rem;color:var(--muted)">Sem dados para ${selectedYear}</td></tr>`;
    return;
  }

  // Linhas da tabela: semanas (domingo a sábado) ou meses
  let rows;
  if (mode === 'mes') {
    const monthMap = new Map();
    yearWorkouts.forEach(w => {
      const key = (w.start_date_local || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(key)) return;
      if (!monthMap.has(key)) {
        const [y, m] = key.split('-').map(Number);
        const nome = new Date(y, m - 1, 1, 12).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
        monthMap.set(key, { key, label: nome.charAt(0).toUpperCase() + nome.slice(1), km: 0, elev: 0, tss: 0, time: 0, acts: 0 });
      }
      const e = monthMap.get(key);
      e.km   += (w.distance || 0) / 1000;
      e.elev += (w.total_elevation_gain || 0);
      e.tss  += (w.icu_training_load || 0);
      e.time += (w.moving_time || w.elapsed_time || 0);
      e.acts += 1;
    });
    const keyHoje = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    rows = [...monthMap.values()].sort((a, b) => b.key.localeCompare(a.key)).map(m => ({ ...m, isCurrent: m.key === keyHoje }));
  } else {
    rows = weeks.map(w => ({
      ...w,
      label: `${fmtDate(w.weekStart)} – ${fmtDate(w.weekEnd)}`,
      isCurrent: !!(thisWeek && w.weekStart.getTime() === thisWeek.weekStart.getTime())
    }));
  }

  // Máximo de km para barra visual
  const maxKm = Math.max(...rows.map(r => r.km));

  tbody.innerHTML = rows.map(w => {
    const isCurrent = w.isCurrent;
    const barW      = maxKm > 0 ? (w.km / maxKm * 100).toFixed(0) : 0;
    const rowStyle  = isCurrent
      ? 'background:var(--orange-dim);'
      : '';

    return `<tr style="${rowStyle}">
      <td style="font-family:'JetBrains Mono',monospace;font-size:11px;white-space:nowrap">
        ${isCurrent ? '<span style="color:var(--orange);font-weight:600">▶ </span>' : ''}
        ${w.label}
      </td>
      <td style="text-align:right">
        <div style="display:flex;align-items:center;gap:6px;justify-content:flex-end">
          <div style="width:40px;height:3px;background:var(--border);border-radius:1px;overflow:hidden">
            <div style="width:${barW}%;height:100%;background:var(--orange);border-radius:1px"></div>
          </div>
          <span style="font-weight:600;color:var(--ink);font-size:12px;min-width:52px;text-align:right">${w.km.toFixed(1)} km</span>
        </div>
      </td>
      <td style="text-align:right;font-size:12px;color:var(--muted2)">${Math.round(w.elev) > 0 ? Math.round(w.elev) + ' m' : '—'}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2)">${w.acts}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2)">${Math.round(w.tss)}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2);font-family:'JetBrains Mono',monospace">${w.time > 0 ? fmtDuration(w.time) : '—'}</td>
    </tr>`;
  }).join('') + `
    <tr style="background:var(--paper3);font-weight:600">
      <td style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">TOTAL ${selectedYear}</td>
      <td style="text-align:right;font-size:12px;color:var(--orange);font-weight:700">${totalKm.toFixed(1)} km</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2);font-weight:600">${Math.round(totalElev) > 0 ? Math.round(totalElev) + ' m' : '—'}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2)">${totalActs}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2)">${Math.round(totalTss)}</td>
      <td style="text-align:right;font-size:12px;color:var(--muted2);font-family:'JetBrains Mono',monospace">${totalTime > 0 ? fmtDuration(totalTime) : '—'}</td>
    </tr>`;
}

// Popular header global com dados da semana actual (chamado após sync)
function renderWeeklyHeaderFromState() {
  const workouts = appState.workouts || [];
  if (!workouts.length) return;

  function getWeekStart(date) {
    const d = new Date(date); d.setHours(0,0,0,0);
    d.setDate(d.getDate() - d.getDay()); return d;
  }
  function getWeekEnd(ws) {
    const d = new Date(ws); d.setDate(d.getDate() + 6); d.setHours(23,59,59,999); return d;
  }
  function fmtDate(d) {
    return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
  }
  function fmtDuration(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return h > 0 ? `${h}h${m > 0 ? m + 'min' : ''}` : `${m}min`;
  }

  const today     = new Date(); today.setHours(0,0,0,0);
  const wsStart   = getWeekStart(today);
  const wsEnd     = getWeekEnd(wsStart);

  const thisWeekWorkouts = workouts.filter(w => {
    const d = new Date(w.start_date_local); d.setHours(0,0,0,0);
    return d >= wsStart && d <= wsEnd;
  });

  const km   = thisWeekWorkouts.reduce((s, w) => s + (w.distance||0)/1000, 0);
  const elev = thisWeekWorkouts.reduce((s, w) => s + (w.total_elevation_gain||0), 0);
  const tss  = thisWeekWorkouts.reduce((s, w) => s + (w.icu_training_load||0), 0);
  const time = thisWeekWorkouts.reduce((s, w) => s + (w.moving_time || w.elapsed_time || 0), 0);
  const acts = thisWeekWorkouts.length;

  const hdrWeek = document.getElementById('header-week');
  if (!hdrWeek) return;

  hdrWeek.style.display = 'flex';
  document.getElementById('hw-range').textContent = `${fmtDate(wsStart)} – ${fmtDate(wsEnd)}`;
  document.getElementById('hw-km').textContent    = km.toFixed(1) + ' km';
  document.getElementById('hw-elev').textContent  = Math.round(elev) + ' m';
  document.getElementById('hw-acts').textContent  = acts;
  document.getElementById('hw-tss').textContent   = Math.round(tss);
  document.getElementById('hw-time').textContent  = time > 0 ? fmtDuration(time) : '0min';
}

// ═══════════════════════════════════════════════════════════
// ── ALERTA OVERREACHING ─────────────────────────────────────
// ═══════════════════════════════════════════════════════════
function checkOverreaching() {
  const a       = appState.athleteData;
  const banner  = document.getElementById('overreaching-banner');
  const title   = document.getElementById('overreaching-title');
  const msg     = document.getElementById('overreaching-msg');
  if (!a || !banner) return;

  const tsb      = Math.round((a.ctl || 0) - (a.atl || 0));
  const rampRate = a.rampRate || 0;
  const alerts   = [];

  if (rampRate > 7) {
    alerts.push(`Ramp Rate de <strong>${rampRate.toFixed(1)} CTL/semana</strong> — carga a aumentar demasiado rápido. Risco elevado de lesão ou overtraining.`);
  } else if (rampRate > 5) {
    alerts.push(`Ramp Rate de <strong>${rampRate.toFixed(1)} CTL/semana</strong> — acima do recomendado (máx. 5). Considera reduzir o volume esta semana.`);
  }

  if (tsb < -30) {
    alerts.push(`TSB de <strong>${tsb}</strong> — fadiga muito elevada. O corpo precisa de recuperação antes de qualquer esforço intenso.`);
  } else if (tsb < -20) {
    alerts.push(`TSB de <strong>${tsb}</strong> — zona de sobrecarga. Privilegia treinos de recuperação ou endurance leve.`);
  }

  if (alerts.length) {
    banner.style.display = '';
    title.textContent = alerts.length > 1 ? 'Múltiplos alertas de sobrecarga' : 'Alerta de sobrecarga';
    msg.innerHTML = alerts.join('<br>');
  } else {
    banner.style.display = 'none';
  }
}

function checkPlateau() {
  const banner = document.getElementById('plateau-banner');
  const msg    = document.getElementById('plateau-msg');
  if (!banner || !msg) return;

  const workouts = appState.workouts || [];
  if (workouts.length < 10) { banner.style.display = 'none'; return; }

  const SEMANAS = 6;
  const DIAS    = SEMANAS * 7;
  const hoje    = new Date();
  const limite  = new Date(hoje.getTime() - DIAS * 86400000);

  // TSS semanal das últimas 6 semanas
  const recentes = workouts.filter(w => new Date(w.start_date_local) >= limite);
  if (recentes.length < 3) { banner.style.display = 'none'; return; }

  // Calcular TSS por semana
  const semanas = {};
  recentes.forEach(w => {
    const d = new Date(w.start_date_local);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const key = d.toISOString().split('T')[0];
    semanas[key] = (semanas[key] || 0) + (w.icu_training_load || 0);
  });

  const tssSemanas = Object.values(semanas);
  if (tssSemanas.length < 3) { banner.style.display = 'none'; return; }

  const tssMedia = tssSemanas.reduce((a, b) => a + b, 0) / tssSemanas.length;
  const tssMax   = Math.max(...tssSemanas);
  const tssMin   = Math.min(...tssSemanas);
  const variacao = tssMax > 0 ? ((tssMax - tssMin) / tssMax) : 0;

  // CTL estagnado: variação < 5% nas últimas 6 semanas
  const ctl = appState.athleteData?.ctl || 0;
  const ctlEstagnado = variacao < 0.15 && tssMedia > 20;

  if (ctlEstagnado) {
    const sugestoes = [
      'Semana de choque: aumenta o volume 20–30% numa semana',
      'Introduz um tipo de treino novo (ex: Over-Under ou Sprint)',
      'Faz uma semana de recuperação total e recomeça com estímulo diferente',
      'Experimenta alterar a duração dos treinos (mais curtos e intensos, ou mais longos e leves)'
    ];
    const sugestao = sugestoes[Math.floor(Math.random() * sugestoes.length)];
    msg.innerHTML = `CTL estável há ~${SEMANAS} semanas (variação TSS: ${Math.round(variacao*100)}%). O teu corpo pode estar adaptado ao estímulo actual. Sugestão: <strong>${sugestao}</strong>.`;
    banner.style.display = '';
  } else {
    banner.style.display = 'none';
  }
}

function checkDestreino() {
  const workouts = appState.workouts || [];
  const banner   = document.getElementById('destreino-banner');
  const msg      = document.getElementById('destreino-msg');
  if (!banner || !msg) return;

  if (!workouts.length) { banner.style.display = 'none'; return; }

  // Última actividade registada
  const ultima  = workouts.reduce((max, w) => {
    const d = new Date(w.start_date_local);
    return d > max ? d : max;
  }, new Date(0));

  const hoje    = new Date();
  const diasSem = Math.floor((hoje - ultima) / 86400000);
  const LIMITE  = 5;

  if (diasSem >= LIMITE) {
    const tipoSugerido = diasSem >= 10 ? 'Endurance leve (Z2, 45min)' : 'Recovery (Z1, 30-45min)';
    msg.innerHTML = `Último treino há <strong>${diasSem} dias</strong>. O corpo pode estar a perder adaptações. Sugestão de retoma: <strong>${tipoSugerido}</strong>.`;
    banner.style.display = '';
  } else {
    banner.style.display = 'none';
  }
}

// ═══════════════════════════════════════════════════════════
// ── FASE DE TREINO ──────────────────────────────────────────
// ═══════════════════════════════════════════════════════════
function detectTrainingPhase() {
  const workouts = appState.workouts || [];
  const today    = new Date(); today.setHours(0,0,0,0);
  const cutoff   = new Date(today.getTime() - 21 * 86400000);

  const recent = workouts.filter(w => new Date(w.start_date_local) >= cutoff);
  if (recent.length < 3) return { fase: '---', sub: 'Dados insuficientes', color: 'var(--muted)' };

  // Calcular métricas dos últimos 21 dias
  const totalTSS  = recent.reduce((s, w) => s + (w.icu_training_load || 0), 0);
  const avgTSS    = totalTSS / 21; // TSS médio diário
  const avgIF     = recent.filter(w => w.icu_intensity).reduce((s, w) => s + w.icu_intensity, 0) / Math.max(recent.filter(w => w.icu_intensity).length, 1);
  const avgDur    = recent.reduce((s, w) => s + (w.moving_time || 0), 0) / recent.length / 3600; // horas médias

  // Detectar fase baseada em IF médio e volume
  let fase, sub, color;

  if (avgIF >= 0.80) {
    fase  = '⚡ Intensidade';
    sub   = `IF médio ${avgIF.toFixed(2)} — treinos de qualidade dominam`;
    color = 'var(--red)';
  } else if (avgIF >= 0.70 && avgDur >= 1.2) {
    fase  = '🏔️ Base + Qualidade';
    sub   = `IF ${avgIF.toFixed(2)}, ${avgDur.toFixed(1)}h médias — fase mista`;
    color = 'var(--orange)';
  } else if (avgIF < 0.65 && avgDur >= 1.0) {
    fase  = '📦 Volume';
    sub   = `IF ${avgIF.toFixed(2)}, ${avgDur.toFixed(1)}h médias — acumulação aeróbica`;
    color = 'var(--green)';
  } else if (avgTSS < 25 || recent.length <= 4) {
    fase  = '🔄 Recuperação';
    sub   = `TSS diário baixo (${avgTSS.toFixed(0)}) — fase de descanso`;
    color = 'var(--blue)';
  } else {
    fase  = '📊 Manutenção';
    sub   = `IF ${avgIF.toFixed(2)}, TSS/dia ${avgTSS.toFixed(0)} — carga estável`;
    color = 'var(--muted2)';
  }

  return { fase, sub, color };
}

// ═══════════════════════════════════════════════════════════
// ── GRÁFICO VOLUME SEMANAL ──────────────────────────────────
// ═══════════════════════════════════════════════════════════
let chartVolume = null;

function renderVolumeChart() {
  const workouts   = appState.workouts || [];
  if (!workouts.length) return;

  const yearSelect = document.getElementById('chart-volume-year');
  if (!yearSelect) return;

  // Popular dropdown se vazio
  if (yearSelect.options.length === 0) {
    const years = [...new Set(workouts.map(w => new Date(w.start_date_local).getFullYear()))].sort((a,b) => b-a);
    years.forEach(y => {
      const opt = document.createElement('option');
      opt.value = y; opt.textContent = y;
      yearSelect.appendChild(opt);
    });
  }

  const selectedYear = parseInt(yearSelect.value) || new Date().getFullYear();

  function getWeekStart(date) {
    const d = new Date(date); d.setHours(0,0,0,0);
    d.setDate(d.getDate() - d.getDay()); return d;
  }
  function fmtWeek(d) {
    return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
  }

  // Agrupar por semana
  const weekMap = new Map();
  workouts
    .filter(w => new Date(w.start_date_local).getFullYear() === selectedYear)
    .forEach(w => {
      const ws  = getWeekStart(new Date(w.start_date_local));
      const key = ws.toISOString().split('T')[0];
      if (!weekMap.has(key)) weekMap.set(key, { ws, km: 0, tss: 0, elev: 0 });
      const e = weekMap.get(key);
      e.km   += (w.distance || 0) / 1000;
      e.tss  += (w.icu_training_load || 0);
      e.elev += (w.total_elevation_gain || 0);
    });

  const weeks  = [...weekMap.entries()].sort((a,b) => a[0].localeCompare(b[0]));
  const labels = weeks.map(([,v]) => fmtWeek(v.ws));
  const kmData = weeks.map(([,v]) => parseFloat(v.km.toFixed(1)));
  const tssData= weeks.map(([,v]) => Math.round(v.tss));

  const ctx = document.getElementById('chart-volume')?.getContext('2d');
  if (!ctx) return;
  if (chartVolume) chartVolume.destroy();

  chartVolume = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Km',
          data: kmData,
          backgroundColor: 'rgba(232,93,4,0.7)',
          borderRadius: 3,
          yAxisID: 'y'
        },
        {
          label: 'TSS',
          data: tssData,
          type: 'line',
          borderColor: 'rgba(12,12,16,0.4)',
          backgroundColor: 'transparent',
          borderWidth: 1.5,
          pointRadius: 2,
          tension: 0.3,
          yAxisID: 'y2'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      interaction: { intersect: false, mode: 'index' },
      scales: {
        x: {
          grid: { color: 'rgba(12,12,16,0.06)' },
          ticks: { color: 'rgba(12,12,16,0.4)', font: { size: 10 }, maxTicksLimit: 12 }
        },
        y: {
          position: 'left',
          grid: { color: 'rgba(12,12,16,0.06)' },
          ticks: { color: 'rgba(12,12,16,0.4)', font: { size: 10 } },
          title: { display: true, text: 'km', color: 'rgba(12,12,16,0.3)', font: { size: 9 } }
        },
        y2: {
          position: 'right',
          grid: { display: false },
          ticks: { color: 'rgba(12,12,16,0.3)', font: { size: 10 } },
          title: { display: true, text: 'TSS', color: 'rgba(12,12,16,0.3)', font: { size: 9 } }
        }
      },
      plugins: {
        legend: { labels: { color: 'rgba(12,12,16,0.55)', font: { size: 11 }, boxWidth: 12, padding: 12 } },
        tooltip: {
          backgroundColor: 'rgba(12,12,16,0.9)',
          titleColor: 'rgba(245,242,235,0.9)', bodyColor: 'rgba(245,242,235,0.7)',
          titleFont: { size: 12 }, bodyFont: { size: 11 }, padding: 10,
          callbacks: { label: c => c.dataset.label === 'Km' ? ` ${c.raw} km` : ` ${c.raw} TSS` }
        }
      }
    }
  });
}

// ═══════════════════════════════════════════════════════════
// ── PLANO 7 DIAS ────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════
let plan7Data = null;

async function generatePlan7() {
  const btn      = document.getElementById('btn-plan7-analyze');
  const progress = document.getElementById('plan7-progress');
  const label    = document.getElementById('plan7-progress-label');
  const fill     = document.getElementById('plan7-progress-fill');
  const grid     = document.getElementById('plan7-grid');
  const exportBtn= document.getElementById('btn-plan7-export');

  btn.disabled = true;
  progress.style.display = '';
  fill.style.width = '10%';
  label.textContent = 'A sincronizar dados...';

  try {
    await fetchIntervalsData();
    fill.style.width = '30%';
    label.textContent = 'A gerar plano de 7 dias com IA...';

    const ftp = getActiveFtp();
    const dur = parseInt(document.getElementById('duration-select').value);

    const res = await fetch(`${API_BASE}/generate-plan7`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        athleteData:    {...(appState.athleteData||{}), ftp},
        recentWorkouts: getWorkoutsWithCorrections(),
        duration:       dur,
        model:          selectedModel,
        provider:       selectedProvider
      })
    });

    fill.style.width = '90%';
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao gerar plano');

    plan7Data = data;
    fill.style.width = '100%';
    label.textContent = 'Plano gerado!';

    renderPlan7(data);
    exportBtn.style.display = '';
    document.getElementById('btn-plan7-mywhoosh').style.display = '';

    // Actualizar range de datas
    const today = new Date();
    const end   = new Date(today); end.setDate(today.getDate()+6);
    document.getElementById('plan7-date-range').textContent =
      `${today.toLocaleDateString('pt-PT',{day:'2-digit',month:'2-digit'})} — ${end.toLocaleDateString('pt-PT',{day:'2-digit',month:'2-digit'})}`;

    // Agendar notificação push se permitido
    schedulePushNotification(data.plano);

  } catch(err) {
    label.textContent = 'Erro: ' + err.message;
    fill.style.background = 'var(--red)';
  } finally {
    setTimeout(() => { progress.style.display = 'none'; fill.style.width='0%'; fill.style.background='var(--orange)'; }, 2000);
    btn.disabled = false;
  }
}

const ICONS7 = {
  recovery:'🔄', endurance:'📊', tempo:'🎵', sweetspot:'🎯',
  threshold:'💪', overunder:'🔀', vo2max:'⚡', anaerobic:'🚀', sprint:'💥', descanso:'😴'
};

function renderPlan7(data) {
  const grid  = document.getElementById('plan7-grid');
  const plano = data.plano || [];

  grid.innerHTML = plano.map(day => {
    if (day.descanso) {
      return `<div style="background:var(--paper2);border:0.5px solid var(--border);border-radius:10px;padding:14px 16px;display:flex;gap:14px;align-items:center">
        <div style="font-size:28px;flex-shrink:0">😴</div>
        <div>
          <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-bottom:2px">DIA ${day.dia}</div>
          <div style="font-size:16px;font-weight:600;color:var(--ink)">Descanso</div>
          <div style="font-size:12px;color:var(--muted);margin-top:4px">${day.justificacao||''}</div>
        </div>
      </div>`;
    }

    const typeKey = day.tipo.toLowerCase().replace(/\s+/g,'').replace('-','');
    const icon = ICONS7[typeKey] || '🚴';
    const miniViz = buildIntervalBars({rawIntervals: day.rawIntervals}, 22);

    return `<div style="background:var(--paper2);border:0.5px solid var(--border);border-radius:10px;overflow:hidden" id="plan7-day-${day.dia}">
      <div style="display:grid;grid-template-columns:90px 1fr auto;align-items:center;gap:10px;padding:12px 14px;cursor:pointer" onclick="togglePlan7Detail(${day.dia})">
        <div>
          <div style="font-size:10px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-bottom:2px">DIA ${day.dia}</div>
          <div style="font-size:14px;font-weight:600;color:var(--ink)">${icon} ${day.tipo}</div>
          <div style="font-size:10px;color:var(--orange);font-family:'JetBrains Mono',monospace;margin-top:1px">${day.intensity}% · ${day.power}W</div>
        </div>
        <div style="flex:1;min-width:0">${miniViz}</div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;min-width:100px">
          <div style="display:flex;gap:4px;align-items:baseline">
            <span style="font-size:14px;font-weight:600;color:var(--ink)">${day.tss} TSS</span>
            <span style="font-size:10px;color:var(--muted);font-family:'JetBrains Mono',monospace">${day.duration}min</span>
          </div>
          <div style="display:flex;gap:4px">
            <button class="wk-btn-zwo" onclick="event.stopPropagation();downloadPlan7ZWO(${day.dia})">📥 .zwo</button>
            <button class="wk-btn-detail" id="plan7-detail-btn-${day.dia}">▼</button>
          </div>
        </div>
      </div>
      <div id="plan7-detail-${day.dia}" style="display:none;border-top:0.5px solid var(--border);padding:12px 14px;background:var(--paper)">
        <div class="wk-struct">${day.description}</div>
        <div class="wk-just">${day.justificacao||''}</div>
        ${day.contexto_hoje ? `<div style="font-size:13px;color:var(--muted);margin-top:8px;line-height:1.5;padding:8px 0;border-top:0.5px solid var(--border)">📍 ${day.contexto_hoje}</div>` : ''}
        ${day.motivacao ? `<div style="font-size:13px;color:var(--orange);font-style:italic;margin-top:4px;line-height:1.5">💬 ${day.motivacao}</div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function togglePlan7Detail(dia) {
  const detail = document.getElementById(`plan7-detail-${dia}`);
  const btn    = document.getElementById(`plan7-detail-btn-${dia}`);
  if (!detail) return;
  const open = detail.style.display !== 'none';
  detail.style.display = open ? 'none' : 'block';
  if (btn) btn.textContent = open ? '▼' : '▲';
}

function downloadPlan7ZWO(dia) {
  if (!plan7Data) return;
  const day = plan7Data.plano.find(d => d.dia === dia);
  if (!day || day.descanso) return;
  const blob = new Blob([day.zwoContent], {type:'application/xml'});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a'); a.href=url; a.download=day.zwoName;
  document.body.appendChild(a); a.click(); URL.revokeObjectURL(url); a.remove();
}

async function uploadPlan7ToMyWhoosh() {
  if (!plan7Data) return;
  const btn = document.getElementById('btn-plan7-mywhoosh');
  btn.disabled = true;

  const treinos = plan7Data.plano.filter(d => !d.descanso && d.zwoContent);
  let enviados = 0, erros = 0;

  for (const day of treinos) {
    btn.textContent = `📤 A enviar ${day.dia}/7...`;
    try {
      const res = await fetch(`${API_BASE}/mywhoosh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret:      CONFIG.uploadSecret,
          action:      'upload',
          zwoContent:  day.zwoContent,
          workoutName: day.zwoName.replace('.zwo',''),
          ftp:         getActiveFtp() || 200
        })
      });
      const data = await res.json();
      if (res.ok && data.success) { enviados++; }
      else { erros++; console.warn(`Erro dia ${day.dia}:`, data.error); }
    } catch(e) { erros++; }
    // Pausa entre uploads para não sobrecarregar a API
    await new Promise(r => setTimeout(r, 1500));
  }

  btn.disabled = false;
  if (erros === 0) {
    btn.textContent = `✅ ${enviados} treinos enviados!`;
    setTimeout(() => { btn.textContent = '📤 Enviar tudo MyWhoosh'; }, 3000);
    showAlert(`✅ ${enviados} treinos enviados para o MyWhoosh!`, 'success');
  } else {
    btn.textContent = `⚠️ ${enviados} enviados, ${erros} erros`;
    setTimeout(() => { btn.textContent = '📤 Enviar tudo MyWhoosh'; }, 4000);
    showAlert(`${enviados} enviados, ${erros} com erro.`, 'error');
  }
}

async function exportPlan7() {
  if (!plan7Data) return;
  const btn = document.getElementById('btn-plan7-export');
  btn.disabled = true; btn.textContent = '⏳ A preparar...';

  try {
    // Usar JSZip via CDN (carregado dinamicamente)
    if (!window.JSZip) {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
        s.onload = resolve; s.onerror = reject;
        document.head.appendChild(s);
      });
    }

    const zip = new window.JSZip();
    plan7Data.plano.forEach(day => {
      if (!day.descanso && day.zwoContent) {
        zip.file(day.zwoName, day.zwoContent);
      }
    });

    const content = await zip.generateAsync({type:'blob'});
    const today   = new Date().toLocaleDateString('pt-PT',{day:'2-digit',month:'2-digit',year:'numeric'}).replace(/\//g,'_');
    const url     = URL.createObjectURL(content);
    const a       = document.createElement('a'); a.href=url; a.download=`plano_7dias_${today}.zip`;
    document.body.appendChild(a); a.click(); URL.revokeObjectURL(url); a.remove();
    btn.textContent = '✅ Exportado!';
    setTimeout(() => { btn.textContent = '📦 Exportar todos (.zip)'; btn.disabled = false; }, 2000);
  } catch(err) {
    btn.textContent = '❌ Erro';
    setTimeout(() => { btn.textContent = '📦 Exportar todos (.zip)'; btn.disabled = false; }, 2000);
  }
}

// ═══════════════════════════════════════════════════════════
// ── ANÁLISE PÓS-TREINO ──────────────────────────────────────
// ═══════════════════════════════════════════════════════════
async function runPostTrainingAnalysis() {
  const btn       = document.getElementById('btn-post-analysis');
  const container = document.getElementById('post-analysis-result');
  btn.disabled = true;
  btn.textContent = '⏳ A sincronizar...';
  container.innerHTML = '<div style="color:var(--muted);font-size:12px;text-align:center;padding:16px">A sincronizar e analisar...</div>';

  try {
    // Sincronizar primeiro
    await fetchIntervalsData();
    btn.textContent = '⏳ A analisar...';

    const workouts = appState.workouts || [];
    if (!workouts.length) throw new Error('Sem treinos para analisar.');

    // Treino mais recente
    const latest = [...workouts].sort((a,b) => new Date(b.start_date_local) - new Date(a.start_date_local))[0];

    // Treino planeado (qualquer da lista dos 9)
    const planned = appState.lastPlannedWorkout || null;

    const res = await fetch(`${API_BASE}/post-training-analysis`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        executedWorkout: latest,
        plannedWorkout:  planned,
        athleteData:     {...(appState.athleteData||{}), ftp: getActiveFtp()},
        model:           selectedModel,
        provider:        selectedProvider
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro na análise');

    renderPostAnalysis(latest, planned, data.analysis);
  } catch(err) {
    container.innerHTML = `<div style="color:var(--red);font-size:12px;padding:12px">${err.message}</div>`;
  } finally {
    btn.disabled = false; btn.textContent = '🧠 Analisar pós-treino';
  }
}

function renderPostAnalysis(executed, planned, analysis) {
  const container = document.getElementById('post-analysis-result');
  const execDate  = new Date(executed.start_date_local).toLocaleDateString('pt-PT',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
  const execMins  = Math.round((executed.moving_time||executed.elapsed_time||0)/60);
  const execNP    = Math.round(executed.icu_weighted_avg_watts||0);
  const execTSS   = Math.round(executed.icu_training_load||0);

  const notaColor = analysis.nota_geral?.startsWith('A') ? 'var(--green)'
    : analysis.nota_geral?.startsWith('B') ? 'var(--orange)'
    : analysis.nota_geral?.startsWith('C') ? 'var(--gold)' : 'var(--red)';

  const positivos = (analysis.pontos_positivos||[]).map(p => `<li style="margin-bottom:3px">✅ ${p}</li>`).join('');
  const melhoria  = (analysis.pontos_melhoria||[]).map(p => `<li style="margin-bottom:3px">💡 ${p}</li>`).join('');

  container.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:14px;margin-bottom:14px;flex-wrap:wrap">
      <div style="background:var(--paper3);border:0.5px solid var(--border);border-radius:10px;padding:12px 16px;text-align:center;min-width:80px">
        <div style="font-size:10px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-bottom:4px">NOTA</div>
        <div style="font-size:32px;font-weight:700;color:${notaColor};letter-spacing:-1px">${analysis.nota_geral||'—'}</div>
      </div>
      <div style="flex:1;min-width:200px">
        <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-bottom:4px">${execDate} · ${executed.name||'Treino'}</div>
        <div style="font-size:13px;color:var(--muted);line-height:1.7">${analysis.resumo||''}</div>
        <div style="display:flex;gap:12px;margin-top:8px;flex-wrap:wrap">
          <span style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">${execMins}min</span>
          <span style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">${execNP}W NP</span>
          <span style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">${execTSS} TSS</span>
        </div>
      </div>
    </div>
    ${positivos ? `<div style="margin-bottom:10px"><div style="font-size:10px;color:var(--green);font-weight:600;text-transform:uppercase;letter-spacing:0.8px;font-family:'JetBrains Mono',monospace;margin-bottom:6px">Pontos positivos</div><ul style="list-style:none;font-size:12px;color:var(--muted);line-height:1.65">${positivos}</ul></div>` : ''}
    ${melhoria ? `<div style="margin-bottom:10px"><div style="font-size:10px;color:var(--orange);font-weight:600;text-transform:uppercase;letter-spacing:0.8px;font-family:'JetBrains Mono',monospace;margin-bottom:6px">A melhorar</div><ul style="list-style:none;font-size:12px;color:var(--muted);line-height:1.65">${melhoria}</ul></div>` : ''}
    ${analysis.impacto_carga ? `<div style="background:var(--paper3);border-left:2px solid var(--orange);padding:9px 11px;border-radius:0 6px 6px 0;font-size:12px;color:var(--muted);margin-bottom:8px">${analysis.impacto_carga}</div>` : ''}
    ${analysis.recomendacao_proxima ? `<div style="background:var(--blue-dim,rgba(37,99,235,0.06));border-left:2px solid var(--blue);padding:9px 11px;border-radius:0 6px 6px 0;font-size:12px;color:var(--muted)"><strong style="color:var(--blue)">Próximo treino:</strong> ${analysis.recomendacao_proxima}</div>` : ''}
    ${analysis.comparacao ? `<div style="margin-top:8px;font-size:11px;color:var(--muted);font-style:italic">Comparação: ${analysis.comparacao}</div>` : ''}`;
}

// ═══════════════════════════════════════════════════════════
// ── NOTIFICAÇÕES PUSH PWA ───────────────────────────────────
// ═══════════════════════════════════════════════════════════
async function requestPushPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const perm = await Notification.requestPermission();
  return perm === 'granted';
}

async function schedulePushNotification(plano) {
  if (!plano || !plano.length) return;
  const granted = await requestPushPermission();
  if (!granted) return;

  // Cancelar alarmes anteriores
  if (window._pushAlarms) window._pushAlarms.forEach(t => clearTimeout(t));
  window._pushAlarms = [];

  plano.forEach(day => {
    if (day.descanso) return;

    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + (day.dia - 1));
    targetDate.setHours(9, 0, 0, 0);

    const now  = Date.now();
    const diff = targetDate.getTime() - now;
    if (diff <= 0) return; // Já passou

    const t = setTimeout(() => {
      if (Notification.permission !== 'granted') return;
      const notif = new Notification('🚴 Treino de hoje', {
        body:    `${day.tipo} — ${day.duration}min @ ${day.intensity}% FTP (~${day.tss} TSS)`,
        icon:    '/favicon.ico',
        badge:   '/favicon.ico',
        tag:     `treino-dia-${day.dia}`,
        requireInteraction: false
      });
      notif.onclick = () => { window.focus(); notif.close(); };
    }, diff);

    window._pushAlarms.push(t);
  });

  console.log(`📅 ${plano.filter(d=>!d.descanso).length} notificações agendadas para as 9h`);
}

// Pedir permissão push ao carregar (silenciosamente)
window.addEventListener('load', () => {
  if ('Notification' in window && Notification.permission === 'default') {
    // Não pedir logo — só quando o utilizador gerar o plano
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ── TAB TREINOS (V2) — laboratório experimental, isolado das Recomendações ──
// Usa /api/generate-recommendations-v2, que importa de workout-engine-v2.js.
// Estado próprio (appState.recommendationsV2) para nunca interferir com o
// dashboard principal (appState.recommendations).
// ═══════════════════════════════════════════════════════════════════════════

// Mesma fórmula simples usada como fallback no backend (processAnalise) —
// decide localmente qual o tipo recomendado, sem precisar de chamar a IA.
const TIPOS_POOL = {
  fatigado: ['Recovery'],
  fresco:   ['Threshold', 'VO2 Max', 'Anaerobic'],
  moderado: ['Sweet Spot', 'Tempo', 'Over-Under'],
  base:     ['Endurance', 'Tempo']
};

async function obterHistoricoTipos(dias = 10) {
  try {
    const res  = await fetch(`${API_BASE}/generate-recommendations-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'historico-tipos' })
    });
    const data = await res.json();
    const corte = Date.now() - dias * 86400000;
    return (data.historico || []).filter(h => h.ts >= corte);
  } catch (err) {
    console.error('[tipos] falha ao ler histórico:', err);
    return [];
  }
}

function registarTipoGerado(tipo) {
  fetch(`${API_BASE}/generate-recommendations-v2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modo: 'log-tipo', tipoRegistar: tipo })
  })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        console.error('[tipos] registo falhou:', res.status, data);
        showAlert(`⚠️ Registo do tipo "${tipo}" falhou: ${data.error || (data.redisAvailable === false ? 'Redis indisponível' : 'erro desconhecido')}`);
      } else {
        console.log('[tipos] registado com sucesso:', tipo, data);
      }
    })
    .catch(err => {
      console.error('[tipos] falha de rede ao registar tipo:', err);
      showAlert(`⚠️ Falha de rede ao registar tipo "${tipo}": ${err.message}`);
    });
}

async function testarRedisRotacao() {
  showAlert('🔧 A testar ping + escrita + leitura no Redis...');
  const tipoTeste = 'TESTE_' + Date.now();
  try {
    const resPing = await fetch(`${API_BASE}/generate-recommendations-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'ping' })
    });
    const dataPing = await resPing.json().catch(() => ({}));

    if (!dataPing.temLogTipo) {
      alert(
        `TESTE DIRETO REDIS\n\n` +
        `0. Ping ao servidor → status ${resPing.status}, resposta: ${JSON.stringify(dataPing)}\n\n` +
        `❌ O servidor está a correr uma versão ANTIGA do código (sem a função de rotação). ` +
        `O ficheiro no GitHub/Vercel não corresponde ao que devia — precisa de novo deploy.`
      );
      return;
    }

    const resWrite = await fetch(`${API_BASE}/generate-recommendations-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'log-tipo', tipoRegistar: tipoTeste })
    });
    const dataWrite = await resWrite.json().catch(() => ({}));

    const resRead = await fetch(`${API_BASE}/generate-recommendations-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'historico-tipos' })
    });
    const dataRead = await resRead.json().catch(() => ({}));
    const encontrado = (dataRead.historico || []).some(h => h.tipo === tipoTeste);
    const ultimosTipos = (dataRead.historico || []).slice(-8).map(h => `${h.tipo} (${new Date(h.ts).toLocaleString('pt-PT')})`).join('\n   ');

    alert(
      `TESTE DIRETO REDIS\n\n` +
      `0. Ping → versão: ${dataPing.versaoApi}\n\n` +
      `1. Escrita → status ${resWrite.status}, resposta: ${JSON.stringify(dataWrite)}\n\n` +
      `2. Leitura → status ${resRead.status}, redisAvailable: ${dataRead.redisAvailable}, total registos: ${(dataRead.historico||[]).length}\n\n` +
      `3. O registo de teste apareceu na leitura? ${encontrado ? '✅ SIM — Redis funciona' : '❌ NÃO — algo está errado'}\n\n` +
      `4. Últimos registos (reais + teste):\n   ${ultimosTipos || '(nenhum)'}`
    );
  } catch (err) {
    alert('❌ Erro no teste: ' + err.message);
  }
}

async function calcularTipoRecomendadoV2() {
  const a   = appState.athleteData || {};
  const tsb = Math.round((a.ctl || 0) - (a.atl || 0));

  let pool;
  if (tsb < -10)     pool = TIPOS_POOL.fatigado;
  else if (tsb > 15) pool = TIPOS_POOL.fresco;
  else if (tsb > 5)  pool = TIPOS_POOL.moderado;
  else               pool = TIPOS_POOL.base;

  if (pool.length === 1) {
    appState.debugTipoRotacao = { tsb, pool, historico: [], contagens: [], escolhido: pool[0], motivo: 'pool com 1 único tipo (sem rotação necessária)' };
    return pool[0];
  }

  const historico = await obterHistoricoTipos(10);
  const contagens = pool.map(tipo => {
    const doTipo = historico.filter(h => h.tipo === tipo);
    return { tipo, count: doTipo.length, ultima: doTipo.reduce((m, h) => Math.max(m, h.ts), 0) };
  });
  // menos feito recentemente primeiro; empate → o que há mais tempo não é feito
  contagens.sort((a, b) => a.count - b.count || a.ultima - b.ultima);

  appState.debugTipoRotacao = {
    tsb, pool, historicoTotal: historico.length,
    historicoUltimos: historico.slice(-10).map(h => `${h.tipo} (${new Date(h.ts).toLocaleDateString('pt-PT')})`),
    contagens, escolhido: contagens[0].tipo
  };
  console.log('[rotação de tipos]', appState.debugTipoRotacao);

  return contagens[0].tipo;
}

async function mostrarDebugRotacao() {
  showAlert('🔧 A recalcular ao vivo...');
  await calcularTipoRecomendadoV2(); // força recálculo agora, não usa dados antigos
  const d = appState.debugTipoRotacao;
  if (!d) { showAlert('Ainda não há dados — gera uma recomendação primeiro.'); return; }
  const linhas = [
    `TSB: ${d.tsb}`,
    `Pool: ${d.pool.join(', ')}`,
    `Histórico total (10 dias): ${d.historicoTotal ?? 0} registo(s)`,
    d.historicoUltimos?.length ? `Últimos: ${d.historicoUltimos.join(' · ')}` : 'Últimos: (vazio)',
    d.contagens ? 'Contagens: ' + d.contagens.map(c => `${c.tipo}=${c.count}`).join(', ') : '',
    `Escolhido: ${d.escolhido}${d.motivo ? ' — ' + d.motivo : ''}`
  ].join('\n');
  alert(linhas); // alert nativo, mais fácil de fazer print screen e ler tudo
}

const TIPOS_V2 = ['Recovery', 'Endurance', 'Tempo', 'Sweet Spot', 'Threshold', 'Over-Under', 'VO2 Max', 'Anaerobic', 'Sprint'];

async function analyzeAndRecommendV2() {
  const ftp = getActiveFtp();
  if (!ftp) {
    showAlert('⚠️ Introduz o teu FTP antes de analisar.');
    return;
  }
  const btn      = document.getElementById('btn-analyze');
  const duration = parseInt(document.getElementById('duration-select').value);
  const raceDate = document.getElementById('race-date')?.value || null;
  if (raceDate) localStorage.setItem('raceDate', raceDate);
  btn.disabled   = true;

  // Auto-sync antes de gerar — garante dados actualizados do Intervals.icu
  try {
    btn.textContent = '⟳ A sincronizar...';
    await fetchIntervalsData();
  } catch(e) {
    console.warn('Auto-sync falhou, continuando com dados em cache:', e.message);
  }
  btn.textContent = '🧠 Treinos';

  const progressBar   = document.getElementById('ai-progress-bar-v2');
  const progressLabel = document.getElementById('ai-progress-label-v2');
  const progressStep  = document.getElementById('ai-progress-step-v2');
  const progressFill  = document.getElementById('ai-progress-fill-v2');
  const grid           = document.getElementById('recommendations-grid-v2');

  function setProgress(step, total, label) {
    if (!progressBar) return;
    progressBar.style.display = '';
    progressLabel.textContent = label;
    progressStep.textContent  = `${step} / ${total}`;
    progressFill.style.width  = `${Math.round((step / total) * 100)}%`;
  }
  function clearProgress() {
    if (!progressBar) return;
    progressBar.style.display = 'none';
    progressFill.style.width  = '0%';
  }

  if (grid && grid.children.length > 0) {
    grid.style.opacity = '0.25';
    grid.style.pointerEvents = 'none';
  }

  try {
    const tipoRecomendado = await calcularTipoRecomendadoV2();
    const outrosTipos     = TIPOS_V2.filter(t => t !== tipoRecomendado);

    // 1. Rascunhos locais para os 8 tipos não-recomendados — instantâneo, sem IA
    setProgress(1, 2, 'A calcular rascunhos locais...');
    const bodyDrafts = { athleteData: { ...(appState.athleteData||{}), ftp }, duration, tipos: outrosTipos, modo: 'drafts' };
    console.log('[DIAGNÓSTICO] Enviando para drafts:', JSON.stringify(bodyDrafts));
    const controllerDrafts = new AbortController();
    const timeoutDrafts = setTimeout(() => controllerDrafts.abort(), 15000); // 15s — modo drafts é local, não devia demorar
    let resDrafts;
    try {
      resDrafts = await fetch(`${API_BASE}/generate-recommendations-v2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyDrafts),
        signal: controllerDrafts.signal
      });
    } catch (fetchErr) {
      if (fetchErr.name === 'AbortError') throw new Error('Tempo esgotado a calcular rascunhos (15s). Verifica a ligação ou tenta novamente.');
      throw new Error('Falha de rede ao calcular rascunhos: ' + fetchErr.message);
    } finally {
      clearTimeout(timeoutDrafts);
    }
    let dataDrafts;
    try {
      dataDrafts = await resDrafts.json();
    } catch (parseErr) {
      throw new Error(`Resposta inválida do servidor (status ${resDrafts.status}). Tenta novamente.`);
    }
    if (!resDrafts.ok) throw new Error(dataDrafts.error || `Erro ao gerar rascunhos (status ${resDrafts.status})`);

    // Mostrar rascunhos já enquanto a IA gera o recomendado (feedback imediato)
    appState.recommendationsV2 = dataDrafts.drafts.map((d, i) => ({ ...d, isDraft: true, id: i + 1 }));
    updateRecommendationsUIV2();

    // 2. Treino recomendado via IA — única chamada de IA neste fluxo
    setProgress(2, 2, `A gerar o treino recomendado (${tipoRecomendado})...`);
    const controllerRec = new AbortController();
    const timeoutRec = setTimeout(() => controllerRec.abort(), 60000); // 60s — chamada real à IA, pode demorar mais
    let resRec;
    try {
      resRec = await fetch(`${API_BASE}/generate-recommendations-v2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          athleteData:    { ...(appState.athleteData||{}), ftp },
          recentWorkouts: getWorkoutsWithCorrections(),
          duration,
          model:         selectedModel,
          provider:      selectedProvider,
          wellnessData:  (document.getElementById('chk-sono')?.checked ? appState.wellnessData : null) || null,
          tipoUnico:     tipoRecomendado,
          focoCadencia:  localStorage.getItem('focoCadencia') || null,
          raceDate,
          workoutHistory: (appState.workouts || []).map(w => ({
            date: w.start_date_local,
            tss:  w.icu_training_load || 0,
            zones: w.icu_zone_times || null
          }))
        }),
        signal: controllerRec.signal
      });
    } catch (fetchErr) {
      if (fetchErr.name === 'AbortError') throw new Error('Tempo esgotado a gerar o treino recomendado (60s). Os rascunhos já estão visíveis — podes tentar novamente.');
      throw new Error('Falha de rede ao gerar treino recomendado: ' + fetchErr.message);
    } finally {
      clearTimeout(timeoutRec);
    }
    let dataRec;
    try {
      dataRec = await resRec.json();
    } catch (parseErr) {
      throw new Error(`Resposta inválida do servidor (status ${resRec.status}). Os rascunhos já estão visíveis.`);
    }
    if (!resRec.ok) throw new Error(dataRec.error || `Erro ao gerar treino recomendado (status ${resRec.status})`);

    const recomendado = { ...dataRec.recommendation, isRecomendado: true, acwr: dataRec.acwr, taper: dataRec.taper, monotony: dataRec.monotony, tid: dataRec.tid };
    appState.recommendationsV2 = [recomendado, ...appState.recommendationsV2]
      .map((r, i) => ({ ...r, id: i + 1 }));

    // Preencher painel de análise com contexto do treino recomendado
    appState.analise = {
      recomendado:            recomendado.title,
      analise_geral:          recomendado.contexto_hoje || '',
      justificacao_detalhada: recomendado.justificacao  || recomendado.contexto_hoje || ''
    };
    appState.lastAnalysis = new Date().toISOString();

    saveState();
    await incrementApiCounter(selectedModel);
    updateAnaliseUI();
    registarTreinoParaFeedback(recomendado);
    updateRecommendationsUIV2();
    updateLastSyncUI();
    showAlert(`✅ Treino recomendado (${tipoRecomendado}) gerado! Os restantes 8 ficam como rascunho — clica "Criar" para os gerar via IA.`, 'success');
  } catch(err) {
    console.error('analyzeAndRecommendV2:', err);
    showAlert('Erro (v2): ' + err.message);
  } finally {
    clearProgress();
    if (grid) { grid.style.opacity = '1'; grid.style.pointerEvents = ''; }
    btn.disabled = false;
  }
}

// Botão "Criar" de um rascunho — chama a IA só para aquele tipo específico
async function criarTreinoV2(tipo, btnEl) {
  const ftp = getActiveFtp();
  if (!ftp) { showAlert('⚠️ Introduz o teu FTP antes de criar.'); return; }
  const duration = parseInt(document.getElementById('duration-select').value);

  const originalText = btnEl.textContent;
  btnEl.disabled   = true;
  btnEl.textContent = '⏳ A criar...';

  try {
    const res = await fetch(`${API_BASE}/generate-recommendations-v2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        athleteData:    { ...(appState.athleteData||{}), ftp },
        recentWorkouts: getWorkoutsWithCorrections(),
        duration,
        model:         selectedModel,
        provider:      selectedProvider,
        wellnessData:  (document.getElementById('chk-sono')?.checked ? appState.wellnessData : null) || null,
        tipoUnico:     tipo,
        focoCadencia:  localStorage.getItem('focoCadencia') || null
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao criar treino');

    const idx = (appState.recommendationsV2 || []).findIndex(r => r.title === tipo);
    if (idx >= 0) {
      const idOriginal = appState.recommendationsV2[idx].id;
      appState.recommendationsV2[idx] = {
        ...data.recommendation,
        id: idOriginal,
        contexto_hoje: data.recommendation.contexto_hoje || '',
        motivacao:     data.recommendation.motivacao     || ''
      };
    }

    registarTreinoParaFeedback(data.recommendation); // ideia #3 — disponibiliza para avaliação

    updateRecommendationsUIV2();
    showAlert(`✅ ${tipo} criado!`, 'success');
  } catch(err) {
    console.error('criarTreinoV2:', err);
    showAlert('Erro ao criar: ' + err.message);
    btnEl.disabled   = false;
    btnEl.textContent = originalText;
  }
}

function updateRecommendationsUIV2() {
  const grid = document.getElementById('recommendations-grid-v2');
  const dest = document.getElementById('rec-destacado');
  const recs = appState.recommendationsV2 || [];

  if (!recs.length) {
    if (dest) dest.innerHTML = `<div class="rec-empty"><div style="font-size:32px;margin-bottom:10px">🚴</div><div style="font-size:12px;color:var(--muted)">Clica em "Gerar Treinos" para ver o treino recomendado</div></div>`;
    grid.innerHTML = `<div class="empty-state"><div class="empty-icon">🤖</div><p>Escolhe a duração e clica em "Gerar Treinos"</p></div>`;
    return;
  }

  const icons = {
    recovery:'🔄', endurance:'📊', tempo:'🎵',
    sweetspot:'🎯', threshold:'💪', overunder:'🔀',
    vo2max:'⚡', anaerobic:'🚀', sprint:'💥'
  };

  // Preencher painel de destaque com o treino recomendado
  const recItem = recs.find(r => r.isRecomendado) || recs[0];
  if (dest && recItem) dest.innerHTML = buildRecCard(recItem, icons);

  grid.innerHTML = recs.map(rec => buildWkCardV2(rec, icons)).join('');
}

function corBandaRisco(b) {
  return b === 'RISCO ELEVADO' ? '#ef4444' : (b === 'atenção' || b === 'destreino') ? '#f59e0b' : '#4ade80';
}

function buildWkCardV2(rec, icons) {
  const fallbackNote   = rec.isFallback ? `<span class="fallback-badge">⚠️ fallback</span>` : '';
  const recomendadoTag = rec.isRecomendado ? `<span class="fallback-badge" style="background:rgba(74,222,128,0.15);color:#4ade80;border-color:rgba(74,222,128,0.4)">⭐ Recomendado</span>` : '';
  const miniViz = buildIntervalBars(rec, 26);

  // Badges de ACWR/Monotonia/TID/táper — só existem no card real (não nos rascunhos)
  const acwr = rec.acwr, monotony = rec.monotony, tid = rec.tid, taper = rec.taper;
  const acwrBadge = (acwr && Number.isFinite(acwr.valor) && acwr.banda)
    ? `<span class="fallback-badge" style="background:${corBandaRisco(acwr.banda)}26;color:${corBandaRisco(acwr.banda)};border-color:currentColor" title="Método: ${acwr.metodo}">ACWR ${acwr.valor} · ${acwr.banda}</span>` : '';
  const taperBadge = (taper && taper.fase)
    ? `<span class="fallback-badge" style="background:rgba(59,130,246,0.15);color:#3b82f6;border-color:rgba(59,130,246,0.4)">🏁 ${taper.fase}</span>` : '';
  const monotonyBadge = (monotony && Number.isFinite(monotony.monotonia) && monotony.banda)
    ? `<span class="fallback-badge" style="background:${corBandaRisco(monotony.banda)}26;color:${corBandaRisco(monotony.banda)};border-color:currentColor">Monotonia ${monotony.monotonia} · ${monotony.banda}</span>` : '';
  const tidValido = tid && Number.isFinite(tid.pctBaixa) && Number.isFinite(tid.pctMod) && Number.isFinite(tid.pctAlta);
  const tidBadge = tidValido
    ? `<span class="fallback-badge" style="background:${tid.pctMod > 25 ? 'rgba(245,158,11,0.15)' : 'rgba(148,163,184,0.15)'};color:${tid.pctMod > 25 ? '#f59e0b' : 'var(--muted)'};border-color:currentColor" title="Últimos ${tid.janelaDias}d">TID ${tid.pctBaixa}/${tid.pctMod}/${tid.pctAlta}%</span>` : '';
  const sinaisBadgesRow = [acwrBadge, taperBadge, monotonyBadge, tidBadge].filter(Boolean).join('');

  if (rec.isDraft) {
    // Card "rascunho" — valores estimados localmente, sem IA ainda.
    return `
      <div class="wk-card draft" id="wk-card-v2-${rec.id}">
        <div class="wk-main">
          <div>
            <div class="wk-title">${icons[rec.type]||'🚴'} ${rec.title} <span class="fallback-badge" style="background:rgba(148,163,184,0.12);color:#94a3b8;border-color:rgba(148,163,184,0.3)">📝 Rascunho</span></div>
            <div class="wk-pct" style="color:#94a3b8">${rec.intensity}% FTP · ${rec.power}W (estimado)</div>
          </div>
          <div class="wk-right">
            <div class="wk-meta-row">
              <div class="wk-tss">${rec.tss} TSS</div>
              <div class="wk-dur">${rec.duration}min</div>
            </div>
            <div class="wk-btns">
              <button class="wk-btn-zwo" style="background:#94a3b8" onclick="criarTreinoV2('${rec.title}', this)">✨ Criar</button>
              <button class="wk-btn-mw draft-mw" id="btn-upload-v2-${rec.id}" onclick="uploadToMyWhooshV2(${rec.id})">📤 MW</button>
            </div>
          </div>
        </div>
        <div style="padding:0 12px 8px 12px">${miniViz}</div>
      </div>`;
  }

  return `
    <div class="wk-card" id="wk-card-v2-${rec.id}">
      <div class="wk-main">
        <div>
          <div class="wk-title">${icons[rec.type]||'🚴'} ${rec.title} ${recomendadoTag}${fallbackNote}</div>
          <div class="wk-pct">${rec.intensity}% FTP · ${rec.power}W</div>
        </div>
        <div class="wk-right">
          <div class="wk-meta-row">
            <div class="wk-tss">${rec.tss} TSS</div>
            <div class="wk-dur">${rec.duration}min</div>
          </div>
          <div class="wk-btns">
            <button class="wk-btn-zwo" onclick="downloadZWOV2(${rec.id})">📥 .zwo</button>
            <button class="wk-btn-mw" id="btn-upload-v2-${rec.id}" onclick="uploadToMyWhooshV2(${rec.id})">📤 MW</button>
            <button class="wk-btn-detail" id="wk-detail-btn-v2-${rec.id}" onclick="toggleWkDetailV2(${rec.id})">▼ Detalhes</button>
          </div>
        </div>
      </div>
      ${sinaisBadgesRow ? `<div class="wk-teste-badges-row" style="padding:0 12px">${sinaisBadgesRow}</div>` : ''}
      <div style="padding:0 12px 8px 12px">${miniViz}</div>
      ${rec.isFallback ? `<div style="font-size:11px;font-weight:600;color:#ef4444;background:rgba(239,68,68,0.06);border-top:1px solid rgba(239,68,68,0.2);padding:6px 12px;letter-spacing:0.3px">⚠️ Treino gerado localmente (fallback) — a IA não conseguiu gerar este tipo. Clica "Criar" para tentar novamente.</div>` : ''}
      ${rec.contexto_hoje ? `<div style="font-size:13px;color:var(--muted);padding:6px 12px 0 12px;line-height:1.5;border-top:0.5px solid var(--border)">📍 ${rec.contexto_hoje}</div>` : ''}
      ${rec.motivacao ? `<div style="font-size:13px;color:var(--orange);font-style:italic;padding:4px 12px 8px 12px;line-height:1.5">💬 ${rec.motivacao}</div>` : ''}
      ${rec.isRecomendado ? `<div style="font-size:12px;color:var(--muted);padding:6px 12px 8px 12px;border-top:0.5px solid var(--border)">${calcHidratacao(rec)}</div>` : ''}
      <div class="wk-detail" id="wk-detail-v2-${rec.id}">
        <div class="wk-struct">${rec.description}</div>
        ${rec.justificacao ? `<div class="wk-just">${rec.justificacao}</div>` : ''}
        ${rec.explicacao_blocos ? `
          <div class="wk-logic-lbl">💡 Lógica dos intervalos</div>
          <div class="wk-logic">${rec.explicacao_blocos}</div>` : ''}
        <div class="wk-detail-btns">
          <button class="wk-detail-btn-zwo" onclick="downloadZWOV2(${rec.id})">📥 Exportar .zwo</button>
        </div>
      </div>
    </div>`;
}

function toggleWkDetailV2(id) {
  const detail = document.getElementById(`wk-detail-v2-${id}`);
  const btn    = document.getElementById(`wk-detail-btn-v2-${id}`);
  if (!detail || !btn) return;
  const isOpen = detail.classList.contains('open');
  detail.classList.toggle('open', !isOpen);
  btn.classList.toggle('open', !isOpen);
  btn.textContent = isOpen ? '▼ Detalhes' : '▲ Fechar';
}

function downloadZWOV2(workoutId) {
  const workout = (appState.recommendationsV2||[]).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino (v2) não encontrado'); return; }
  if (!workout.zwoContent) { showAlert('Ficheiro ZWO não disponível — gera novamente.'); return; }

  const blob = new Blob([workout.zwoContent], { type: 'application/xml' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `${todayPrefix()}_${workout.title.replace(/\s+/g,'-')}-${workout.duration}min-${workout.power}W.zwo`;
  document.body.appendChild(a);
  a.click();
  URL.revokeObjectURL(url);
  a.remove();
  showAlert('✅ Ficheiro .zwo (v2) descarregado!', 'success');
  registarTipoGerado(workout.title);
}

async function uploadToMyWhooshV2(workoutId) {
  const workout = (appState.recommendationsV2||[]).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino não encontrado'); return; }
  if (!workout.zwoContent) { showAlert('Ficheiro ZWO não disponível — gera o treino primeiro.'); return; }

  const btn = document.getElementById(`btn-upload-v2-${workoutId}`);
  if (btn) { btn.disabled = true; btn.textContent = '⏳'; }

  try {
    const res  = await fetch(`${API_BASE}/mywhoosh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, action: 'upload', workout, ftp: getActiveFtp()||200 })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    if (btn) { btn.textContent = '✅'; btn.classList.remove('draft-mw'); }
    showAlert(`✅ "${workout.title}" enviado para o MyWhoosh!`, 'success');
    registarTipoGerado(workout.title);
  } catch(err) {
    if (btn) { btn.disabled = false; btn.textContent = '📤 MW'; }
    showAlert('❌ Erro ao enviar para MyWhoosh: ' + err.message, 'error');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ── PROMPT IA EXTERNA — copia para clipboard um prompt completo com os
//    últimos 15 dias de treinos, dados de forma e wellness para colar
//    em qualquer IA externa (ChatGPT, Gemini, Claude, etc.)
// ═══════════════════════════════════════════════════════════════════════════
function copiarPromptIA() {
  const btn = document.getElementById('btn-prompt-ia');
  const a   = appState.athleteData || {};
  const ftp = getActiveFtp() || a.ftp || '—';

  // Últimos 15 dias de treinos
  const cutoff   = new Date();
  cutoff.setDate(cutoff.getDate() - 15);
  const treinos15 = (appState.workouts || [])
    .filter(w => new Date(w.start_date_local) >= cutoff)
    .sort((a, b) => new Date(a.start_date_local) - new Date(b.start_date_local));

  // Formatar cada treino
  const linhasTreino = treinos15.length === 0
    ? '  (sem treinos registados nos últimos 15 dias)'
    : treinos15.map(w => {
        const data  = w.start_date_local ? w.start_date_local.slice(0, 10) : '—';
        const tipo  = w.type || w.sport_type || '—';
        const dur   = w.moving_time
          ? `${Math.round(w.moving_time / 60)}min`
          : '—';
        const np    = w.icu_weighted_avg_watts > 0
          ? `${Math.round(w.icu_weighted_avg_watts)}W NP`
          : '';
        const tss   = w.icu_training_load > 0
          ? `${Math.round(w.icu_training_load)} TSS`
          : '';
        const if_   = w.icu_intensity > 0
          ? `IF ${(w.icu_intensity).toFixed(2)}`
          : '';
        const fc    = w.average_heartrate
          ? `FC média ${Math.round(w.average_heartrate)}bpm`
          : '';
        const fcMax = w.max_heartrate
          ? `/ máx ${Math.round(w.max_heartrate)}bpm`
          : '';
        const rpe   = w.perceived_exertion
          ? `RPE ${w.perceived_exertion}/10`
          : '';
        const nome  = w.name ? ` — "${w.name}"` : '';

        const detalhes = [np, tss, if_, fc + (fc ? fcMax : ''), rpe]
          .filter(Boolean).join(', ');

        return `  • ${data} | ${tipo}${nome} | ${dur}${detalhes ? ' | ' + detalhes : ''}`;
      }).join('\n');

  // Dados de forma
  const ctl = a.ctl != null ? Math.round(a.ctl) : '—';
  const atl = a.atl != null ? Math.round(a.atl) : '—';
  const tsb = a.tsb != null ? Math.round(a.tsb) : '—';

  // Wellness Zepp
  const w = appState.wellnessData;
  let wellnessStr = '';
  if (w) {
    const linhas = [];
    if (w.sleepSecs)       linhas.push(`  • Sono: ${Math.floor(w.sleepSecs/3600)}h${Math.round((w.sleepSecs%3600)/60)}min`);
    if (w.sleepScore)      linhas.push(`  • Score de sono: ${w.sleepScore}/100`);
    if (w.hrv)             linhas.push(`  • HRV: ${w.hrv}`);
    if (w.restingHR)       linhas.push(`  • FC repouso: ${w.restingHR} bpm`);
    if (w.fatigue != null) linhas.push(`  • Fadiga: ${w.fatigue}%`);
    if (linhas.length > 0) wellnessStr = `\n## WELLNESS (última leitura Zepp)\n${linhas.join('\n')}`;
  }

  // Data de hoje
  const hoje = new Date().toLocaleDateString('pt-PT', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const prompt = `Responde em português europeu.

És um treinador especialista em ciclismo XCO MTB (Cross-Country Olímpico). Analisa os dados de treino abaixo e dá-me uma análise detalhada do meu estado actual de forma, fadiga e recuperação, com recomendações concretas para os próximos dias.

## DADOS DO ATLETA
  • Data de hoje: ${hoje}
  • FTP actual: ${ftp}W
  • CTL (fitness, 42 dias): ${ctl}
  • ATL (fadiga, 7 dias): ${atl}
  • TSB (forma = CTL − ATL): ${tsb}${tsb !== '—' ? (tsb > 10 ? ' ✅ Forma positiva' : tsb < -10 ? ' ⚠️ Fadiga acumulada' : ' ➡️ Neutro') : ''}
${wellnessStr}

## TREINOS DOS ÚLTIMOS 15 DIAS
${linhasTreino}

## O QUE PRECISO QUE ANALISES
1. Estado actual de fadiga e recuperação (com base no TSB e padrão de treinos)
2. Qualidade e distribuição dos treinos (zonas, intensidade, volume)
3. Pontos fortes e lacunas no treino recente
4. Recomendações concretas para os próximos 7 dias (dias de treino, tipo de treino, dias de descanso)
5. Algum risco que vejas (overtraining, falta de volume, etc.)

Sê directo e específico. Usa os dados concretos na tua análise.`;

  // Copiar para clipboard
  navigator.clipboard.writeText(prompt)
    .then(() => {
      if (btn) {
        const original = btn.innerHTML;
        btn.innerHTML  = '✅ Copiado para clipboard!';
        btn.style.borderColor = 'var(--orange)';
        btn.style.color = 'var(--orange)';
        setTimeout(() => {
          btn.innerHTML  = original;
          btn.style.borderColor = '';
          btn.style.color = '';
        }, 2500);
      }
    })
    .catch(() => {
      // Fallback para browsers mais antigos
      const ta = document.createElement('textarea');
      ta.value = prompt;
      ta.style.position = 'fixed';
      ta.style.opacity  = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      if (btn) {
        const original = btn.innerHTML;
        btn.innerHTML  = '✅ Copiado!';
        setTimeout(() => { btn.innerHTML = original; }, 2500);
      }
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// ── MODO COMPETIÇÃO ───────────────────────────────────────────────────────────


// ── PROVA ─────────────────────────────────────────────────────────────────────

async function carregarProva() {
  try {
    const res  = await fetch(`${API_BASE}/receitas?recurso=prova`);
    const data = await res.json();
    if (data.prova) {
      preencherFormProva(data.prova);
      if (data.plano) mostrarPlanoProva(data.prova, data.plano);
      checkProvaBanner(data.prova);
    }
  } catch (err) {
    console.warn('Erro ao carregar prova:', err.message);
  }
}

function preencherFormProva(prova) {
  document.getElementById('prova-nome').value       = prova.nome       || '';
  document.getElementById('prova-data').value       = prova.data       || '';
  document.getElementById('prova-distancia').value  = prova.distancia  || '';
  document.getElementById('prova-desnivel').value   = prova.desnivel   || '';
  document.getElementById('prova-dificuldade').value = prova.dificuldade || '3';
  document.getElementById('prova-tipo').value       = prova.tipo       || 'xco';
  const btnLimpar = document.getElementById('btn-limpar-prova');
  if (btnLimpar) btnLimpar.style.display = '';
}

function mostrarPlanoProva(prova, plano) {
  const container = document.getElementById('prova-plano-container');
  const resumo    = document.getElementById('prova-info-resumo');
  const texto     = document.getElementById('prova-plano-texto');
  if (!container || !resumo || !texto) return;

  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const dataProva = new Date(prova.data + 'T00:00:00');
  const dias = Math.ceil((dataProva - hoje) / 86400000);
  const semanas = Math.ceil(dias / 7);

  resumo.innerHTML = `<strong>${prova.nome}</strong> · ${dataProva.toLocaleDateString('pt-PT')} · ${dias > 0 ? `${dias} dias (${semanas} semanas)` : 'Prova passada'} · Fases: ${plano.fases || '—'}`;
  texto.textContent = plano.texto || '';
  container.style.display = 'block';
}

function checkProvaBanner(prova) {
  const banner = document.getElementById('competicao-banner');
  const msg    = document.getElementById('competicao-msg');
  const titulo = document.getElementById('competicao-titulo');
  if (!banner || !msg) return;
  if (!prova?.data) { banner.style.display = 'none'; return; }

  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const dataProva = new Date(prova.data + 'T00:00:00');
  const dias = Math.ceil((dataProva - hoje) / 86400000);

  if (dias < 0) { banner.style.display = 'none'; return; }

  if (titulo) titulo.textContent = `🏆 ${prova.nome || 'Prova'}`;
  if (dias === 0) msg.textContent = 'A prova é HOJE! Boa sorte! 💪';
  else if (dias === 1) msg.textContent = 'A prova é AMANHÃ — foca no descanso e activação leve.';
  else msg.textContent = `Faltam ${dias} dias para a prova.`;
  banner.style.display = '';
}

async function gerarPlanoProva() {
  const nome       = document.getElementById('prova-nome').value.trim();
  const data       = document.getElementById('prova-data').value;
  const distancia  = parseInt(document.getElementById('prova-distancia').value);
  const desnivel   = parseInt(document.getElementById('prova-desnivel').value);
  const dificuldade = document.getElementById('prova-dificuldade').value;
  const tipo       = document.getElementById('prova-tipo').value;

  if (!nome || !data || !distancia) {
    showAlert('⚠️ Nome, data e distância são obrigatórios.', 'error');
    return;
  }

  const btn = document.getElementById('btn-gerar-plano-prova');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ A gerar plano...'; }

  const prova = {
    nome, data, distancia, desnivel: desnivel || 0,
    dificuldade, tipo,
    ftp: getActiveFtp() || 240,
    ctl: Math.round(appState.athleteData?.ctl || 50),
    tsb: Math.round((appState.athleteData?.ctl || 0) - (appState.athleteData?.atl || 0)),
    criadoEm: new Date().toISOString()
  };

  try {
    const res  = await fetch(`${API_BASE}/receitas?recurso=prova`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'prova', prova, gerarPlano: true, model: selectedModel, provider: selectedProvider })
    });
    const data2 = await res.json();
    if (!res.ok || data2.error) throw new Error(data2.error || 'Erro na IA');

    preencherFormProva(prova);
    mostrarPlanoProva(prova, data2.plano);
    checkProvaBanner(prova);
    showAlert('✅ Plano de preparação gerado!', 'success');
  } catch (err) {
    showAlert('❌ Erro ao gerar plano: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🏆 Guardar e gerar plano'; }
  }
}

async function limparProva() {
  if (!confirm('Apagar prova e plano de preparação?')) return;
  try {
    await fetch(`${API_BASE}/receitas?recurso=prova`, { method: 'DELETE' });
    document.getElementById('prova-nome').value = '';
    document.getElementById('prova-data').value = '';
    document.getElementById('prova-distancia').value = '';
    document.getElementById('prova-desnivel').value = '';
    document.getElementById('prova-plano-container').style.display = 'none';
    const btnLimpar = document.getElementById('btn-limpar-prova');
    if (btnLimpar) btnLimpar.style.display = 'none';
    const banner = document.getElementById('competicao-banner');
    if (banner) banner.style.display = 'none';
    showAlert('✅ Prova e plano apagados.', 'success');
  } catch (err) {
    showAlert('❌ Erro ao limpar: ' + err.message, 'error');
  }
}

// ── RESUMO SEMANAL ────────────────────────────────────────────────────────────

function atualizarResumoSemanalStats() {
  const now     = new Date();
  const monday  = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);

  const workouts = (appState.workouts || []).filter(w =>
    new Date(w.start_date_local) >= monday
  );

  const tssTotal = Math.round(workouts.reduce((s, w) => s + (w.icu_training_load || 0), 0));
  const nTreinos = workouts.length;

  // Sensação média dos feedbacks da semana
  const feedbacks = Object.values(fbState.feedbackRealizadoDado || {});
  const sensacoes = feedbacks
    .filter(f => f.respostas?.sensacao_geral)
    .map(f => {
      const s = f.respostas.sensacao_geral;
      if (s.includes('5') || s.toLowerCase().includes('excelente')) return 5;
      if (s.includes('4') || s.toLowerCase().includes('boa')) return 4;
      if (s.includes('3') || s.toLowerCase().includes('normal')) return 3;
      if (s.includes('2') || s.toLowerCase().includes('cansado')) return 2;
      if (s.includes('1') || s.toLowerCase().includes('muito')) return 1;
      return null;
    })
    .filter(Boolean);

  const sensacaoMedia = sensacoes.length
    ? (sensacoes.reduce((a, b) => a + b, 0) / sensacoes.length).toFixed(1)
    : '—';

  const elTss      = document.getElementById('resumo-tss-total');
  const elTreinos  = document.getElementById('resumo-treinos');
  const elSensacao = document.getElementById('resumo-sensacao');
  if (elTss)      elTss.textContent      = tssTotal || '—';
  if (elTreinos)  elTreinos.textContent  = nTreinos || '—';
  if (elSensacao) elSensacao.textContent = sensacaoMedia;

  return { tssTotal, nTreinos, sensacaoMedia, workouts };
}

async function gerarResumoSemanal() {
  const btn = document.getElementById('btn-resumo-semanal');
  const elIA = document.getElementById('resumo-semanal-ia');
  if (btn) { btn.disabled = true; btn.textContent = '⏳'; }
  if (elIA) elIA.textContent = 'A gerar resumo...';

  const { tssTotal, nTreinos, sensacaoMedia, workouts } = atualizarResumoSemanalStats();
  const ftp = getActiveFtp() || 240;
  const tsb = Math.round((appState.athleteData?.ctl || 0) - (appState.athleteData?.atl || 0));

  const tiposTreino = workouts.map(w => w.type || w.name || 'Treino').join(', ') || 'sem dados';

  const prompt = `És um treinador pessoal de ciclismo XCO. Resume a semana de treino do atleta em 2-3 frases directas e motivadoras, com base nos dados abaixo. Sem introduções, vai directo ao ponto.

DADOS DA SEMANA:
- Treinos realizados: ${nTreinos}
- TSS total: ${tssTotal}
- Tipos: ${tiposTreino}
- Sensação média (1-5): ${sensacaoMedia}
- TSB actual: ${tsb > 0 ? '+' : ''}${tsb}
- FTP: ${ftp}W

Responde APENAS com o texto do resumo (sem JSON, sem títulos, sem markdown).`;

  try {
    const res  = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modo: 'resumo',
        prompt,
        model:    selectedModel,
        provider: selectedProvider
      })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro na IA');
    if (elIA) { elIA.textContent = data.texto; elIA.style.fontStyle = 'italic'; }
    // Guardar no estado para não perder ao navegar
    appState.resumoSemanalTexto = data.texto;
    saveState();
  } catch (err) {
    if (elIA) elIA.textContent = 'Erro ao gerar resumo: ' + err.message;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Gerar'; }
  }
}

// ── RESUMO MENSAL ─────────────────────────────────────────────────────────────

async function carregarResumosMensais() {
  const list = document.getElementById('resumos-mensais-list');
  if (!list) return;
  try {
    const res  = await fetch(`${API_BASE}/receitas?recurso=resumos`);
    const data = await res.json();
    const resumos = data.resumos || [];
    if (!resumos.length) {
      list.innerHTML = `<div class="empty-state"><div class="empty-icon">🗓️</div><p>Sem resumos mensais ainda — gera o primeiro!</p></div>`;
      return;
    }
    const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    list.innerHTML = resumos.map(r => {
      const [ano, mes] = r.mes.split('-');
      const nomeMs = meses[parseInt(mes) - 1] || mes;
      return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:10px">
        <div style="font-size:13px;font-weight:700;color:var(--ink);margin-bottom:8px">${nomeMs} ${ano}</div>
        <div style="font-size:13px;color:var(--muted);line-height:1.7">${r.texto}</div>
      </div>`;
    }).join('');
  } catch (err) {
    console.warn('Erro ao carregar resumos mensais:', err.message);
  }
}

async function gerarResumoMensal() {
  const btn = document.getElementById('btn-resumo-mensal');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ A gerar...'; }

  const now   = new Date();
  const mesId = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  const inicioMs = new Date(now.getFullYear(), now.getMonth(), 1);

  const workouts = (appState.workouts || []).filter(w => new Date(w.start_date_local) >= inicioMs);
  const tssTotal = Math.round(workouts.reduce((s, w) => s + (w.icu_training_load || 0), 0));
  const nTreinos = workouts.length;
  const distTotal = Math.round(workouts.reduce((s, w) => s + (w.distance || 0), 0) / 1000);

  // Feedbacks do mês
  const feedbacks = Object.values(fbState.feedbackRealizadoDado || {});
  const sensacoesTexto = feedbacks
    .map(f => f.respostas?.sensacao_geral)
    .filter(Boolean)
    .join(', ') || 'sem dados de feedback';

  const ftp = getActiveFtp() || 240;
  const ctl = Math.round(appState.athleteData?.ctl || 0);

  const prompt = `És um treinador pessoal de ciclismo XCO. Escreve um resumo do mês de treino do atleta em 3-4 frases, cobrindo pontos fortes, pontos a melhorar, e tendências observadas. Tom directo e construtivo, sem clichés.

DADOS DO MÊS:
- Treinos realizados: ${nTreinos}
- TSS total: ${tssTotal}
- Distância total: ${distTotal}km
- CTL actual: ${ctl}
- FTP: ${ftp}W
- Sensações reportadas nos feedbacks: ${sensacoesTexto}

Responde APENAS com o texto do resumo (sem JSON, sem títulos, sem markdown).`;

  try {
    const res  = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modo:     'resumo_mensal',
        mes: mesId,
        prompt,
        model:    selectedModel,
        provider: selectedProvider,
        salvar:   true
      })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro na IA');
    await carregarResumosMensais();
    showAlert('✅ Resumo mensal gerado e guardado!', 'success');
  } catch (err) {
    showAlert('❌ Erro ao gerar resumo mensal: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Gerar mês actual'; }
  }
}

// ── TAB EQUIPAMENTO (ProBikeGarage) ──────────────────────────────────────────

const TIPO_COMPONENTE_LABELS = {
  'chain': '⛓️ Corrente', 'tyre': '🛞 Pneu', 'bottom-bracket': '⚙️ Eixo Pedaleiro',
  'cassette': '⚙️ Cassete', 'chainring': '⚙️ Coroa', 'brake-pad': '🛑 Pastilha de Travão',
  'fork': '🔧 Suspensão Dianteira', 'shock': '🔧 Amortecedor', 'bearing': '⚙️ Rolamento'
};

function fmtKm(metros) {
  return (metros / 1000).toFixed(0);
}

async function carregarEquipamento() {
  const list    = document.getElementById('equipamento-list');
  const alertas = document.getElementById('equipamento-alertas');
  if (!list) return;

  try {
    const [bikesRes, compRes] = await Promise.all([
      fetch(`${API_BASE}/probikegarage?action=bikes`),
      fetch(`${API_BASE}/probikegarage?action=components`)
    ]);
    const bikesData = await bikesRes.json();
    const compData  = await compRes.json();

    if (bikesData.error || compData.error) throw new Error(bikesData.error || compData.error);

    const bikes      = bikesData.bikes || [];
    const components = compData.components || [];

    if (!bikes.length) {
      list.innerHTML = `<div class="empty-state"><div class="empty-icon">🚲</div><p>Sem bicicletas encontradas no ProBikeGarage.</p></div>`;
      return;
    }

    // Alertas de manutenção — componentes que precisam ou vão precisar
    const precisamManutencao = components.filter(c =>
      c.status?.requires_maintenance || c.status?.will_require_maintenance
    );

    if (precisamManutencao.length && alertas) {
      alertas.innerHTML = precisamManutencao.map(c => {
        const urgente = c.status.does_require_maintenance;
        const pct     = c.status.next_maintenance_percent;
        const cor     = urgente ? '#ef4444' : '#fbbf24';
        const bg      = urgente ? 'rgba(239,68,68,0.08)' : 'rgba(251,191,36,0.08)';
        const brd     = urgente ? 'rgba(239,68,68,0.3)'  : 'rgba(251,191,36,0.3)';
        const label   = TIPO_COMPONENTE_LABELS[c.type] || c.type;
        const interval = c.service_intervals?.[0];
        const restante = interval ? fmtKm(Math.abs(interval.next)) : '?';
        const msg = urgente
          ? `${label} "${c.name}" já ultrapassou o limite — trocar assim que possível.`
          : `${label} "${c.name}" a ${pct}% do limite (faltam ~${restante}km).`;
        return `<div style="background:${bg};border:1px solid ${brd};border-radius:10px;padding:10px 14px;margin-bottom:8px;display:flex;align-items:center;gap:10px">
          <div style="font-size:16px">${urgente ? '🔴' : '🟡'}</div>
          <div style="font-size:12px;color:var(--ink);line-height:1.5">${msg}</div>
        </div>`;
      }).join('');
    } else if (alertas) {
      alertas.innerHTML = '';
    }

    // Guardar para os botões de instalar/desinstalar acederem
    appState.equipBikes      = bikes;
    appState.equipComponents = components;
    renderListaComponentes();
    checkEquipamentoBanner();

    // Lista por bicicleta
    list.innerHTML = bikes.map(bike => {
      const compsDaBike = components.filter(c =>
        (c.current_installations || []).some(inst => inst.bike_id === bike.id && inst.removed_at === '0001-01-01T00:00:00Z')
      );
      const km = fmtKm(bike.usage?.distance || 0);

      const compsHtml = compsDaBike.length
        ? compsDaBike.map(c => {
            const label = TIPO_COMPONENTE_LABELS[c.type] || c.type;
            const status = c.status;
            const corStatus = status?.does_require_maintenance ? '#ef4444' : status?.will_require_maintenance ? '#fbbf24' : '#4ade80';
            const kmComp = fmtKm(c.usage?.distance || 0);
            const instalacao = (c.current_installations || []).find(inst => inst.bike_id === bike.id && inst.removed_at === '0001-01-01T00:00:00Z');

            const serviceHtml = c.service_intervals?.length ? c.service_intervals.map(si => {
              const limiteKm  = Math.round(si.value / 1000);
              const kmRestantes = Math.round(si.next / 1000);
              const corPct    = si.next < 0 ? '#ef4444' : (c.status?.next_maintenance_percent <= 10 ? '#fbbf24' : '#4ade80');
              return `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
                <div style="font-size:10px;color:var(--muted)">${si.title} · a cada ${limiteKm}km</div>
                <div style="display:flex;align-items:center;gap:6px">
                  <div style="font-size:10px;color:${corPct};font-family:'JetBrains Mono',monospace">${si.next < 0 ? '⚠️ Atenção' : `${kmRestantes}km`}</div>
                  <button onclick="editarServiceInterval('${si.id}','${si.title}',${si.value})" style="background:var(--paper3);border:1px solid var(--border2);border-radius:4px;color:var(--muted);padding:1px 5px;font-size:10px;cursor:pointer">✏️</button>
                </div>
              </div>
              <div id="form-si-${si.id}" style="display:none;background:var(--paper3);border-radius:8px;padding:8px;margin-top:4px">
                <input id="si-title-${si.id}" type="text" value="${si.title}" style="width:100%;background:var(--paper2);border:1px solid var(--border2);border-radius:6px;padding:5px 8px;font-size:12px;color:var(--ink);font-family:inherit;margin-bottom:6px">
                <div style="display:flex;gap:6px;align-items:center">
                  <input id="si-value-${si.id}" type="number" value="${limiteKm}" min="1" style="width:80px;background:var(--paper2);border:1px solid var(--border2);border-radius:6px;padding:5px 8px;font-size:12px;color:var(--ink);font-family:inherit">
                  <span style="font-size:11px;color:var(--muted)">km</span>
                  <button onclick="guardarServiceInterval('${si.id}')" style="background:var(--orange);border:none;border-radius:6px;color:#fff;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;font-family:inherit">💾</button>
                  <button onclick="document.getElementById('form-si-${si.id}').style.display='none'" style="background:var(--paper2);border:1px solid var(--border);border-radius:6px;color:var(--muted);padding:5px 8px;font-size:11px;cursor:pointer">✕</button>
                </div>
              </div>`;
            }).join('') : '';

            return `<div style="padding:8px 0;border-bottom:1px solid var(--border)">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <div style="font-size:12px;color:var(--ink)">${label} — ${c.name}</div>
                <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
                  <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">${kmComp}km</div>
                  <div style="width:8px;height:8px;border-radius:50%;background:${corStatus}"></div>
                </div>
              </div>
              ${serviceHtml}
              <div style="display:flex;gap:6px;margin-top:6px">
                <button onclick="toggleMudarBike('${c.id}')" style="background:var(--paper3);border:1px solid var(--border2);border-radius:6px;color:var(--muted);padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">🔄 Mudar bike</button>
                <button onclick="desinstalarComponente('${instalacao?.id}','${c.id}','${bike.id}','${instalacao?.added_at}')" style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.2);border-radius:6px;color:#ef4444;padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">🗑 Desinstalar</button>
              </div>
              <div id="mudar-bike-${c.id}" style="display:none;margin-top:8px;padding:8px;background:var(--paper3);border-radius:8px">
                <div style="font-size:10px;color:var(--muted);margin-bottom:6px">Instalar em:</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  ${bikes.filter(b => b.id !== bike.id).map(b =>
                    `<button onclick="instalarComponente('${c.id}','${b.id}')" style="background:var(--orange-dim);border:1px solid var(--orange-brd);border-radius:6px;color:var(--orange);padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">${b.name}</button>`
                  ).join('')}
                </div>
              </div>
            </div>`;
          }).join('')
        : '<div style="font-size:12px;color:var(--muted);padding:6px 0">Sem componentes registados.</div>';

      return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px">
          <div style="font-size:15px;font-weight:700;color:var(--ink)">🚲 ${bike.name}</div>
          <div style="font-size:12px;color:var(--muted)">${km}km · ${bike.usage?.rides || 0} treinos</div>
        </div>
        <div>${compsHtml}</div>
      </div>`;
    }).join('');

  } catch (err) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>Erro ao carregar equipamento: ${err.message}</p></div>`;
  }
}

function checkEquipamentoBanner() {
  const banner = document.getElementById('equipamento-banner');
  const msg    = document.getElementById('equipamento-banner-msg');
  if (!banner || !msg) return;

  const components = appState.equipComponents || [];

  // Só componentes instalados com manutenção vencida
  const vencidos = components.filter(c => {
    const instalado = (c.current_installations || []).some(i => i.removed_at === '0001-01-01T00:00:00Z');
    return instalado && c.status?.does_require_maintenance;
  });

  if (!vencidos.length) { banner.style.display = 'none'; return; }

  const nomes = vencidos.map(c => `<strong>${c.name}</strong>`).join(', ');
  msg.innerHTML = `${vencidos.length === 1 ? 'O componente' : 'Os componentes'} ${nomes} ${vencidos.length === 1 ? 'precisa' : 'precisam'} de manutenção — limite de km ultrapassado.`;
  banner.style.display = '';
}

function renderListaComponentes() {
  const list   = document.getElementById('componentes-list-full');
  const filtro = document.getElementById('componentes-filtro')?.value || 'todos';
  if (!list) return;

  const components = appState.equipComponents || [];
  const bikes       = appState.equipBikes || [];

  let filtrados = components;
  if (filtro === 'instalados') {
    filtrados = components.filter(c => (c.current_installations || []).some(i => i.removed_at === '0001-01-01T00:00:00Z'));
  } else if (filtro === 'nao_instalados') {
    filtrados = components.filter(c => !(c.current_installations || []).some(i => i.removed_at === '0001-01-01T00:00:00Z'));
  }

  if (!filtrados.length) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">🔩</div><p>Sem componentes nesta categoria.</p></div>`;
    return;
  }

  list.innerHTML = filtrados.map(c => {
    const label = TIPO_COMPONENTE_LABELS[c.type] || c.type;
    const kmComp = fmtKm(c.usage?.distance || 0);
    const instalacao = (c.current_installations || []).find(i => i.removed_at === '0001-01-01T00:00:00Z');
    const bikeName = instalacao ? (bikes.find(b => b.id === instalacao.bike_id)?.name || '—') : null;
    const status = c.status;
    const corStatus = status?.does_require_maintenance ? '#ef4444' : status?.will_require_maintenance ? '#fbbf24' : '#4ade80';

    return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <div>
          <div style="font-size:13px;font-weight:600;color:var(--ink)">${label} — ${c.name}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:2px">${kmComp}km ${bikeName ? `· instalado em <strong>${bikeName}</strong>` : '· não instalado'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
          <div style="width:8px;height:8px;border-radius:50%;background:${corStatus}"></div>
          <button onclick="eliminarComponente('${c.id}','${c.name}')" style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.2);border-radius:6px;color:#ef4444;padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">🗑</button>
        </div>
      </div>
      ${!bikeName ? `<div style="margin-bottom:8px">
        <button onclick="toggleInstalarLista('${c.id}')" style="background:var(--orange-dim);border:1px solid var(--orange-brd);border-radius:6px;color:var(--orange);padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">+ Instalar</button>
        <div id="instalar-lista-${c.id}" style="display:none;margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
          ${bikes.map(b => `<button onclick="instalarComponente('${c.id}','${b.id}')" style="background:var(--paper3);border:1px solid var(--border2);border-radius:6px;color:var(--ink);padding:3px 8px;font-size:10px;cursor:pointer;font-family:inherit">${b.name}</button>`).join('')}
        </div>
      </div>` : ''}
      ${c.service_intervals?.length ? `<div style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px">
        ${c.service_intervals.map(si => {
          const limiteKm = Math.round(si.value / 1000);
          const pct = si.value > 0 ? Math.max(0, Math.round((1 - Math.abs(si.next) / si.value) * 100)) : 100;
          const kmRestantes = Math.round(si.next / 1000);
          const corPct = si.next < 0 ? '#ef4444' : pct <= 10 ? '#fbbf24' : '#4ade80';
          return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <div style="font-size:11px;color:var(--muted)">${si.title} · a cada ${limiteKm}km</div>
            <div style="display:flex;align-items:center;gap:8px">
              <div style="font-size:11px;color:${corPct};font-family:'JetBrains Mono',monospace">${si.next < 0 ? '⚠️ Atenção' : `${kmRestantes}km`}</div>
              <button onclick="editarServiceInterval('${si.id}','${si.title}',${si.value})" style="background:var(--paper3);border:1px solid var(--border2);border-radius:6px;color:var(--muted);padding:2px 6px;font-size:10px;cursor:pointer;font-family:inherit">✏️</button>
            </div>
          </div>
          <div id="form-si-${si.id}" style="display:none;background:var(--paper3);border-radius:8px;padding:8px;margin-bottom:6px">
            <input id="si-title-${si.id}" type="text" value="${si.title}" style="width:100%;background:var(--paper2);border:1px solid var(--border2);border-radius:6px;padding:5px 8px;font-size:12px;color:var(--ink);font-family:inherit;margin-bottom:6px">
            <div style="display:flex;gap:6px;align-items:center">
              <input id="si-value-${si.id}" type="number" value="${limiteKm}" min="1" style="width:80px;background:var(--paper2);border:1px solid var(--border2);border-radius:6px;padding:5px 8px;font-size:12px;color:var(--ink);font-family:inherit">
              <span style="font-size:11px;color:var(--muted)">km</span>
              <button onclick="guardarServiceInterval('${si.id}')" style="background:var(--orange);border:none;border-radius:6px;color:#fff;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;font-family:inherit">💾</button>
              <button onclick="document.getElementById('form-si-${si.id}').style.display='none'" style="background:var(--paper2);border:1px solid var(--border);border-radius:6px;color:var(--muted);padding:5px 8px;font-size:11px;cursor:pointer">✕</button>
            </div>
          </div>`;
        }).join('')}
      </div>` : ''}
    </div>`;
  }).join('');
}

async function eliminarComponente(componentId, nome) {
  if (!confirm(`Eliminar permanentemente o componente "${nome}"? Esta acção não pode ser desfeita.`)) return;
  try {
    const res  = await fetch(`${API_BASE}/probikegarage?action=delete&componentId=${componentId}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    showAlert(`✅ Componente "${nome}" eliminado.`, 'success');
    await carregarEquipamento();
  } catch (err) {
    showAlert('❌ Erro ao eliminar: ' + err.message, 'error');
  }
}

function abrirFormComponente() {
  document.getElementById('componente-nome').value = '';
  document.getElementById('componente-tipo').value = 'chain';
  document.getElementById('componente-form-container').style.display = 'block';
  document.getElementById('componente-nome').focus();
}

async function guardarComponente() {
  const nome = document.getElementById('componente-nome').value.trim();
  const tipo = document.getElementById('componente-tipo').value;
  if (!nome) { showAlert('⚠️ O nome é obrigatório.', 'error'); return; }

  try {
    const res  = await fetch(`${API_BASE}/probikegarage?action=create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nome, type: tipo })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    document.getElementById('componente-form-container').style.display = 'none';
    showAlert(`✅ Componente "${nome}" criado!`, 'success');
    await carregarEquipamento();
  } catch (err) {
    showAlert('❌ Erro ao criar componente: ' + err.message, 'error');
  }
}


function toggleInstalarLista(componentId) {
  const div = document.getElementById(`instalar-lista-${componentId}`);
  if (!div) return;
  div.style.display = div.style.display === 'none' ? 'flex' : 'none';
}

function editarServiceInterval(intervalId, titulo, valorMetros) {
  const form = document.getElementById(`form-si-${intervalId}`);
  if (!form) return;
  form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

async function guardarServiceInterval(intervalId) {
  const titulo = document.getElementById(`si-title-${intervalId}`)?.value.trim();
  const km     = parseInt(document.getElementById(`si-value-${intervalId}`)?.value);
  if (!titulo || !km || km < 1) { showAlert('⚠️ Título e km obrigatórios.', 'error'); return; }

  try {
    const res = await fetch(`${API_BASE}/probikegarage?intervalId=${intervalId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: titulo, type: 'distance', value: km * 1000, repeat: true, notes: '' })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    showAlert('✅ Service interval actualizado!', 'success');
    await carregarEquipamento();
  } catch (err) {
    showAlert('❌ Erro ao actualizar: ' + err.message, 'error');
  }
}

function toggleMudarBike(componentId) {
  const div = document.getElementById(`mudar-bike-${componentId}`);
  if (!div) return;
  div.style.display = div.style.display === 'none' ? 'block' : 'none';
}

async function instalarComponente(componentId, bikeId) {
  try {
    const res  = await fetch(`${API_BASE}/probikegarage?action=install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ componentId, bikeId })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    showAlert('✅ Componente instalado!', 'success');
    await carregarEquipamento();
  } catch (err) {
    showAlert('❌ Erro ao instalar: ' + err.message, 'error');
  }
}

async function desinstalarComponente(installationId, componentId, bikeId, addedAt) {
  if (!installationId || installationId === 'undefined') { showAlert('⚠️ Instalação não encontrada.', 'error'); return; }
  if (!confirm('Desinstalar este componente?')) return;
  try {
    const res  = await fetch(`${API_BASE}/probikegarage?action=uninstall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ installationId, componentId, bikeId, addedAt })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    showAlert('✅ Componente desinstalado!', 'success');
    await carregarEquipamento();
  } catch (err) {
    showAlert('❌ Erro ao desinstalar: ' + err.message, 'error');
  }
}

// ── TAB RECEITAS ─────────────────────────────────────────────────────────────

const CATEGORIAS_CORES = {
  'pré-treino':      { bg: 'rgba(59,130,246,0.1)',  color: '#3b82f6' },
  'pós-treino':      { bg: 'rgba(16,185,129,0.1)',  color: '#10b981' },
  'pequeno-almoço':  { bg: 'rgba(251,191,36,0.1)',  color: '#fbbf24' },
  'refeição normal': { bg: 'rgba(148,163,184,0.1)', color: '#94a3b8' },
};

let receitasFiltroActivo = 'todas';

async function carregarReceitas() {
  try {
    const res  = await fetch(`${API_BASE}/receitas`);
    const data = await res.json();
    appState.receitas = data.receitas || [];
    renderReceitas();
  } catch (err) {
    console.warn('Erro ao carregar receitas:', err.message);
  }
}

function renderReceitas() {
  const list    = document.getElementById('receitas-list');
  if (!list) return;
  const receitas = (appState.receitas || []).filter(r =>
    receitasFiltroActivo === 'todas' || r.categoria === receitasFiltroActivo
  );
  if (!receitas.length) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">🍽️</div><p>${receitasFiltroActivo === 'todas' ? 'Sem receitas ainda — adiciona a primeira!' : 'Sem receitas nesta categoria.'}</p></div>`;
    return;
  }
  list.innerHTML = receitas.map(r => {
    const cor = CATEGORIAS_CORES[r.categoria] || CATEGORIAS_CORES['refeição normal'];
    return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;margin-bottom:10px;overflow:hidden">
      <div onclick="toggleReceita('${r.id}')" style="padding:14px 16px;display:flex;align-items:center;gap:12px;cursor:pointer">
        <div style="flex:1;min-width:0">
          <div style="font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.titulo}</div>
          <div style="margin-top:4px">
            <span style="font-size:11px;font-weight:600;padding:2px 8px;border-radius:6px;background:${cor.bg};color:${cor.color};text-transform:uppercase;letter-spacing:0.4px">${r.categoria}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-shrink:0">
          <button onclick="event.stopPropagation();editarReceita('${r.id}')" style="background:var(--paper3);border:1px solid var(--border);border-radius:6px;color:var(--muted);padding:4px 8px;font-size:11px;cursor:pointer">✏️</button>
          <button onclick="event.stopPropagation();apagarReceita('${r.id}')" style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.2);border-radius:6px;color:#ef4444;padding:4px 8px;font-size:11px;cursor:pointer">🗑</button>
          <div id="receita-chevron-${r.id}" style="color:var(--muted);font-size:12px;transition:transform 0.2s">▼</div>
        </div>
      </div>
      <div id="receita-detail-${r.id}" style="display:none;padding:0 16px 14px 16px;border-top:1px solid var(--border)">
        ${r.ingredientes ? `<div style="margin-top:12px"><div style="font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;margin-bottom:6px">Ingredientes</div><div style="font-size:13px;color:var(--ink);line-height:1.7;white-space:pre-line">${r.ingredientes}</div></div>` : ''}
        ${r.modoPreparacao ? `<div style="margin-top:12px"><div style="font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;margin-bottom:6px">Modo de preparação</div><div style="font-size:13px;color:var(--ink);line-height:1.7;white-space:pre-line">${r.modoPreparacao}</div></div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function toggleReceita(id) {
  const detail  = document.getElementById(`receita-detail-${id}`);
  const chevron = document.getElementById(`receita-chevron-${id}`);
  if (!detail) return;
  const aberto = detail.style.display !== 'none';
  detail.style.display = aberto ? 'none' : 'block';
  if (chevron) chevron.style.transform = aberto ? '' : 'rotate(180deg)';
}

function filtrarReceitas(categoria) {
  receitasFiltroActivo = categoria;
  document.querySelectorAll('.receita-filtro').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.toLowerCase().includes(categoria === 'todas' ? 'todas' : categoria));
  });
  renderReceitas();
}

function abrirFormReceita() {
  document.getElementById('receita-edit-id').value = '';
  document.getElementById('receita-titulo').value = '';
  document.getElementById('receita-categoria').value = 'refeição normal';
  document.getElementById('receita-ingredientes').value = '';
  document.getElementById('receita-modo').value = '';
  document.getElementById('receita-form-titulo-label').textContent = 'Nova receita';
  document.getElementById('receita-form-container').style.display = 'block';
  document.getElementById('receita-titulo').focus();
}

function fecharFormReceita() {
  document.getElementById('receita-form-container').style.display = 'none';
}

function editarReceita(id) {
  const r = (appState.receitas || []).find(r => r.id === id);
  if (!r) return;
  document.getElementById('receita-edit-id').value    = r.id;
  document.getElementById('receita-titulo').value     = r.titulo;
  document.getElementById('receita-categoria').value  = r.categoria;
  document.getElementById('receita-ingredientes').value = r.ingredientes || '';
  document.getElementById('receita-modo').value       = r.modoPreparacao || '';
  document.getElementById('receita-form-titulo-label').textContent = 'Editar receita';
  document.getElementById('receita-form-container').style.display = 'block';
  document.getElementById('receita-titulo').focus();
}

async function guardarReceita() {
  const id             = document.getElementById('receita-edit-id').value;
  const titulo         = document.getElementById('receita-titulo').value.trim();
  const categoria      = document.getElementById('receita-categoria').value;
  const ingredientes   = document.getElementById('receita-ingredientes').value.trim();
  const modoPreparacao = document.getElementById('receita-modo').value.trim();

  if (!titulo) { showAlert('⚠️ O título é obrigatório.', 'error'); return; }

  try {
    const res = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id || undefined, titulo, categoria, ingredientes, modoPreparacao })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro ao guardar');
    fecharFormReceita();
    await carregarReceitas();
    showAlert(`✅ Receita "${titulo}" guardada!`, 'success');
  } catch (err) {
    showAlert('❌ Erro ao guardar receita: ' + err.message, 'error');
  }
}

async function apagarReceita(id) {
  const r = (appState.receitas || []).find(r => r.id === id);
  if (!r) return;
  if (!confirm(`Apagar a receita "${r.titulo}"?`)) return;
  try {
    await fetch(`${API_BASE}/receitas`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    await carregarReceitas();
    showAlert('✅ Receita apagada.', 'success');
  } catch (err) {
    showAlert('❌ Erro ao apagar: ' + err.message, 'error');
  }
}

async function sugerirReceitaIA() {
  const btn = document.getElementById('btn-sugerir-receita');
  btn.disabled = true; btn.textContent = '⏳ A gerar...';

  const ftp       = getActiveFtp() || 240;
  const treinos   = appState.workouts || [];
  const treino    = treinos[0];
  const tss       = treino ? Math.round(treino.icu_training_load || 0) : 0;
  const tipo      = treino ? (treino.name || treino.type || 'Treino') : 'Treino genérico';
  const duracao   = treino ? Math.round((treino.moving_time || 0) / 60) : 60;
  const categoria = tss > 80 ? 'pós-treino' : tss > 40 ? 'pré-treino' : 'refeição normal';

  try {
    const model    = selectedModel;
    const provider = selectedProvider;
    const res  = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modo: 'sugerir',
        ftp, tss, tipo, duracao, categoria,
        model, provider
      })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro na IA');

    const r = data.receita;
    document.getElementById('receita-titulo').value       = r.titulo || '';
    document.getElementById('receita-categoria').value    = r.categoria || categoria;
    document.getElementById('receita-ingredientes').value = r.ingredientes || '';
    document.getElementById('receita-modo').value         = r.modoPreparacao || '';
    document.getElementById('receita-edit-id').value      = '';
    document.getElementById('receita-form-titulo-label').textContent = '✨ Receita sugerida pela IA';
    document.getElementById('receita-form-container').style.display = 'block';
    showAlert('✅ Receita gerada! Revê e guarda.', 'success');
  } catch (err) {
    showAlert('❌ Erro ao gerar receita: ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = '✨ Sugerir';
  }
}

async function importarReceita() {
  const url   = (document.getElementById('receita-import-url').value || '').trim();
  const texto = (document.getElementById('receita-import-texto').value || '').trim();
  if (!url && !texto) { showAlert('Cola um link ou o texto da receita.'); return; }

  const btn = document.getElementById('btn-importar-receita');
  btn.disabled = true; btn.textContent = '⏳ A importar...';

  try {
    const res = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'importar', url, texto, model: selectedModel, provider: selectedProvider })
    });
    const data = await res.json().catch(() => ({ error: 'Resposta inválida do servidor' }));
    if (!res.ok || data.error) {
      if (data.precisaTexto) { // link não legível → abrir o campo de texto
        document.getElementById('receita-import-texto-wrap').open = true;
        document.getElementById('receita-import-texto').focus();
      }
      throw new Error(data.error || 'Erro ao importar');
    }

    const r = data.receita;
    document.getElementById('receita-titulo').value       = r.titulo || '';
    document.getElementById('receita-categoria').value    = r.categoria || 'refeição normal';
    document.getElementById('receita-ingredientes').value = r.ingredientes || '';
    document.getElementById('receita-modo').value         = r.modoPreparacao || '';
    document.getElementById('receita-edit-id').value      = '';
    document.getElementById('receita-form-titulo-label').textContent = '📥 Receita importada — revê e guarda';
    document.getElementById('receita-form-container').style.display = 'block';
    document.getElementById('receita-form-container').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showAlert('✅ Receita importada! Revê e guarda.', 'success');
  } catch (err) {
    showAlert('❌ ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = '📥 Importar';
  }
}

// ── TAB CORRIDA ───────────────────────────────────────────────────────────────

const TIPO_TREINO_COR = {
  'Fácil':       { bg: 'rgba(16,185,129,0.1)',  cor: '#10b981' },
  'Longo':       { bg: 'rgba(59,130,246,0.1)',   cor: '#3b82f6' },
  'Intervalo':   { bg: 'rgba(232,93,4,0.1)',     cor: 'var(--orange)' },
  'Recuperação': { bg: 'rgba(148,163,184,0.1)',  cor: '#94a3b8' },
};

async function carregarCorrida() {
  try {
    const res  = await fetch(`${API_BASE}/corrida`);
    const data = await res.json();
    if (data.prefs) restaurarPrefs(data.prefs);
    if (data.plano) renderPlanoCorrida(data.plano);
    renderHistoricoCorridas();
  } catch (err) {
    console.warn('Erro ao carregar corrida:', err.message);
  }
}

function restaurarPrefs(prefs) {
  document.querySelectorAll('.corrida-dia').forEach(cb => {
    cb.checked = (prefs.dias || []).includes(parseInt(cb.value));
  });
  if (prefs.distancia) document.getElementById('corrida-distancia').value = prefs.distancia;
  if (prefs.ritmo)     document.getElementById('corrida-ritmo').value     = prefs.ritmo;
  if (prefs.tipo)      document.getElementById('corrida-tipo').value      = prefs.tipo;
}

function renderPlanoCorrida(plano) {
  const container = document.getElementById('corrida-plano-container');
  const diasDiv   = document.getElementById('corrida-plano-dias');
  const alertaCarga = document.getElementById('corrida-alerta-carga');
  if (!container || !diasDiv) return;

  if (alertaCarga) alertaCarga.style.display = plano.alertaCarga ? '' : 'none';

  const dias = plano.diasTreino || [];
  if (!dias.length) { container.style.display = 'none'; return; }

  diasDiv.innerHTML = dias.map(d => {
    const estilo = TIPO_TREINO_COR[d.tipo] || { bg: 'rgba(148,163,184,0.1)', cor: '#94a3b8' };
    return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;padding:14px 16px;margin-bottom:10px;display:flex;align-items:center;gap:14px">
      <div style="width:44px;height:44px;border-radius:10px;background:${estilo.bg};display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0">🏃</div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
          <div style="font-size:14px;font-weight:700;color:var(--ink)">${d.dia}</div>
          <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:6px;background:${estilo.bg};color:${estilo.cor};text-transform:uppercase">${d.tipo}</span>
        </div>
        <div style="font-size:12px;color:var(--muted)">${d.distancia}km · ${d.ritmo} min/km</div>
        ${d.nota ? `<div style="font-size:12px;color:var(--muted);margin-top:4px;font-style:italic">${d.nota}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  container.style.display = 'block';
}

function renderHistoricoCorridas() {
  const div = document.getElementById('corrida-historico');
  if (!div) return;

  const corridas = (appState.workouts || []).filter(w =>
    (w.type || '').toLowerCase() === 'run' || (w.type || '').toLowerCase() === 'virtualrun'
  ).slice(0, 10);

  if (!corridas.length) {
    div.innerHTML = `<div class="empty-state"><div class="empty-icon">🏃</div><p>Sem corridas registadas no Intervals.icu.</p></div>`;
    return;
  }

  div.innerHTML = corridas.map(r => {
    const km   = (r.distance / 1000).toFixed(1);
    const mins = Math.round(r.moving_time / 60);
    const ritmo = r.distance > 0 ? `${Math.floor(r.moving_time / r.distance * 1000 / 60)}:${String(Math.round(r.moving_time / r.distance * 1000 % 60)).padStart(2,'0')}` : '—';
    const data  = new Date(r.start_date_local).toLocaleDateString('pt-PT');
    return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-size:13px;font-weight:600;color:var(--ink)">${r.name || 'Corrida'}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">${data} · ${mins}min · ${ritmo} min/km</div>
      </div>
      <div style="font-size:18px;font-weight:700;color:var(--orange)">${km}km</div>
    </div>`;
  }).join('');
}

async function gerarPlanoCorrida() {
  const dias = [...document.querySelectorAll('.corrida-dia:checked')].map(cb => parseInt(cb.value));
  if (!dias.length) { showAlert('⚠️ Selecciona pelo menos um dia.', 'error'); return; }

  const distancia = parseInt(document.getElementById('corrida-distancia').value);
  const ritmo     = document.getElementById('corrida-ritmo').value.trim();
  const tipo      = document.getElementById('corrida-tipo').value;

  const btn = document.getElementById('btn-gerar-corrida');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ A gerar...'; }

  const prefs = { dias, distancia, ritmo, tipo };

  // TSS de ciclismo da semana actual
  const hoje    = new Date();
  const monday  = new Date(hoje); monday.setDate(hoje.getDate() - ((hoje.getDay() + 6) % 7)); monday.setHours(0,0,0,0);
  const tssSemanaCiclismo = (appState.workouts || [])
    .filter(w => new Date(w.start_date_local) >= monday && (w.type||'').toLowerCase() !== 'run')
    .reduce((s, w) => s + (w.icu_training_load || 0), 0);

  const recentRuns = (appState.workouts || []).filter(w => (w.type||'').toLowerCase() === 'run').slice(0, 5);

  try {
    const res  = await fetch(`${API_BASE}/corrida`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefs, gerarPlano: true, tssSemanaCiclismo, recentRuns, model: selectedModel, provider: selectedProvider })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro na IA');
    renderPlanoCorrida(data.plano);
    showAlert('✅ Plano de corrida gerado!', 'success');
  } catch (err) {
    showAlert('❌ Erro ao gerar plano: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Gerar plano'; }
  }
}

// ── TAB IDEIAS — backlog de melhorias futuras, numeradas e com estado ──────
// ═══════════════════════════════════════════════════════════════════════════
const IDEIAS = [
  {
    num: 1,
    titulo: 'Consolidar motor v2 no principal',
    desc: 'Quando os 9 tipos da tab Treinos (v2) estiverem validados como cativantes, migrar workout-engine-v2.js para substituir o workout-engine.js principal e eliminar a duplicação (2 motores, 2 endpoints).',
    estado: 'feito',
    versao: 'v94',
  },
  {
    num: 2,
    titulo: '1 treino sugerido + 8 rascunhos locais',
    desc: 'Ao analisar, gerar via IA apenas o treino recomendado pelo TSB/CTL/ATL. Os outros 8 tipos ficam como "rascunho" com valores estimados localmente (fórmulas fixas, sem IA). Cada rascunho tem um botão "Criar" que só aí chama a IA para gerar a estrutura rica. Reduz chamadas de API.',
    estado: 'feito',
    versao: 'v91',
  },
  {
    num: 3,
    titulo: 'Tab Feedback de treinos',
    desc: 'Nova tab com dropdown para escolher entre treinos REALIZADOS (Intervals.icu) e treinos GERADOS pela app, ambos com perguntas de escolha múltipla próprias. Alerta visual para pendentes por responder.',
    estado: 'feito',
    versao: 'v87',
    notas: [
      'PERGUNTAS CONFIRMADAS — REALIZADOS: sensação geral (fácil/equilibrado/difícil), cumpriu a estrutura (sim/parcial/não), como ficaste depois (recuperado/cansado/esgotado), duração adequada (curto/bem/longo), momento mais difícil (texto livre opcional)',
      'PERGUNTAS CONFIRMADAS — GERADOS: estrutura interessante/variada (sim/neutro/monótono), intensidade adequada (sim/fácil/intenso), usarias este treino (sim/talvez/não), combinação de zonas coerente (sim/estranha/não percebi), explicação do treinador fez sentido (sim/confusa/não li)',
      'ACESSO: dropdown na tab Feedback para escolher treino + a tab mostra automaticamente os pendentes ao abrir, sem precisar de escolher primeiro.',
      'ARMAZENAMENTO: Redis (mesma base dos rascunhos/RC), persistente entre dispositivos.',
      'LEMBRAR MAIS TARDE: decidir como o feedback acumulado deve influenciar o prompt das próximas gerações (ex: resumo automático "últimos 3 anaeróbicos avaliados como demasiado intensos")'
    ]
  },
  {
    num: 4,
    titulo: 'Guardar correcções de RC manualmente (Redis)',
    desc: 'Visto que o Intervals.icu não aceita override de average_heartrate/max_heartrate via API, guardar a correcção do Fred no nosso próprio Redis (por activityId) e usar esse valor corrigido nos prompts da IA, sem tentar alterar o Intervals.icu.',
    estado: 'feito',
    versao: 'v96',
    notas: [
      'LIMITES CONFIRMADOS (pesquisa Jun/2026): plano gratuito Upstash = 256MB armazenamento + 500.000 comandos/mês. Não há limite de "dias" — depende só do espaço usado. Uma correcção simples {activityId, field, value} ocupa bytes, por isso o 256MB chega para milhares de registos sem problema.',
      'RISCO DE COERÊNCIA (identificado pelo Fred): nunca dizer ao prompt um período fixo (ex: "últimos 30 dias") que não corresponda à garantia real dos dados guardados — gera falsas conclusões da IA. Solução: o prompt deve sempre indicar a janela REAL existente (ex: "9 correcções guardadas, a mais antiga de 12/06/2026"), nunca um número assumido.',
      'DECISÃO: guardar por JANELA DE DIAS (não por nº fixo de treinos) — expiração automática via EXPIRE do Redis, mais coerente com TSB(7d)/CTL(42d) já usados na app. Janela escolhida: 30 DIAS.',
    ]
  },
  {
    num: 5,
    titulo: 'Destacar visualmente treinos com RC corrigido',
    desc: 'Na tabela "Últimos Treinos", a linha completa de um treino que tenha uma correcção de RC Médio/Máximo guardada (ver ideia #4) deve ficar com uma cor de fundo diferente, para ser imediatamente visível quais os dados que estão a ser usados nos prompts da IA são valores corrigidos manualmente em vez dos originais do Intervals.icu.',
    estado: 'feito',
    versao: 'v96',
  },
  {
    num: 6,
    titulo: 'Tab Receitas',
    desc: 'Nova tab para o Fred inserir e consultar receitas (lista própria, fora do fluxo de treinos). Estrutura base: título, ingredientes, modo de preparação, e talvez categoria (pequeno-almoço, pré-treino, pós-treino, refeição normal).',
    estado: 'feito',
    versao: 'v99',
    notas: [
      'IDEIAS RELACIONADAS (a decidir quais incluir):',
      '— Ligar receitas a contexto de treino: marcar uma receita como "pré-treino" ou "pós-treino" e sugerir automaticamente com base no TSS/duração do treino do dia (ex: treino intenso hoje → sugerir receita de recuperação com mais hidratos)',
      '— Campo de macros por receita (hidratos/proteína/gordura, mesmo que estimados à mão) para cruzar com as necessidades calóricas de um dia de treino pesado',
      '— Pesquisa/filtro por ingrediente ou categoria, já que a lista cresce com o tempo',
      '— Marcar receitas favoritas para acesso rápido',
      '— Campo de "tempo de preparação" para filtrar por receitas rápidas em dias de pouco tempo',
      '— Possibilidade de duplicar/ajustar porções (similar ao componente recipe_display já usado noutros contextos)',
    ]
  },
  {
    num: 7,
    titulo: 'Resumo Semanal automático',
    desc: 'Todas as segundas-feiras, a app mostra um resumo da semana anterior: TSS total, treinos feitos, sensação média (do feedback), e uma frase gerada pela IA a comentar a semana.',
    estado: 'feito',
    versao: 'v100'
  },
  {
    num: 8,
    titulo: 'Alerta de destreino',
    desc: 'Se passarem mais de 5 dias sem actividade registada no Intervals.icu, a app mostra um aviso subtil e sugere um treino de retoma leve.',
    estado: 'feito',
    versao: 'v101',
  },
  {
    num: 9,
    titulo: 'Modo Competição',
    desc: 'Quando tens uma prova marcada, activas este modo com a data e a app ajusta automaticamente as sugestões de treino para um pico de forma nessa data, com redução de carga progressiva.',
    estado: 'feito',
    versao: 'v103',
  },
  {
    num: 10,
    titulo: 'Sugestão de hidratação/nutrição',
    desc: 'Com base no TSS e duração do treino do dia, mostrar uma estimativa simples de necessidades de hidratação e hidratos de carbono. Ex: "~500ml/hora · ~60g HC".',
    estado: 'feito',
    versao: 'v104',
  },
  {
    num: 11,
    titulo: 'Registo de peso corporal',
    desc: 'Inserir o peso manualmente (ou via Zepp se disponível) e acompanhar a evolução num gráfico simples. Cruzar com o TSS para ver padrões — semanas de carga alta tendem a reter água, semanas de recuperação o peso normaliza.',
    estado: 'feito',
    versao: 'v105',
  },
  {
    num: 12,
    titulo: 'Análise de cadência',
    desc: 'Se o Intervals.icu tiver dados de cadência, mostrar a cadência média por zona de potência — útil para XCO onde a eficiência pedalar é crítica.',
    estado: 'pendente'
  },
  {
    num: 13,
    titulo: 'Detecção automática de plateau',
    desc: 'Se o FTP não evolui há X semanas e o CTL está estagnado, a IA detecta e sugere uma mudança de estímulo — ex: semana de choque, novo tipo de treino, redução de volume.',
    estado: 'feito',
    versao: 'v106',
  },
  {
    num: 14,
    titulo: 'Integração com previsão meteorológica',
    desc: 'Com base na localização, mostrar a previsão do tempo para os próximos dias e sugerir se o treino é melhor fazer indoor (MyWhoosh) ou outdoor.',
    estado: 'pendente'
  },
  {
    num: 15,
    titulo: 'Resumo mensal em linguagem natural',
    desc: 'No fim de cada mês, a IA gera um parágrafo a resumir o mês: pontos fortes, pontos a melhorar, tendências observadas no feedback dado. Guardado para consulta futura.',
    estado: 'feito',
    versao: 'v107'
  },
  {
    num: 16,
    titulo: 'Perfil de atleta dinâmico',
    desc: 'Uma página de perfil que agrega os dados chave: FTP actual, FTP máximo histórico, CTL máximo, tipo de treino preferido (baseado no feedback), pontos fortes e fracos detectados pela IA.',
    estado: 'pendente'
  },
  {
    num: 17,
    titulo: 'Simulador de corrida',
    desc: 'Com base no FTP e CTL actuais, estimar o tempo esperado num percurso XCO típico (ex: 1h30 com X metros de desnível), e comparar com simulações anteriores para ver a evolução.',
    estado: 'pendente'
  },
  {
    num: 18,
    titulo: 'Relatório pré-prova',
    desc: '3 dias antes de uma competição marcada (ver ideia #9 — Modo Competição), a IA gera um relatório personalizado: estado de forma actual, sugestões de activação, nutrição nos dias anteriores, e o que evitar.',
    estado: 'pendente'
  },
  {
    num: 19,
    titulo: 'Feedback influencia geração de treinos',
    desc: 'Os feedbacks acumulados (ideia #3) passam ao prompt da IA como contexto para a geração de treinos. A IA usa o feedback com inteligência: "treino difícil" num dia de alta intensidade planeada é normal e não ajusta nada; "treino difícil" repetido 3 vezes seguidas em intensidade moderada é sinal real e reduz carga; "esgotado depois" com TSB positivo pode ser factor externo (sono, stress) — a IA nota mas não reduz treino. O feedback complementa os dados fisiológicos do Intervals.icu mas nunca os substitui — tem peso menor na decisão.',
    estado: 'pendente',
    notas: [
      'Atenção: "Mas depois existe a probabilidade de ao dizer que o treino foi difícil.. vai a seguir fazer um treino soft?" — a IA não deve reagir a feedbacks isolados, só a padrões repetidos.',
      'O feedback nunca substitui CTL/ATL/TSB — é contexto complementar com peso menor.',
    ]
  },
  {
    num: 20,
    titulo: 'Treino por objectivo de corrida',
    desc: 'Inserir as características de uma prova futura (distância, desnível, tipo de terreno) e a IA gera um bloco de treinos específico para preparar esse evento.',
    estado: 'pendente'
  },
  {
    num: 21,
    titulo: 'Registo de equipamento (ProBikeGarage)',
    desc: 'Integração com a API do ProBikeGarage para mostrar bicicletas e componentes instalados, quilometragem acumulada por componente, e alertas quando um componente se aproxima do limite de substituição.',
    estado: 'feito',
    versao: 'v110',
    notas: [
      'API usa bearer token — o Fred captura o token nas ferramentas de developer do browser enquanto usa o ProBikeGarage.',
      'Repositório de referência para perceber a API: https://github.com/mfa/probikegarage-to-sqlite',
    ]
  },
  {
    num: 22,
    titulo: 'Monitor de armazenamento Redis',
    desc: 'Painel (na tab Ideias ou Features) que mostra o uso actual do Redis: número de chaves por tipo (feedbacks, receitas, correcções RC, histórico IA), tamanho estimado, e percentagem do limite do plano Upstash gratuito. Alerta visual quando o uso ultrapassar 80% do limite, com sugestão de limpeza (apagar feedbacks mais antigos, receitas não utilizadas, etc.).',
    estado: 'pendente',
    notas: [
      'Upstash free tier: 10.000 comandos/dia e 256MB de armazenamento.',
      'Usar DBSIZE para contar chaves totais e INFO memory para tamanho estimado via API REST do Upstash.',
      'Mostrar breakdown por prefixo: hr_correction:*, receita:*, feedback:*, workout:*, etc.',
    ]
  },
];

const IDEIA_CORES = {
  pendente: { bg: 'rgba(251,191,36,0.08)', border: 'rgba(251,191,36,0.4)', badge: '#fbbf24', label: '🟡 Por fazer' },
  progresso: { bg: 'rgba(59,130,246,0.08)', border: 'rgba(59,130,246,0.4)', badge: '#3b82f6', label: '🔵 Em progresso' },
  feito: { bg: 'rgba(74,222,128,0.08)', border: 'rgba(74,222,128,0.4)', badge: '#4ade80', label: '🟢 Feito' },
};

function renderIdeias() {
  const grid = document.getElementById('ideias-grid');
  if (!grid) return;

  const ORDEM_ESTADO = { progresso: 0, pendente: 1, feito: 2 };
  const ideiasOrdenadas = [...IDEIAS].sort((a, b) => {
    const oa = ORDEM_ESTADO[a.estado] ?? 1;
    const ob = ORDEM_ESTADO[b.estado] ?? 1;
    if (oa !== ob) return oa - ob;
    return a.num - b.num; // dentro do mesmo estado, ordem numérica
  });

  grid.innerHTML = ideiasOrdenadas.map(ideia => {
    const cor = IDEIA_CORES[ideia.estado] || IDEIA_CORES.pendente;
    const notasHtml = (ideia.notas || []).map(n => `<li style="margin-bottom:4px">${n}</li>`).join('');
    return `
      <div style="background:${cor.bg};border:1px solid ${cor.border};border-radius:10px;padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-family:'JetBrains Mono',monospace;font-size:13px;color:${cor.badge};font-weight:700">#${ideia.num}</span>
          <span style="font-size:12px;color:${cor.badge};font-weight:600;text-transform:uppercase;letter-spacing:0.5px">${cor.label}${ideia.versao ? ` · ${ideia.versao}` : ''}</span>
        </div>
        <div style="font-size:16px;font-weight:600;color:var(--ink);margin-bottom:6px">${ideia.titulo}</div>
        <div style="font-size:14px;color:var(--muted);line-height:1.5">${ideia.desc}</div>
        ${notasHtml ? `<ul style="margin-top:8px;padding-left:16px;font-size:13px;color:var(--muted2);line-height:1.5">${notasHtml}</ul>` : ''}
      </div>`;
  }).join('');
}

// Renderizar ao trocar para a tab (hook simples, sem alterar switchTab existente)
const _origSwitchTabIdeias = switchTab;
switchTab = function(tab) {
  _origSwitchTabIdeias(tab);
  if (tab === 'ideias')   renderIdeias();
  if (tab === 'feedback') carregarFeedback();
  if (tab === 'receitas') carregarReceitas();
  if (tab === 'plan7')    carregarProva();
  if (tab === 'resumos')  { atualizarResumoSemanalStats(); carregarResumosMensais(); }
  if (tab === 'equipamento') carregarEquipamento();
  if (tab === 'corrida')    carregarCorrida();
};

// ═══════════════════════════════════════════════════════════════════════════
// ── TAB FEEDBACK — avaliar treinos realizados e gerados (ideia #3) ─────────
// ═══════════════════════════════════════════════════════════════════════════

const FB_PERGUNTAS_REALIZADO = [
  { id: 'sensacao',   texto: 'Como foi a sensação geral?', opcoes: ['Fácil', 'Equilibrado', 'Difícil'] },
  { id: 'estrutura',  texto: 'Conseguiste cumprir a estrutura como planeado?', opcoes: ['Sim', 'Parcialmente', 'Não, tive de cortar'] },
  { id: 'recuperacao',texto: 'Como ficaste depois?', opcoes: ['Recuperado', 'Cansado normal', 'Esgotado'] },
  { id: 'duracao',    texto: 'A duração pareceu-te adequada?', opcoes: ['Curto demais', 'Bem', 'Longo demais'] },
  { id: 'momento_dificil', texto: 'Momento mais difícil (opcional)', tipo: 'texto' }
];

const FB_PERGUNTAS_GERADO = [
  { id: 'estrutura_variada', texto: 'A estrutura pareceu-te interessante e variada?', opcoes: ['Sim, gostei', 'Neutro', 'Monótono'] },
  { id: 'intensidade',       texto: 'A intensidade pareceu-te adequada?', opcoes: ['Sim', 'Demasiado fácil', 'Demasiado intenso'] },
  { id: 'usarias',           texto: 'Usarias este treino?', opcoes: ['Sim', 'Talvez, com ajustes', 'Não'] },
  { id: 'zonas_coerentes',   texto: 'A combinação de zonas fez sentido?', opcoes: ['Sim', 'Estranha', 'Não percebi'] },
  { id: 'explicacao',        texto: 'A explicação do treinador fez sentido?', opcoes: ['Sim', 'Confusa', 'Não li'] }
];

const FB_ICONS = { recovery:'🔄', endurance:'📊', tempo:'🎵', sweetspot:'🎯', threshold:'💪', overunder:'🔀', vo2max:'⚡', anaerobic:'🚀', sprint:'💥' };

let fbState = { pendentesGerados: [], feedbackGeradoDado: {}, feedbackRealizadoDado: {}, formAberto: null };

async function carregarFeedback() {
  const realizados14d = (appState.workouts || []).filter(w => {
    const d = new Date(w.start_date_local);
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 14);
    return d >= cutoff;
  });
  const activityIds = realizados14d.map(w => w.id).filter(Boolean).join(',');

  try {
    const res = await fetch(`${API_BASE}/feedback?activityIds=${encodeURIComponent(activityIds)}`);
    const data = await res.json();
    fbState.pendentesGerados      = data.pendentesGerados || [];
    fbState.feedbackGeradoDado    = data.feedbackGeradoDado || {};
    fbState.feedbackRealizadoDado = data.feedbackRealizadoDado || {};
  } catch (err) {
    console.error('[feedback] erro ao carregar:', err);
    fbState.pendentesGerados = []; fbState.feedbackGeradoDado = {}; fbState.feedbackRealizadoDado = {};
  }

  const pendentesRealizados = realizados14d.filter(w => !fbState.feedbackRealizadoDado[w.id]);

  // Contadores
  document.getElementById('fb-count-realizados').textContent = pendentesRealizados.length;
  document.getElementById('fb-count-gerados').textContent    = fbState.pendentesGerados.length;

  // Badge na tab
  const badge = document.getElementById('feedback-pendentes-badge');
  const totalPendentes = pendentesRealizados.length + fbState.pendentesGerados.length;
  if (badge) {
    if (totalPendentes > 0) { badge.textContent = ` (${totalPendentes})`; badge.style.display = 'inline'; }
    else { badge.style.display = 'none'; }
  }

  // Lista automática de pendentes
  const list = document.getElementById('fb-pendentes-list');
  if (totalPendentes === 0) {
    list.innerHTML = `<div style="text-align:center;padding:24px 12px;color:var(--muted);font-size:13px">✅ Sem treinos pendentes de avaliação.</div>`;
  } else {
    const cardsRealizados = pendentesRealizados.map(w => {
      const data = w.start_date_local ? w.start_date_local.slice(0,10).split('-').reverse().join('/') : '—';
      const dur  = w.moving_time ? Math.round(w.moving_time/60) + 'min' : '—';
      const tss  = w.icu_training_load > 0 ? Math.round(w.icu_training_load) + ' TSS' : '';
      const nome = w.name || w.type || 'Treino';
      return `<div class="fb-pending-card" onclick="abrirFormRealizado('${w.id}')" style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:10px;display:flex;align-items:center;gap:12px;cursor:pointer">
        <div style="font-size:22px;width:38px;height:38px;background:rgba(59,130,246,0.12);border-radius:9px;display:flex;align-items:center;justify-content:center;flex-shrink:0">🚴</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:14px;font-weight:600">${nome}</div>
          <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-top:2px">${data} · ${dur}${tss?' · '+tss:''}</div>
        </div>
        <div style="font-size:10px;font-weight:600;padding:3px 8px;border-radius:6px;background:rgba(59,130,246,0.12);color:#3b82f6;text-transform:uppercase">Realizado</div>
      </div>`;
    }).join('');

    const cardsGerados = fbState.pendentesGerados.map(item => {
      const w = item.workout;
      const icon = FB_ICONS[w.type] || '🤖';
      return `<div class="fb-pending-card" onclick="abrirFormGerado('${item.id}')" style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:10px;display:flex;align-items:center;gap:12px;cursor:pointer">
        <div style="font-size:22px;width:38px;height:38px;background:rgba(232,93,4,0.12);border-radius:9px;display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:14px;font-weight:600">${w.title}</div>
          <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-top:2px">Gerado · ${w.duration}min · ${w.tss} TSS</div>
        </div>
        <div style="font-size:10px;font-weight:600;padding:3px 8px;border-radius:6px;background:rgba(232,93,4,0.12);color:var(--orange);text-transform:uppercase">Gerado</div>
      </div>`;
    }).join('');

    list.innerHTML = cardsRealizados + cardsGerados;
  }

  // Dropdown
  const dropdown = document.getElementById('fb-dropdown');
  let opts = '<option value="">📋 Selecionar treino...</option>';
  if (realizados14d.length > 0) {
    opts += '<optgroup label="Realizados">';
    realizados14d.forEach(w => {
      const data = w.start_date_local ? w.start_date_local.slice(0,10).split('-').reverse().join('/') : '—';
      const jaAvaliado = fbState.feedbackRealizadoDado[w.id] ? ' ✅' : '';
      opts += `<option value="realizado:${w.id}">${data} · ${w.name || w.type}${jaAvaliado}</option>`;
    });
    opts += '</optgroup>';
  }
  const geradosTodos = [...fbState.pendentesGerados, ...Object.keys(fbState.feedbackGeradoDado).map(id => ({ id, workout: null, feedback: fbState.feedbackGeradoDado[id] }))];
  if (geradosTodos.length > 0) {
    opts += '<optgroup label="Gerados">';
    fbState.pendentesGerados.forEach(item => {
      opts += `<option value="gerado:${item.id}">${item.workout.title}</option>`;
    });
    opts += '</optgroup>';
  }
  dropdown.innerHTML = opts;

  document.getElementById('fb-form-container').innerHTML = '';
  fbState.formAberto = null;

  renderAvaliados(realizados14d);
}

function renderAvaliados(realizados14d) {
  const section = document.getElementById('fb-avaliados-section');
  const list    = document.getElementById('fb-avaliados-list');
  if (!section || !list) return;

  // Construir lista de avaliados: realizados + gerados, ordenados do mais recente
  const itens = [];

  // Realizados avaliados
  (realizados14d || []).forEach(w => {
    const fb = fbState.feedbackRealizadoDado[w.id];
    if (!fb) return;
    const data = w.start_date_local ? w.start_date_local.slice(0,10) : '';
    itens.push({
      tipo: 'realizado',
      nome: w.name || w.type || 'Treino',
      data,
      dataDisplay: data ? data.split('-').reverse().join('/') : '—',
      dur: w.moving_time ? Math.round(w.moving_time/60) + 'min' : '',
      fb,
      perguntas: FB_PERGUNTAS_REALIZADO
    });
  });

  // Gerados avaliados
  Object.entries(fbState.feedbackGeradoDado).forEach(([id, fb]) => {
    const item = fbState.pendentesGerados.find(p => p.id === id);
    const w = item ? item.workout : null;
    itens.push({
      tipo: 'gerado',
      nome: w ? w.title : id,
      data: fb.timestamp ? fb.timestamp.slice(0,10) : '',
      dataDisplay: fb.timestamp ? fb.timestamp.slice(0,10).split('-').reverse().join('/') : '—',
      dur: w ? w.duration + 'min' : '',
      fb,
      perguntas: FB_PERGUNTAS_GERADO
    });
  });

  if (itens.length === 0) {
    section.style.display = 'none';
    return;
  }

  // Ordenar: mais recentes primeiro
  itens.sort((a, b) => (b.data || '').localeCompare(a.data || ''));

  section.style.display = 'block';
  list.innerHTML = itens.map((item, idx) => {
    const isBadgeRealizado = item.tipo === 'realizado';
    const badgeBg  = isBadgeRealizado ? 'rgba(59,130,246,0.12)' : 'rgba(232,93,4,0.12)';
    const badgeCol = isBadgeRealizado ? '#3b82f6' : 'var(--orange)';
    const badgeLabel = isBadgeRealizado ? 'Realizado' : 'Gerado';
    const icon = isBadgeRealizado ? '🚴' : '🤖';

    // Linhas de respostas
    const linhasRespostas = item.perguntas.map(p => {
      const resp = item.fb.respostas?.[p.id];
      if (!resp) return '';
      return `<div style="display:flex;justify-content:space-between;font-size:11px;padding:3px 0;border-bottom:1px solid var(--border)">
        <span style="color:var(--muted)">${p.texto}</span>
        <span style="font-weight:600;color:var(--ink);text-align:right;max-width:50%">${resp}</span>
      </div>`;
    }).filter(Boolean).join('');

    return `<div style="background:var(--paper2);border:1px solid var(--border);border-radius:12px;margin-bottom:10px;overflow:hidden">
      <div onclick="toggleAvaliadoCard(${idx})" style="padding:12px 14px;display:flex;align-items:center;gap:12px;cursor:pointer">
        <div style="font-size:20px;width:36px;height:36px;background:${badgeBg};border-radius:9px;display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${item.nome}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:2px">${item.dataDisplay}${item.dur ? ' · ' + item.dur : ''}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
          <div style="font-size:10px;font-weight:600;padding:3px 8px;border-radius:6px;background:${badgeBg};color:${badgeCol};text-transform:uppercase">${badgeLabel}</div>
          <div id="avaliado-chevron-${idx}" style="color:var(--muted);font-size:12px;transition:transform 0.2s">▼</div>
        </div>
      </div>
      <div id="avaliado-detail-${idx}" style="display:none;padding:0 14px 12px 14px">
        <div style="border-top:1px solid var(--border);padding-top:10px">${linhasRespostas || '<span style="font-size:12px;color:var(--muted)">Sem respostas registadas.</span>'}</div>
      </div>
    </div>`;
  }).join('');
}

function toggleAvaliadoCard(idx) {
  const detail  = document.getElementById(`avaliado-detail-${idx}`);
  const chevron = document.getElementById(`avaliado-chevron-${idx}`);
  if (!detail) return;
  const aberto = detail.style.display !== 'none';
  detail.style.display = aberto ? 'none' : 'block';
  if (chevron) chevron.style.transform = aberto ? '' : 'rotate(180deg)';
}

function abrirFeedbackDropdown() {
  const val = document.getElementById('fb-dropdown').value;
  if (!val) return;
  const [tipo, id] = val.split(':');
  if (tipo === 'realizado') abrirFormRealizado(id);
  else if (tipo === 'gerado') abrirFormGerado(id);
}

function abrirFormRealizado(activityId) {
  const w = (appState.workouts || []).find(x => String(x.id) === String(activityId));
  if (!w) return;
  fbState.formAberto = { tipo: 'realizado', id: activityId };
  const data = w.start_date_local ? w.start_date_local.slice(0,10).split('-').reverse().join('/') : '—';
  const dur  = w.moving_time ? Math.round(w.moving_time/60) + 'min' : '—';
  renderFbForm({
    icon: '🚴', titulo: w.name || w.type || 'Treino', sub: `${data} · ${dur}`,
    perguntas: FB_PERGUNTAS_REALIZADO, tipo: 'realizado', id: activityId
  });
}

function abrirFormGerado(workoutId) {
  const item = fbState.pendentesGerados.find(x => String(x.id) === String(workoutId));
  if (!item) return;
  fbState.formAberto = { tipo: 'gerado', id: workoutId };
  const w = item.workout;
  renderFbForm({
    icon: FB_ICONS[w.type] || '🏋️', titulo: w.title, sub: `Gerado · ${w.duration}min · ${w.tss} TSS`,
    perguntas: FB_PERGUNTAS_GERADO, tipo: 'gerado', id: workoutId
  });
}

function renderFbForm({ icon, titulo, sub, perguntas, tipo, id }) {
  const container = document.getElementById('fb-form-container');
  const blocos = perguntas.map(p => {
    if (p.tipo === 'texto') {
      return `<div class="question-block" style="margin-bottom:20px">
        <div style="font-size:14px;font-weight:500;margin-bottom:10px">${p.texto}</div>
        <input type="text" id="fb-q-${p.id}" placeholder="Escreve aqui (opcional)..." style="width:100%;background:var(--paper);border:1.5px solid var(--border);border-radius:9px;padding:10px 12px;font-size:13px;font-family:'Outfit',sans-serif;color:var(--ink)">
      </div>`;
    }
    const opts = p.opcoes.map(o => `<div class="fb-option-btn" data-q="${p.id}" data-v="${o}" onclick="selecionarFbOpcao(this)" style="flex:1;min-width:90px;background:var(--paper);border:1.5px solid var(--border);border-radius:9px;padding:10px 8px;font-size:12.5px;text-align:center;color:var(--muted);font-weight:500;cursor:pointer">${o}</div>`).join('');
    return `<div class="question-block" style="margin-bottom:20px">
      <div style="font-size:14px;font-weight:500;margin-bottom:10px">${p.texto}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${opts}</div>
    </div>`;
  }).join('');

  container.innerHTML = `
    <div class="section-label" style="font-size:13px">A avaliar</div>
    <div style="background:var(--paper2);border:1px solid var(--border);border-radius:14px;padding:18px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
        <div style="font-size:20px">${icon}</div>
        <div style="font-size:16px;font-weight:600">${titulo}</div>
      </div>
      <div style="font-size:12px;color:var(--muted);font-family:'JetBrains Mono',monospace;margin-bottom:18px;margin-top:2px">${sub}</div>
      ${blocos}
      <button onclick="guardarFeedback('${tipo}','${id}')" style="width:100%;background:var(--orange);color:white;border:none;border-radius:10px;padding:14px;font-size:14px;font-weight:600;margin-top:6px;font-family:'Outfit',sans-serif;cursor:pointer">Guardar feedback</button>
    </div>`;
  container.scrollIntoView({ behavior:'smooth', block:'nearest' });
}

function selecionarFbOpcao(el) {
  const q = el.dataset.q;
  document.querySelectorAll(`.fb-option-btn[data-q="${q}"]`).forEach(btn => {
    btn.style.borderColor = 'var(--border)'; btn.style.background = 'var(--paper)'; btn.style.color = 'var(--muted)'; btn.style.fontWeight = '500';
    btn.removeAttribute('data-selected');
  });
  el.style.borderColor = 'var(--orange)'; el.style.background = 'rgba(232,93,4,0.08)'; el.style.color = 'var(--orange)'; el.style.fontWeight = '600';
  el.setAttribute('data-selected', 'true');
}

async function guardarFeedback(tipo, id) {
  const perguntas = tipo === 'realizado' ? FB_PERGUNTAS_REALIZADO : FB_PERGUNTAS_GERADO;
  const respostas = {};
  for (const p of perguntas) {
    if (p.tipo === 'texto') {
      const val = document.getElementById(`fb-q-${p.id}`)?.value?.trim();
      if (val) respostas[p.id] = val;
    } else {
      const selecionado = document.querySelector(`.fb-option-btn[data-q="${p.id}"][data-selected="true"]`);
      if (!selecionado) { showAlert(`Por favor responde a: "${p.texto}"`); return; }
      respostas[p.id] = selecionado.dataset.v;
    }
  }

  try {
    const res = await fetch(`${API_BASE}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'save-feedback', tipo, id, respostas })
    });
    let data = {};
    try { data = await res.json(); } catch(_) {}
    if (!res.ok) throw new Error(data.error || `Falha ao guardar (status ${res.status})`);
    showAlert('✅ Feedback guardado!');
    await carregarFeedback();
  } catch (err) {
    console.error('[feedback] erro ao guardar:', err);
    showAlert('Erro ao guardar feedback: ' + err.message);
  }
}

// Guardar um treino gerado no Redis (chamado quando "Criar" é clicado ou o
// recomendado vem pronto) para poder aparecer depois como pendente de feedback.
async function registarTreinoParaFeedback(workoutRec) {
  try {
    await fetch(`${API_BASE}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'save-workout', workoutId: `${workoutRec.type}-${Date.now()}`, workout: workoutRec })
    });
  } catch (err) {
    console.error('[feedback] erro ao registar treino:', err);
  }
}

// ═══════════════════════════════════════════════════════════
// ── INSTAGRAM — Gerador de Stories ──────────────────────────
// ═══════════════════════════════════════════════════════════
const IG_STYLES = ['a', 'b', 'c', 'd', 'e'];
const IG_ZONE_COLORS = {
  a: ['#3d1a5c', '#5c1a7a', '#a11ab8', '#ff2fd4', '#ff5fe0', '#00f0ff'],
  b: ['#ddd8cc', '#cfc8b8', '#0c0c10', '#e85d04', '#c0392b', '#0c0c10'],
  c: ['#0d2f1c', '#154a2b', '#1f6b3d', '#2f9954', '#39ff88', '#baffc9'],
  d: ['#fff', '#ffe3cc', '#0c0c10', '#0c0c10', '#fff', '#0c0c10'],
  e: ['#2a3550', '#374568', '#4a5b8a', '#60a5fa', '#93c5fd', '#dbeafe']
};

let igListaCache  = [];
let igStoryBlob    = null;
let igStoryObjUrl  = null;

function renderInstagramTab() {
  const cont = document.getElementById('instagram-lista');
  if (!cont) return;
  igListaCache = (appState.workouts || []).slice(0, 20);

  if (!igListaCache.length) {
    cont.innerHTML = '<div class="empty-state"><div class="empty-icon">📸</div><p>Sem treinos sincronizados ainda.</p></div>';
    return;
  }

  cont.innerHTML = igListaCache.map((w, idx) => {
    const dur = (w.moving_time || w.elapsed_time) ? formatDuration(w.moving_time || w.elapsed_time) : '—';
    const tss = (w.icu_training_load && w.icu_training_load > 0) ? Math.round(w.icu_training_load) : '—';
    return `<div class="ig-item">
      <div class="ig-item-info">
        <div class="ig-item-name">${w.name || w.type || 'Treino'}</div>
        <div class="ig-item-meta">${formatDate(w.start_date_local)} · ${dur} · TSS ${tss}</div>
      </div>
      <button class="ig-item-btn" data-igidx="${idx}">✨ Criar Story</button>
    </div>`;
  }).join('');

  cont.querySelectorAll('.ig-item-btn').forEach(btn => {
    btn.addEventListener('click', () => criarStoryInstagram(parseInt(btn.dataset.igidx, 10)));
  });
}

function igCaptionFallback(ifVal) {
  if (ifVal >= 0.85) return 'Fui buscar tudo o que tinha. Sem desculpas, sem atalhos.';
  if (ifVal && ifVal < 0.70) return 'Dia de somar quilómetros com a cabeça no lugar. Consistência é o nome do jogo.';
  return 'Mais um treino no plano. Um dia de cada vez, um watt de cada vez.';
}

async function gerarLegendaStoryIA(w, metrics) {
  const ifVal = w.icu_intensity || 0;
  const tom = ifVal >= 0.85
    ? 'foca-te no sofrimento e na intensidade do esforço'
    : (ifVal && ifVal < 0.70)
      ? 'foca-te na recuperação e na consistência'
      : 'foca-te no equilíbrio e na progressão';

  const prompt = `És um atleta de XCO MTB a escrever a legenda de uma Instagram Story sobre o treino que acabou de fazer.

DADOS: ${w.name || w.type || 'Treino'}, ${metrics.duracao}, potência média ${metrics.watts}W, FC média ${metrics.hr}bpm, TSS ${metrics.tss}, IF ${ifVal ? ifVal.toFixed(2) : '—'}.

Escreve APENAS 1 a 2 linhas curtas, em primeira pessoa, tom motivador e autêntico (não corporativo), ${tom}. Português europeu. Sem hashtags, sem emojis, sem aspas, sem introduções — responde só com a frase.`;

  try {
    const res  = await fetch(`${API_BASE}/receitas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modo: 'resumo', prompt, model: selectedModel, provider: selectedProvider })
    });
    const data = await res.json();
    if (!res.ok || data.error || !data.texto) throw new Error(data.error || 'sem texto');
    return { texto: data.texto.trim().replace(/^["']|["']$/g, ''), viaIA: true };
  } catch (err) {
    console.error('[instagram] falha ao gerar legenda IA, a usar fallback:', err);
    return { texto: igCaptionFallback(ifVal), viaIA: false };
  }
}

function igZonesSvg(w, style) {
  const zonas = Array.isArray(w.icu_zone_times) ? w.icu_zone_times : null;
  if (!zonas || !zonas.length) return '';
  const total = zonas.reduce((s, v) => s + (v || 0), 0);
  if (!total) return '';
  const colors = IG_ZONE_COLORS[style] || IG_ZONE_COLORS.e;
  const width  = 940;
  let x = 0;
  const rects = zonas.map((v, i) => {
    const w_ = Math.max((v / total) * width, 0);
    const rect = `<rect x="${x.toFixed(1)}" y="0" width="${w_.toFixed(1)}" height="34" fill="${colors[i] || colors[colors.length-1]}" />`;
    x += w_;
    return rect;
  }).join('');
  return `<div class="story-zones-title">Zonas de Potência</div>
    <svg width="${width}" height="34" viewBox="0 0 ${width} 34" style="border-radius:6px;overflow:hidden;display:block">${rects}</svg>`;
}

// ── Repositório de fotos de fundo (story-bg/) ──────────────────────────────
// Convenção: story-bg/story-bg-1.jpg, story-bg-2.jpg, ... até IG_BG_MAX.
// Sem custos, sem IA — só escolhe ao acaso uma foto que exista.
const IG_BG_MAX = 30;

function igShuffledIndexes(n) {
  const arr = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function igTentarCarregarImagem(url) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload  = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

async function igEscolherFotoAleatoria() {
  const ordem = igShuffledIndexes(IG_BG_MAX);
  for (const n of ordem) {
    const url = `/story-bg/story-bg-${n}.jpg`;
    if (await igTentarCarregarImagem(url)) return url;
  }
  return null;
}

async function criarStoryInstagram(idx) {
  const w = igListaCache[idx];
  if (!w) return;

  const modal      = document.getElementById('modal-story');
  const body        = document.getElementById('modal-story-body');
  const btns        = document.getElementById('modal-story-btns');
  const statusEl    = document.getElementById('story-loading-status');
  modal.style.display = 'flex';
  btns.style.display  = 'none';
  body.innerHTML = `<div class="story-loading"><div class="spinner"></div><div class="loading-label">A gerar story...</div><div class="loading-sub" id="story-loading-status">A escolher fundo...</div></div>`;

  try {
    const corr   = (appState.hrCorrections || {})[w.id] || {};
    const watts  = (w.icu_weighted_avg_watts && w.icu_weighted_avg_watts > 0) ? Math.round(w.icu_weighted_avg_watts) : '—';
    const hr     = corr.avgHr ?? w.average_heartrate;
    const hrDisp = hr ? Math.round(hr) : '—';
    const tss    = (w.icu_training_load && w.icu_training_load > 0) ? Math.round(w.icu_training_load) : '—';
    const ifDisp = w.icu_intensity ? w.icu_intensity.toFixed(2) : '—';
    const duracao = (w.moving_time || w.elapsed_time) ? formatDuration(w.moving_time || w.elapsed_time) : '—';
    const metrics = { watts, hr: hrDisp, tss, ifDisp, duracao };

    const canvas = document.getElementById('story-canvas');
    let legenda, viaIA, avisoFundo = false, erroFundo = '';

    const fotoUrl = await igEscolherFotoAleatoria();
    let style;
    if (fotoUrl) {
      style = 'photo';
      canvas.className = 'story-canvas story-style-photo';
      canvas.style.backgroundImage = `url(${fotoUrl})`;
    } else {
      avisoFundo = true;
      erroFundo = 'sem fotos em story-bg/ — adiciona story-bg-1.jpg, story-bg-2.jpg, etc.';
      style = IG_STYLES[Math.floor(Math.random() * IG_STYLES.length)];
      canvas.className = 'story-canvas story-style-' + style;
      canvas.style.backgroundImage = '';
    }
    if (statusEl) statusEl.textContent = 'A escrever legenda...';
    const r = await gerarLegendaStoryIA(w, metrics); legenda = r.texto; viaIA = r.viaIA;

    if (avisoFundo) showAlert(`⚠️ Fundo: ${erroFundo}`);
    if (!viaIA) showAlert('⚠️ Não foi possível gerar a legenda via IA — foi usada uma frase de recurso.');

    document.getElementById('story-date').textContent    = formatDate(w.start_date_local);
    document.getElementById('story-title').textContent   = w.name || w.type || 'Treino';
    document.getElementById('story-caption').textContent = legenda;

    document.getElementById('story-metrics').innerHTML = `
      <div class="story-metric"><div class="story-metric-value">${watts}${watts !== '—' ? 'W' : ''}</div><div class="story-metric-label">Potência</div></div>
      <div class="story-metric"><div class="story-metric-value">${duracao}</div><div class="story-metric-label">Duração</div></div>
      <div class="story-metric"><div class="story-metric-value">${hrDisp}${hrDisp !== '—' ? '' : ''}</div><div class="story-metric-label">FC Média</div></div>
      <div class="story-metric"><div class="story-metric-value">${tss}</div><div class="story-metric-label">TSS</div></div>
      <div class="story-metric"><div class="story-metric-value">${ifDisp}</div><div class="story-metric-label">IF</div></div>
    `;
    document.getElementById('story-zones').innerHTML = style === 'photo' ? '' : igZonesSvg(w, style);

    if (statusEl) statusEl.textContent = 'A desenhar a imagem...';
    await new Promise(r => requestAnimationFrame(r));

    const shot = await html2canvas(canvas, { width: 1080, height: 1920, scale: 1, useCORS: true, backgroundColor: null });
    shot.toBlob(blob => {
      if (!blob) {
        body.innerHTML = '<div class="story-loading"><p>Erro ao gerar a imagem.</p></div>';
        return;
      }
      if (igStoryObjUrl) URL.revokeObjectURL(igStoryObjUrl);
      igStoryBlob   = blob;
      igStoryObjUrl = URL.createObjectURL(blob);
      const avisos = [];
      if (avisoFundo) avisos.push(`⚠️ Fundo: ${erroFundo}`);
      if (!viaIA) avisos.push('⚠️ Legenda não gerada por IA — foi usada uma frase de recurso.');
      const avisoHtml = avisos.length
        ? `<div style="font-size:12px;color:var(--red);background:var(--red-dim);border:0.5px solid rgba(192,57,43,0.25);border-radius:8px;padding:8px 10px;margin-bottom:12px">${avisos.join('<br>')}</div>`
        : '';
      body.innerHTML = `${avisoHtml}<img src="${igStoryObjUrl}" class="story-preview-img" alt="Story gerada">`;

      const shareBtn = document.getElementById('story-btn-share');
      const podePartilhar = !!(navigator.canShare && navigator.canShare({ files: [new File([blob], 'story.png', { type: 'image/png' })] }));
      shareBtn.textContent = podePartilhar ? 'Partilhar' : 'Descarregar';
      btns.style.display = 'flex';
    }, 'image/png');

  } catch (err) {
    console.error('[instagram] erro ao gerar story:', err);
    body.innerHTML = `<div class="story-loading"><p>Erro ao gerar story: ${err.message}</p></div>`;
    btns.style.display = 'flex';
    document.getElementById('story-btn-share').style.display = 'none';
  }
}

async function partilharStory() {
  if (!igStoryBlob) return;
  const file = new File([igStoryBlob], `story_${todayPrefix()}.png`, { type: 'image/png' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Treino App', text: 'A minha story de treino' });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('[instagram] partilha falhou, a descarregar em alternativa:', err);
    }
  }
  const a = document.createElement('a');
  a.href = igStoryObjUrl;
  a.download = `story_${todayPrefix()}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function closeStoryModal() {
  document.getElementById('modal-story').style.display = 'none';
  document.getElementById('story-btn-share').style.display = '';
}

// ═══════════════════════════════════════════════════════════════════════════

// Pré-preencher o campo de data de prova a partir do que ficou guardado
document.addEventListener('DOMContentLoaded', () => {
  const raceInput = document.getElementById('race-date');
  const saved = localStorage.getItem('raceDate');
  if (raceInput && saved) raceInput.value = saved;
});

// ═══════════════════════════════════════════════════════════════════════════
// "PERCURSOS IGUAIS" / "VOLTAS" / "POTÊNCIA & PRs" — usam os modos
// 'find-similar-routes', 'detect-laps' e 'power-curve' de /api/intervals-data
// (sem consumir função serverless nova). Ícones na tabela "Últimos Treinos".
// ═══════════════════════════════════════════════════════════════════════════

function isOutdoorRideOuRun(w) {
  const t = (w.type || '').toLowerCase();
  return (t.includes('ride') || t.includes('run')) && !t.includes('virtual');
}


async function verVoltasLinha(activityId, btn) {
  const container = document.getElementById('rota-result-container');
  const originalTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳';
  container.innerHTML = `<div class="empty-state"><div class="empty-icon">🏁</div><p>A detectar voltas...</p></div>`;

  try {
    const res = await fetch(`${API_BASE}/intervals-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId, action: 'detect-laps', activityId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao detectar voltas');

    if (data.totalVoltas <= 1) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">🏁</div><p>Não detectei voltas repetidas nesta saída (parece ser 1 percurso único, sem regressar ao ponto de partida a meio).</p></div>`;
    } else {
      const velocidades = data.voltas.map(v => v.velocidadeKmh).filter(Number.isFinite);
      const maxVel = Math.max(...velocidades, 0.01);
      container.innerHTML = `
        <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${data.totalVoltas} voltas detectadas:</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${data.voltas.map(v => `
            <div style="background:var(--paper2);border:1px solid var(--border2);border-radius:10px;padding:8px 14px;display:flex;align-items:center;gap:12px">
              <div style="font-weight:700;font-size:13px;min-width:28px">#${v.numero}</div>
              <div style="flex:1;font-size:12px;color:var(--muted)">
                ${v.distanciaM ? (v.distanciaM/1000).toFixed(1) + 'km' : '—'} ·
                ${v.duracaoS ? Math.round(v.duracaoS/60) + 'min' : '—'} ·
                ${Number.isFinite(v.velocidadeKmh) ? v.velocidadeKmh + 'km/h' : '—'}
              </div>
              ${Number.isFinite(v.velocidadeKmh) ? `<div style="width:80px;height:6px;background:var(--border2);border-radius:3px;overflow:hidden"><div style="width:${Math.round(v.velocidadeKmh/maxVel*100)}%;height:100%;background:var(--orange)"></div></div>` : ''}
            </div>
          `).join('')}
        </div>`;
    }
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>${err.message}</p></div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = originalTxt;
  }
}

async function verPotenciaLinha(activityId, btn) {
  const container = document.getElementById('rota-result-container');
  const originalTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳';
  container.innerHTML = `<div class="empty-state"><div class="empty-icon">⚡</div><p>A calcular curva de potência...</p></div>`;

  try {
    const res = await fetch(`${API_BASE}/intervals-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId, action: 'power-curve', activityId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao calcular curva de potência');

    if (!data.linhas.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">⚡</div><p>Sem dados de potência suficientes nesta saída.</p></div>`;
    } else {
      container.innerHTML = `
        <div style="font-size:13px;color:var(--muted);margin-bottom:10px">Indicadores de Potência${data.temRecorde ? '' : ' <span style="color:var(--text-3)">(sem comparação de recorde disponível)</span>'}:</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px">
          ${data.linhas.map(l => `
            <div style="background:var(--paper2);border:1px solid ${l.isPR ? '#f59e0b' : 'var(--border2)'};border-radius:10px;padding:8px 10px;text-align:center">
              ${l.isPR ? '<div style="font-size:10px;color:#f59e0b;font-weight:700;letter-spacing:0.5px">🏅 PR</div>' : ''}
              <div style="font-size:11px;color:var(--muted)">${l.label}</div>
              <div style="font-size:16px;font-weight:700;font-family:'JetBrains Mono',monospace">${l.watts}W</div>
            </div>
          `).join('')}
        </div>`;
    }
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>${err.message}</p></div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = originalTxt;
  }
}

async function verificarPercursoIgualLinha(activityId, btn) {
  const container = document.getElementById('rota-result-container');
  const originalTxt = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳';
  container.innerHTML = `<div class="empty-state"><div class="empty-icon">🔁</div><p>A comparar com o histórico do último ano...</p></div>`;

  try {
    const res = await fetch(`${API_BASE}/intervals-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId, action: 'find-similar-routes', activityId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao verificar percurso');

    if (!data.encontrados.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-icon">🔁</div><p>Não encontrei este percurso repetido no último ano (${data.candidatosAnalisados} saídas parecidas em distância/desnível foram comparadas por GPS).</p></div>`;
    } else {
      container.innerHTML = `
        <div style="font-size:13px;color:var(--muted);margin-bottom:10px">Encontrado ${data.encontrados.length}x (de ${data.candidatosAnalisados} candidatas comparadas por GPS):</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${data.encontrados.map(e => `
            <div style="background:var(--paper2);border:1px solid var(--border2);border-radius:10px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
              <div>
                <div style="font-weight:600;font-size:13px">${new Date(e.data).toLocaleDateString('pt-PT')} — ${e.nome || ''}</div>
                <div style="font-size:12px;color:var(--muted)">${(e.distancia/1000).toFixed(1)}km · ${Math.round(e.duracao/60)}min · ${Math.round(e.desnivel)}m D+</div>
              </div>
              <div style="font-size:11px;color:var(--muted);font-family:'JetBrains Mono',monospace">±${e.distanciaMediaM}m</div>
            </div>
          `).join('')}
        </div>`;
    }
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>${err.message}</p></div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = originalTxt;
  }
}

// ═══════════════════════════════════════════════════════════
// ── REGIBOX — funções de apoio (usadas no quadro de horas) ──
// ═══════════════════════════════════════════════════════════
function cfEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

function cfTodayLisbon() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function cfCall(payload) {
  const res  = await fetch(`${API_BASE}/regibox`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: CONFIG.uploadSecret, ...payload })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

// ═══════════════════════════════════════════════════════════
// ── HORAS DE TREINO por semana / mês ────────────────────────
// Ciclismo + Corrida: atividades do Intervals.icu (appState.workouts, tempo em movimento).
// Outros tipos (caminhada, musculação, etc.) não contam.
// CrossFit: aulas MARCADAS da Regibox (calendário), 1h cada, até hoje inclusive;
// atualiza sozinho ao abrir a tab Features se os dados tiverem mais de 6h.
// Semanas de domingo a sábado (como a tabela de Volume Semanal).
// ═══════════════════════════════════════════════════════════
const HORAS_SEMANAS = 26;
const HORAS_MESES   = 6;
const HORAS_CF_SEG  = 3600; // cada aula de CrossFit = 1h

function horasEhCiclismo(tipo) {
  return /ride|bike|cycl/i.test(tipo || '');
}

function horasEhCorrida(tipo) {
  return /^(virtual|trail)?run$/i.test(tipo || '');
}

function horasYmd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function horasDeYmd(ymd) { // 'AAAA-MM-DD' → Date local (meio-dia, sem problemas de fuso)
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

function horasInicioSemana(ymd) { // domingo da semana desse dia
  const d = horasDeYmd(ymd);
  d.setDate(d.getDate() - d.getDay());
  return horasYmd(d);
}

function horasFmt(seg) {
  if (!seg) return '—';
  const min = Math.round(seg / 60);
  const h = Math.floor(min / 60), m = min % 60;
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}min`;
}

// Devolve { periodos: [{chave, rotulo, bike, cf, outros}], totais }
function horasCalcular(workouts, crossfitDatas, modo, hojeYmd) {
  const periodos = [];
  const hoje = horasDeYmd(hojeYmd);
  if (modo === 'mes') {
    for (let i = 0; i < HORAS_MESES; i++) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1, 12);
      periodos.push({ chave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        rotulo: d.toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }), bike: 0, cf: 0, corrida: 0 });
    }
  } else {
    const dom = horasDeYmd(horasInicioSemana(hojeYmd));
    for (let i = 0; i < HORAS_SEMANAS; i++) {
      const ini = new Date(dom); ini.setDate(ini.getDate() - 7 * i);
      const fim = new Date(ini); fim.setDate(fim.getDate() + 6);
      const f = (x) => x.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
      periodos.push({ chave: horasYmd(ini), rotulo: `${f(ini)} – ${f(fim)}`, bike: 0, cf: 0, corrida: 0 });
    }
  }
  const idx = new Map(periodos.map(p => [p.chave, p]));
  const chaveDe = (ymd) => modo === 'mes' ? ymd.slice(0, 7) : horasInicioSemana(ymd);

  (workouts || []).forEach(w => {
    const ymd = (w.start_date_local || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd > hojeYmd) return;
    const p = idx.get(chaveDe(ymd));
    if (!p) return;
    const seg = w.moving_time || w.elapsed_time || 0;
    if (horasEhCiclismo(w.type)) p.bike += seg;
    else if (horasEhCorrida(w.type)) p.corrida += seg;   // outros tipos são ignorados
  });

  [...new Set(crossfitDatas || [])].forEach(ymd => {
    if (ymd > hojeYmd) return; // aulas futuras ainda não contam
    const p = idx.get(chaveDe(ymd));
    if (p) p.cf += HORAS_CF_SEG;
  });

  const totais = { bike: 0, cf: 0, corrida: 0 };
  periodos.forEach(p => { totais.bike += p.bike; totais.cf += p.cf; totais.corrida += p.corrida; });
  return { periodos, totais };
}

// Devolve os 7 dias (domingo a sábado) de uma semana, cada um com o total de
// segundos de Ciclismo + Corrida + CrossFit nesse dia específico.
function horasDetalheSemana(workouts, crossfitDatas, chaveSemana, hojeYmd) {
  const dias = [];
  const ini = horasDeYmd(chaveSemana);
  for (let i = 0; i < 7; i++) {
    const d = new Date(ini); d.setDate(d.getDate() + i);
    const ymd = horasYmd(d);
    dias.push({
      ymd,
      nome: d.toLocaleDateString('pt-PT', { weekday: 'long' }),
      rotulo: d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }),
      seg: 0,
    });
  }
  const idx = new Map(dias.map(d => [d.ymd, d]));

  (workouts || []).forEach(w => {
    const ymd = (w.start_date_local || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd > hojeYmd) return;
    const d = idx.get(ymd);
    if (!d) return;
    const seg = w.moving_time || w.elapsed_time || 0;
    if (horasEhCiclismo(w.type) || horasEhCorrida(w.type)) d.seg += seg;
  });

  [...new Set(crossfitDatas || [])].forEach(ymd => {
    if (ymd > hojeYmd) return;
    const d = idx.get(ymd);
    if (d) d.seg += HORAS_CF_SEG;
  });

  return dias;
}

// Abre/fecha o detalhe dia-a-dia de uma semana (só usado em modo "semana").
function horasToggleDetalhe(chave) {
  const row = document.querySelector(`tr[data-chave="${CSS.escape(chave)}"]`);
  if (!row) return;

  const next = row.nextElementSibling;
  if (next && next.classList.contains('horas-detalhe-row')) {
    next.remove();
    const btn = row.querySelector('.horas-btn-detalhe');
    if (btn) btn.textContent = '▸ Ver';
    return;
  }

  // Fechar qualquer outro detalhe aberto antes de abrir este.
  document.querySelectorAll('.horas-detalhe-row').forEach(r => r.remove());
  document.querySelectorAll('.horas-btn-detalhe').forEach(b => b.textContent = '▸ Ver');

  const dias = horasDetalheSemana(appState.workouts, appState.crossfitDatas, chave, cfTodayLisbon());
  const linhasDias = dias.map(d => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border)">
      <span style="text-transform:capitalize">${cfEsc(d.nome)} ${cfEsc(d.rotulo)}</span>
      <span style="font-weight:600;color:var(--ink)">${horasFmt(d.seg)}</span>
    </div>`).join('');

  const tr = document.createElement('tr');
  tr.className = 'horas-detalhe-row';
  tr.innerHTML = `<td colspan="6" style="background:var(--orange-dim);padding:10px 14px">${linhasDias}</td>`;
  row.after(tr);

  const btn = row.querySelector('.horas-btn-detalhe');
  if (btn) btn.textContent = '▾ Fechar';
}

function renderHorasTreino() {
  const tbody = document.getElementById('horas-tbody');
  const sel   = document.getElementById('horas-modo');
  if (!tbody || !sel) return;
  const modo = sel.value === 'mes' ? 'mes' : 'semana';
  const th = document.getElementById('horas-th-periodo');
  if (th) th.textContent = modo === 'mes' ? 'Mês' : 'Semana';
  const thDetalhes = document.getElementById('horas-th-detalhes');
  if (thDetalhes) thDetalhes.textContent = modo === 'semana' ? 'Detalhes' : '';

  const { periodos, totais } = horasCalcular(appState.workouts, appState.crossfitDatas, modo, cfTodayLisbon());
  const tot = (p) => p.bike + p.cf + p.corrida;
  const linhas = periodos.map(p => `<tr data-chave="${cfEsc(p.chave)}">
      <td style="white-space:nowrap">${cfEsc(p.rotulo)}</td>
      <td style="text-align:right">${horasFmt(p.bike)}</td>
      <td style="text-align:right">${horasFmt(p.cf)}</td>
      <td style="text-align:right">${horasFmt(p.corrida)}</td>
      <td style="text-align:right;font-weight:600;color:var(--ink)">${horasFmt(tot(p))}</td>
      <td style="text-align:right">${modo === 'semana' ? `<button class="btn-refresh horas-btn-detalhe" onclick="horasToggleDetalhe('${cfEsc(p.chave)}')">▸ Ver</button>` : ''}</td>
    </tr>`).join('');
  const totTodos = totais.bike + totais.cf + totais.corrida;
  tbody.innerHTML = linhas + `<tr style="font-weight:600">
      <td>Total (${modo === 'mes' ? HORAS_MESES + ' meses' : HORAS_SEMANAS + ' semanas'})</td>
      <td style="text-align:right">${horasFmt(totais.bike)}</td>
      <td style="text-align:right">${horasFmt(totais.cf)}</td>
      <td style="text-align:right">${horasFmt(totais.corrida)}</td>
      <td style="text-align:right;color:var(--ink)">${horasFmt(totTodos)}</td>
      <td></td>
    </tr>`;

  const nota = document.getElementById('horas-nota');
  if (nota) {
    const datas = appState.crossfitDatas;
    const regra = ' Só contam Ciclismo, CrossFit e Corrida; outras atividades não entram.';
    if (!datas) {
      nota.textContent = 'CrossFit ainda não carregado: clica em "Atualizar CrossFit" para somar as aulas da Regibox (1h cada).' + regra;
    } else {
      const desde = appState.crossfitInicio ? horasDeYmd(appState.crossfitInicio).toLocaleDateString('pt-PT') : '—';
      const quando = appState.crossfitAtualizadoEm ? new Date(appState.crossfitAtualizadoEm).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      nota.textContent = `CrossFit: aulas marcadas na Regibox desde ${desde} (1h cada)${quando ? ' · atualizado ' + quando : ''}. Antes dessa data não há registo.` + regra;
    }
  }
}

// ── CALENDÁRIO — atividades por dia (CrossFit / Corrida / BTT), 2 meses lado a lado ──
// IDs prefixados com "calmes-" propositadamente, para nunca colidir com o
// id="cal-grid" / id="cal-title" já usados pela secção "Semana de Treino" (calNav/renderCalendar).
let calMesAno = null, calMesMes = null; // mês base (coluna da esquerda); inicializado no 1º render

function calMesMudar(delta) {
  if (calMesAno === null) return;
  calMesMes += delta;
  if (calMesMes < 0) { calMesMes = 11; calMesAno--; }
  else if (calMesMes > 11) { calMesMes = 0; calMesAno++; }
  renderCalendarioMes();
}

function calMesRenderUm(ano, mes, idxGrid) {
  const grid  = document.getElementById(`calmes-grid-${idxGrid}`);
  const label = document.getElementById(`calmes-label-${idxGrid}`);
  if (!grid || !label) return;

  const hojeYmd = cfTodayLisbon();
  const primeiroDia = new Date(ano, mes, 1, 12);
  const diasNoMes    = new Date(ano, mes + 1, 0).getDate();
  const offset       = primeiroDia.getDay(); // 0 = domingo

  label.textContent = primeiroDia.toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' })
    .replace(/^\p{L}/u, c => c.toUpperCase());

  // Mapear que tipos de atividade existem em cada dia deste mês.
  const porDia = new Map();
  (appState.workouts || []).forEach(w => {
    const ymd = (w.start_date_local || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd > hojeYmd) return;
    const d = horasDeYmd(ymd);
    if (d.getFullYear() !== ano || d.getMonth() !== mes) return;
    const dia = d.getDate();
    const set = porDia.get(dia) || new Set();
    if (horasEhCiclismo(w.type)) set.add('btt');
    else if (horasEhCorrida(w.type)) set.add('corrida');
    porDia.set(dia, set);
  });
  [...new Set(appState.crossfitDatas || [])].forEach(ymd => {
    if (ymd > hojeYmd) return;
    const d = horasDeYmd(ymd);
    if (d.getFullYear() !== ano || d.getMonth() !== mes) return;
    const dia = d.getDate();
    const set = porDia.get(dia) || new Set();
    set.add('cf');
    porDia.set(dia, set);
  });

  const cores = { cf: 'var(--red)', corrida: 'var(--green)', btt: 'var(--blue)' };
  let html = '';
  for (let i = 0; i < offset; i++) {
    html += `<div style="height:30px;visibility:hidden"></div>`;
  }
  for (let dia = 1; dia <= diasNoMes; dia++) {
    const tipos = [...(porDia.get(dia) || [])];
    const dots  = tipos.map(t => `<span style="width:5px;height:5px;border-radius:50%;background:${cores[t]}"></span>`).join('');
    html += `<div style="height:30px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border-radius:5px;background:var(--paper3)">
        <span style="font-size:10px;color:var(--ink);line-height:1">${dia}</span>
        <div style="display:flex;gap:2px;height:5px">${dots}</div>
      </div>`;
  }
  grid.innerHTML = html;
}

function renderCalendarioMes() {
  if (calMesAno === null) {
    const hoje = horasDeYmd(cfTodayLisbon());
    calMesAno = hoje.getFullYear();
    calMesMes = hoje.getMonth();
  }
  // Coluna esquerda = mês base; coluna direita = mês seguinte.
  let ano2 = calMesAno, mes2 = calMesMes + 1;
  if (mes2 > 11) { mes2 = 0; ano2++; }
  calMesRenderUm(calMesAno, calMesMes, 0);
  calMesRenderUm(ano2, mes2, 1);
}

// Atualização automática do CrossFit: ao abrir a tab Features, se os dados tiverem mais de 6h.
// Depois de uma falha só volta a tentar passados 10 min (para não insistir na Regibox a cada mudança de tab).
const HORAS_CF_MAX_IDADE_MS = 6 * 60 * 60 * 1000;
const HORAS_CF_REPETIR_MS   = 10 * 60 * 1000;
let horasCfEmCurso = false;
let horasCfUltimaTentativa = 0;

function horasAutoCrossfit() {
  if (horasCfEmCurso) return;
  const quando = appState.crossfitAtualizadoEm ? new Date(appState.crossfitAtualizadoEm).getTime() : 0;
  if (quando && Date.now() - quando < HORAS_CF_MAX_IDADE_MS) return;
  if (Date.now() - horasCfUltimaTentativa < HORAS_CF_REPETIR_MS) return;
  horasCarregarCrossfit(true);
}

async function horasCarregarCrossfit(auto = false) {
  const btn = document.getElementById('btn-horas-cf');
  const nota = document.getElementById('horas-nota');
  if (!btn || horasCfEmCurso) return;
  horasCfEmCurso = true; horasCfUltimaTentativa = Date.now();
  btn.disabled = true; btn.textContent = '⏳ A carregar...';
  if (auto && nota) nota.textContent = 'A atualizar o CrossFit (Regibox)...';
  try {
    const data = await cfCall({ action: 'aulas' });
    appState.crossfitDatas = (data.aulas || []).map(a => a.data);
    appState.crossfitInicio = data.primeira || null;
    appState.crossfitAtualizadoEm = new Date().toISOString();
    saveState();
    renderHorasTreino();
  } catch (err) {
    if (nota) nota.innerHTML = `<span style="color:#fca5a5">❌ ${cfEsc(err.message)}</span>`;
  } finally {
    horasCfEmCurso = false;
    btn.disabled = false; btn.textContent = '🔄 Atualizar CrossFit';
  }
}
