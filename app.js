const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9,
  uploadSecret: 'treino2026'
};

const MODELS_INFO = {
  'gemini-2.5-flash':      { name: 'Gemini 2.5 Flash',        provider: 'google',   limit: 250  },
  'gemini-2.5-flash-lite': { name: 'Gemini 2.5 Flash-Lite',   provider: 'google',   limit: 1000 },
  'meta-llama/llama-4-scout-17b-16e-instruct': { name: 'Groq — Llama 4 Scout', provider: 'groq', limit: 1000 },
  'openai/gpt-oss-120b':   { name: 'Groq — GPT-OSS 120B',     provider: 'groq',     limit: 1000 },
  'mistral-small-latest':  { name: 'Mistral Small',           provider: 'mistral',  limit: 500  },
  'gpt-oss-120b':          { name: 'Cerebras — GPT-OSS 120B',  provider: 'cerebras', limit: 9999 }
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
    const res  = await fetch(`${API_BASE}/ai-counter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, action: 'get' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    updateApiDashboard(data.counters, data.redisAvailable);
  } catch(e) {
    console.log('Contador API indisponível:', e.message);
  }
}

async function incrementApiCounter(model) {
  try {
    await fetch(`${API_BASE}/ai-counter`, {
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

function updateApiDashboard(counters, redisAvailable) {
  if (!counters) return;

  const model    = selectedModel;
  const info     = MODELS_INFO[model];
  const count    = counters[model] || 0;
  const limit    = info?.limit || 250;
  const pct      = limit >= 9999 ? 0 : Math.min((count / limit) * 100, 100);

  const nameEl  = document.getElementById('api-counter-name');
  const barEl   = document.getElementById('api-counter-bar');
  const valEl   = document.getElementById('api-counter-val');
  const statEl  = document.getElementById('api-redis-status');

  if (nameEl) nameEl.textContent = info?.name || model;
  if (barEl) {
    barEl.style.width = pct + '%';
    barEl.className   = 'api-counter-bar' + (pct > 85 ? ' danger' : pct > 60 ? ' warn' : '');
  }
  if (valEl) valEl.textContent = limit >= 9999 ? `${count} req` : `${count} / ${limit}`;
  if (statEl) statEl.textContent = redisAvailable ? '🟢 Redis' : '🟡 local';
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
  document.getElementById('stat-ftp').innerHTML =
    ftp ? `${ftp}<span style="font-size:13px;color:var(--text-4)">W</span>` : '---';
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
  document.getElementById('stat-ftp').innerHTML =
    ftp ? `${ftp}<span style="font-size:13px;color:var(--text-4)">W</span>` : '---';

  document.getElementById('stat-ctl').textContent = a.ctl ? Math.round(a.ctl) : '---';
  document.getElementById('stat-atl').textContent = a.atl ? Math.round(a.atl) : '---';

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
  document.getElementById('stat-workouts').textContent = ww.length;
  document.getElementById('stat-tss').textContent = `TSS: ${Math.round(wTSS)}`;

  // RPE médio
  const rpeList = (appState.workouts||[]).filter(w => w.perceived_exertion).slice(0,5);
  const rpeEl   = document.getElementById('stat-rpe');
  rpeEl.textContent = rpeList.length
    ? (rpeList.reduce((s,w) => s + w.perceived_exertion, 0) / rpeList.length).toFixed(1) + '/10'
    : '---';

  // ── Cards de Wellness ────────────────────────────────────────────────────────
  const w = appState.wellnessData;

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
}

// ── History UI ────────────────────────────────────────────────────────────────
function updateHistoryUI() {
  const tbody = document.getElementById('history-tbody');
  const list  = appState.workouts || [];
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:2rem;color:var(--text-3)">Sem treinos recentes</td></tr>';
    return;
  }
  tbody.innerHTML = list.slice(0,10).map(w => `
    <tr>
      <td>${formatDate(w.start_date_local)}</td>
      <td>${w.name || 'Treino'}</td>
      <td>${(w.moving_time || w.elapsed_time) ? formatDuration(w.moving_time || w.elapsed_time) : '—'}</td>
      <td>${(w.distance && w.distance > 0) ? (w.distance/1000).toFixed(1) + 'km' : '—'}</td>
      <td>${(w.icu_weighted_avg_watts && w.icu_weighted_avg_watts > 0) ? Math.round(w.icu_weighted_avg_watts) + 'W' : '—'}</td>
      <td>${(w.icu_training_load && w.icu_training_load > 0) ? Math.round(w.icu_training_load) : '—'}</td>
      <td>${w.perceived_exertion ? w.perceived_exertion + '/10' : '—'}</td>
      <td><span class="badge">Completo</span></td>
    </tr>`).join('');
}

// ── Análise UI ────────────────────────────────────────────────────────────────
function updateAnaliseUI() {
  const analise = appState.analise;
  const box     = document.getElementById('analise-box');
  if (!analise) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  document.getElementById('analise-geral').textContent = analise.analise_geral || '';
  document.getElementById('analise-recomendacao').innerHTML =
    `<strong>💡 Recomendado: ${analise.recomendado || '—'}</strong><br><br>${analise.justificacao_detalhada || ''}`;
}

// ── Recommendations UI ────────────────────────────────────────────────────────
function updateRecommendationsUI() {
  const grid = document.getElementById('recommendations-grid');
  const dest = document.getElementById('rec-destacado');
  const recs  = appState.recommendations || [];

  if (!recs.length) {
    dest.innerHTML = '';
    grid.innerHTML = `<div class="empty-state"><div class="empty-icon">🤖</div><p>Escolhe a duração e clica em "Analisar e Sugerir Treinos"</p></div>`;
    return;
  }

  const icons = {
    recovery:'🔄', endurance:'📊', tempo:'🎵',
    sweetspot:'🎯', threshold:'💪', overunder:'🔀',
    vo2max:'⚡', anaerobic:'🚀', sprint:'💥'
  };

  // Card recomendado em destaque
  const recItem = recs.find(r => r.isRecomendado);
  if (recItem) {
    dest.innerHTML = buildRecCard(recItem, icons);
  } else {
    dest.innerHTML = '';
  }

  // Restantes cards
  const others = recs.filter(r => !r.isRecomendado);
  grid.innerHTML = others.map(rec => buildWkCard(rec, icons)).join('');
}

function buildRecCard(rec, icons) {
  const fallbackNote = rec.isFallback
    ? `<span class="fallback-badge">⚠️ fallback</span>` : '';

  return `
    <div class="rec-card">
      <div class="rec-badge">⭐ Recomendado hoje</div>
      <div class="rec-title">${icons[rec.type]||'🚴'} ${rec.title} ${fallbackNote}</div>
      <div class="rec-struct">${rec.description}</div>
      ${rec.justificacao ? `<div class="card-justificacao">${rec.justificacao}</div>` : ''}
      <div class="rec-meta">
        <div><div class="meta-lbl">Duração</div><div class="meta-val">${rec.duration}min</div></div>
        <div><div class="meta-lbl">Potência</div><div class="meta-val">${rec.power}W</div></div>
        <div><div class="meta-lbl">TSS</div><div class="meta-val">~${rec.tss}</div></div>
        <div><div class="meta-lbl">Intensidade</div><div class="meta-val">${rec.intensity}%</div></div>
      </div>
      <div class="btn-row">
        <button class="btn-amber" onclick="downloadZWO(${rec.id})">📥 Exportar .zwo</button>
        <button class="btn-ghost" id="btn-upload-${rec.id}" onclick="uploadToMyWhoosh(${rec.id})">📤 Enviar para MyWhoosh</button>
      </div>
      <div class="upload-status" id="upload-status-${rec.id}"></div>
    </div>`;
}

function buildWkCard(rec, icons) {
  const fallbackNote = rec.isFallback
    ? `<span class="fallback-badge">⚠️ fallback</span>` : '';

  return `
    <div class="wk-card">
      <div class="wk-header">
        <div class="wk-title">${icons[rec.type]||'🚴'} ${rec.title} ${fallbackNote}</div>
        <div class="wk-badge">${rec.intensity}% FTP</div>
      </div>
      <div class="wk-struct">${rec.description}</div>
      ${rec.justificacao ? `<div class="wk-desc">${rec.justificacao}</div>` : ''}
      <div class="wk-meta">
        <div class="wk-meta-item">Dur <span>${rec.duration}min</span></div>
        <div class="wk-meta-item">TSS <span>~${rec.tss}</span></div>
        <div class="wk-meta-item">Pot <span>${rec.power}W</span></div>
      </div>
      <div class="wk-btns">
        <button class="wk-btn-amber" onclick="downloadZWO(${rec.id})">📥 .zwo</button>
        <button class="wk-btn-ghost" id="btn-upload-${rec.id}" onclick="uploadToMyWhoosh(${rec.id})">📤 MyWhoosh</button>
      </div>
      <div class="upload-status" id="upload-status-${rec.id}"></div>
    </div>`;
}

// ── Análise + Recomendações ───────────────────────────────────────────────────
async function analyzeAndRecommend() {
  const ftp = getActiveFtp();
  if (!ftp) {
    showAlert('⚠️ Introduz o teu FTP antes de analisar.');
    document.getElementById('ftp-input').focus();
    return;
  }
  const btn      = document.getElementById('btn-analyze');
  const duration = parseInt(document.getElementById('duration-select').value);
  btn.disabled   = true;

  try {
    showLoading('A sincronizar com Intervals.icu...');
    await fetchIntervalsData();

    showLoading(`🤖 A gerar 9 treinos de ${duration}min com IA...`);
    const res  = await fetch(`${API_BASE}/generate-recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        athleteData:    { ...(appState.athleteData||{}), ftp },
        recentWorkouts: (appState.workouts||[]).slice(0,14),
        duration,
        model:         selectedModel,
        provider:      selectedProvider,
        wellnessData:  appState.wellnessData || null
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao gerar recomendações');
    if (!data.recommendations?.length) throw new Error('Nenhuma recomendação recebida');

    appState.recommendations = data.recommendations;
    appState.analise         = data.analise || null;
    appState.lastAnalysis    = new Date().toISOString();

    saveState();
    // Incrementar contador (4 pedidos por análise)
    await incrementApiCounter(selectedModel);
    updateAnaliseUI();
    updateRecommendationsUI();
    updateLastSyncUI();

    if (data.debug?.fallback) {
      showAlert('⚠️ Alguns treinos foram gerados pelo fallback — IA indisponível.', 'error');
    } else {
      showAlert(`✅ ${data.recommendations.length} treinos gerados com sucesso!`, 'success');
    }
  } catch(err) {
    console.error('analyzeAndRecommend:', err);
    showAlert('Erro: ' + err.message);
  } finally {
    hideLoading();
    btn.disabled = false;
  }
}

// ── Upload MyWhoosh ───────────────────────────────────────────────────────────
async function uploadToMyWhoosh(workoutId) {
  const workout = (appState.recommendations||[]).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino não encontrado'); return; }

  const btn    = document.getElementById(`btn-upload-${workoutId}`);
  const status = document.getElementById(`upload-status-${workoutId}`);
  btn.disabled = true;
  btn.textContent = '⏳ A enviar...';
  status.className = 'upload-status';

  try {
    const res  = await fetch(`${API_BASE}/mywhoosh-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret, workout, ftp: getActiveFtp()||200 })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Erro desconhecido');
    btn.textContent = '✅ Enviado!';
    status.className = 'upload-status success';
    status.textContent = data.message || 'Treino enviado!';
  } catch(err) {
    btn.disabled = false;
    btn.textContent = workout.isRecomendado ? '📤 Enviar para MyWhoosh' : '📤 MyWhoosh';
    status.className = 'upload-status error';
    status.textContent = '❌ ' + err.message;
  }
}

// ── Download ZWO ──────────────────────────────────────────────────────────────
async function downloadZWO(workoutId) {
  const workout = (appState.recommendations||[]).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino não encontrado'); return; }

  try {
    showLoading('A gerar ficheiro .zwo...');
    const res  = await fetch(`${API_BASE}/generate-zwo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workout, ftp: getActiveFtp()||200 })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao gerar ZWO');

    const blob = new Blob([data.zwoContent], { type: 'application/xml' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `${todayPrefix()}_${workout.title.replace(/[^a-z0-9]/gi,'_')}.zwo`;
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    a.remove();
    showAlert('✅ Ficheiro .zwo descarregado!', 'success');
  } catch(err) {
    showAlert('Erro ao gerar .zwo: ' + err.message);
  } finally {
    hideLoading();
  }
}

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
  if (getActiveFtp()) analyzeAndRecommend();
}

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  loadState();

  if (appState.selectedDuration)
    document.getElementById('duration-select').value = appState.selectedDuration;

  syncFtpToInput();
  if (appState.athleteData) { updateStatsUI(); updateHistoryUI(); }
  if (appState.analise)     updateAnaliseUI();
  if ((appState.recommendations||[]).length) updateRecommendationsUI();
  updateLastSyncUI();

  // FTP manual
  document.getElementById('ftp-input').addEventListener('change', e => {
    const v = parseInt(e.target.value);
    if (v >= 100 && v <= 500) {
      appState.manualFtp = v;
      document.getElementById('ftp-status').textContent = '✏️ manual';
      document.getElementById('ftp-status').className   = 'ftp-status manual';
      document.getElementById('stat-ftp').innerHTML     = `${v}<span style="font-size:13px;color:var(--text-4)">W</span>`;
      saveState();
    } else if (!e.target.value) {
      appState.manualFtp = null;
      syncFtpToInput();
      saveState();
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

  // Botão analisar
  document.getElementById('btn-analyze').addEventListener('click', analyzeAndRecommend);

  // Sincronizar dados em background
  try { await fetchIntervalsData(); } catch(e) {}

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
    const res  = await fetch(`${API_BASE}/mywhoosh-workouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: CONFIG.uploadSecret })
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
        <button class="btn-delete" onclick="confirmDelete(${idx})">🗑️ Eliminar</button>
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
    const res  = await fetch(`${API_BASE}/mywhoosh-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret:    CONFIG.uploadSecret,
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
      row.querySelector('.btn-delete').textContent = '🗑️ Eliminar';
    }
    showAlert('Erro ao eliminar: ' + err.message);
  }
}

// Fechar modal ao clicar fora
document.addEventListener('click', (e) => {
  if (e.target.id === 'modal-confirm') closeModal();
});
