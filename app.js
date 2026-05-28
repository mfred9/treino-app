const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9,
  uploadSecret: 'treino2026'  // deve coincidir com UPLOAD_SECRET no Netlify/Vercel
};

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
  manualFtp: null,        // FTP introduzido manualmente
  selectedDuration: 60    // duração selecionada
};

// ── Estado ────────────────────────────────────────────────
function loadState() {
  try {
    const saved = localStorage.getItem('treinoAppState');
    if (saved) appState = { ...appState, ...JSON.parse(saved) };
  } catch(e) { console.log('Estado inválido, a reiniciar'); }
}

function saveState() {
  localStorage.setItem('treinoAppState', JSON.stringify(appState));
}

// ── UI helpers ────────────────────────────────────────────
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
  a.className = 'alert' + (type === 'success' ? ' success' : '');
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
  const date = d.toLocaleDateString('pt-PT');
  const time = d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time}`;
}

// ── FTP: lógica manual vs Intervals ──────────────────────
function getActiveFtp() {
  // Manual tem prioridade
  const inputVal = parseInt(document.getElementById('ftp-input').value);
  if (inputVal >= 100 && inputVal <= 500) return inputVal;
  // Fallback: FTP do Intervals.icu
  return appState.athleteData?.ftp || null;
}

function syncFtpToInput() {
  const input = document.getElementById('ftp-input');
  const status = document.getElementById('ftp-status');

  if (appState.manualFtp) {
    input.value = appState.manualFtp;
    status.textContent = '✏️ introduzido manualmente';
    status.className = 'ftp-status manual';
  } else if (appState.athleteData?.ftp) {
    input.value = appState.athleteData.ftp;
    status.textContent = '✅ sincronizado do Intervals.icu';
    status.className = 'ftp-status synced';
  } else {
    input.value = '';
    status.textContent = 'não encontrado';
    status.className = 'ftp-status';
  }

  // Atualizar card de estatísticas
  const ftp = getActiveFtp();
  document.getElementById('stat-ftp').textContent = ftp ? `${ftp}W` : '---W';
}

// ── Buscar Intervals.icu ──────────────────────────────────
async function fetchIntervalsData() {
  try {
    showLoading('A buscar dados do Intervals.icu...');

    const res = await fetch(`${API_BASE}/intervals-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro Intervals.icu');

    appState.athleteData = data.athlete;
    appState.workouts = (data.workouts || []).map(w => ({
      ...w,
      perceived_exertion: w.perceived_exertion || null,
      average_heartrate: w.average_heartrate || null,
      max_heartrate: w.max_heartrate || null,
      icu_zone_times: w.icu_zone_times || null
    }));

    // Só atualiza FTP do Intervals se não houver FTP manual
    if (!appState.manualFtp) {
      syncFtpToInput();
    }

    saveState();
    updateStatsUI();
    updateHistoryUI();
    return data;
  } catch (err) {
    console.error('fetchIntervalsData:', err);
    showAlert('Aviso: não foi possível sincronizar com o Intervals.icu. ' + err.message);
  } finally {
    hideLoading();
  }
}

// ── Estatísticas ──────────────────────────────────────────
function updateStatsUI() {
  const a = appState.athleteData;
  if (!a) return;

  const ftp = getActiveFtp();
  document.getElementById('stat-ftp').textContent = ftp ? `${ftp}W` : '---W';
  document.getElementById('stat-ctl').textContent = a.ctl ? Math.round(a.ctl) : '0';
  document.getElementById('stat-atl').textContent = a.atl ? Math.round(a.atl) : '0';

  const tsb = Math.round((a.ctl || 0) - (a.atl || 0));
  document.getElementById('stat-tsb').textContent = tsb > 0 ? `+${tsb}` : `${tsb}`;

  let form = 'Normal';
  if (tsb > 15) form = 'Ótima';
  else if (tsb > 5) form = 'Boa';
  else if (tsb < -20) form = 'Alta fadiga';
  else if (tsb < -10) form = 'Fadiga';
  document.getElementById('stat-tsb-sub').textContent = form;

  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const ww = (appState.workouts || []).filter(w => new Date(w.start_date_local) >= weekAgo);
  const wTSS = ww.reduce((s, w) => s + (w.icu_training_load || 0), 0);
  document.getElementById('stat-workouts').textContent = ww.length;
  document.getElementById('stat-tss').textContent = `TSS: ${Math.round(wTSS)}`;

  // Novos campos
  const eftp     = a.eftp     ? `${a.eftp}W`                              : '---';
  const rampRate = a.rampRate != null ? `${a.rampRate.toFixed(1)}/sem`    : '---';
  const rampWarn = a.rampRate > 5 ? ' ⚠️' : a.rampRate > 3 ? ' 📈' : '';

  // RPE médio dos últimos 5 treinos com dados
  const rpeList = (appState.workouts || []).filter(w => w.perceived_exertion).slice(0,5);
  const rpeAvg  = rpeList.length ? (rpeList.reduce((s,w) => s + w.perceived_exertion, 0) / rpeList.length).toFixed(1) : '---';

  const eEl = document.getElementById('stat-eftp');
  const rEl = document.getElementById('stat-ramprate');
  const pEl = document.getElementById('stat-rpe');
  if (eEl) eEl.textContent = eftp;
  if (rEl) { rEl.textContent = rampRate + rampWarn; }
  if (pEl) pEl.textContent = rpeAvg !== '---' ? `${rpeAvg}/10` : '---';
}

// ── Histórico ─────────────────────────────────────────────
function updateHistoryUI() {
  const tbody = document.getElementById('history-tbody');
  const list = appState.workouts || [];

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:2rem;color:#64748b;">Sem treinos recentes</td></tr>';
    return;
  }

  tbody.innerHTML = list.slice(0, 10).map(w => `
    <tr>
      <td>${formatDate(w.start_date_local)}</td>
      <td>${w.name || 'Treino'}</td>
      <td>${formatDuration(w.moving_time || 0)}</td>
      <td>${Math.round(w.icu_weighted_avg_watts || 0)}W</td>
      <td>${Math.round(w.icu_training_load || 0)}</td>
      <td><span class="badge">Completo</span></td>
    </tr>
  `).join('');
}

// ── Análise + Recomendações ───────────────────────────────
async function analyzeAndRecommend() {
  const btn = document.getElementById('btn-analyze');

  // Validar FTP
  const ftp = getActiveFtp();
  if (!ftp) {
    showAlert('⚠️ Introduz o teu FTP no campo acima antes de analisar.');
    document.getElementById('ftp-input').focus();
    return;
  }

  const duration = parseInt(document.getElementById('duration-select').value);
  btn.disabled = true;

  try {
    // 1. Atualizar dados
    showLoading('A buscar dados do Intervals.icu...');
    await fetchIntervalsData();

    // 2. Chamar IA
    showLoading(`🤖 A gerar 9 treinos de ${duration}min com IA...`);

    const athleteDataToSend = {
      ...(appState.athleteData || {}),
      ftp: ftp  // sempre usa o FTP ativo (manual ou Intervals)
    };

    const res = await fetch(`${API_BASE}/generate-recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        athleteData: athleteDataToSend,
        recentWorkouts: (appState.workouts || []).slice(0, 14),
        duration: duration
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao gerar recomendações');
    if (!data.recommendations?.length) throw new Error('Nenhuma recomendação recebida');

    appState.recommendations = data.recommendations;
    appState.analise = data.analise || null;
    appState.lastAnalysis = new Date().toISOString();

    saveState();
    updateAnaliseUI();
    updateRecommendationsUI();
    updateLastSyncUI();

    if (data.debug?.fallback) {
      showAlert('⚠️ IA indisponível — treinos gerados com valores padrão.', 'error');
    } else {
      showAlert(`✅ ${data.recommendations.length} treinos gerados com sucesso!`, 'success');
    }

  } catch (err) {
    console.error('analyzeAndRecommend:', err);
    showAlert('Erro: ' + err.message);
  } finally {
    hideLoading();
    btn.disabled = false;
  }
}


// ── UI Análise ───────────────────────────────────────────────────────────────
function updateAnaliseUI() {
  const analise = appState.analise;
  const box = document.getElementById('analise-box');
  if (!analise || !box) { if(box) box.style.display = 'none'; return; }

  box.style.display = 'flex';

  const geral = document.getElementById('analise-geral');
  const rec   = document.getElementById('analise-recomendacao');

  if (geral) geral.textContent = analise.analise_geral || '';
  if (rec)   rec.innerHTML =
    `<strong>💡 Treino recomendado para hoje: ${analise.recomendado || '—'}</strong><br><br>${analise.justificacao_detalhada || ''}`;
}

// ── UI Recomendações ──────────────────────────────────────
function updateRecommendationsUI() {
  const grid = document.getElementById('recommendations-grid');
  const recs = appState.recommendations || [];

  if (!recs.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:3rem;color:#64748b;">
        <p style="font-size:42px;margin-bottom:1rem;">🤖</p>
        <p>Escolhe a duração e clica em "Analisar e Sugerir Treinos"</p>
      </div>`;
    return;
  }

  const icons = {
    recovery: '🔄', endurance: '📊', tempo: '🎵',
    sweetspot: '🎯', threshold: '💪', overunder: '🔀',
    vo2max: '⚡', anaerobic: '🚀', sprint: '💥'
  };

  grid.innerHTML = recs.map(rec => `
    <div class="card${rec.isRecomendado ? ' recomendado' : ''}">
      <div class="card-title">${icons[rec.type] || '🚴'} ${rec.title}${rec.isFallback ? ' <span class="fallback-badge">⚠️ fallback</span>' : ''}</div>
      <div class="card-description">${rec.description}</div>
      ${rec.justificacao ? `<div class="card-justificacao">${rec.justificacao}</div>` : ''}
      <div class="card-meta">
        <div class="meta-item">
          <span class="meta-label">Duração</span>
          <span class="meta-value">${rec.duration}min</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Potência</span>
          <span class="meta-value">${rec.power}W</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">TSS</span>
          <span class="meta-value">~${rec.tss}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Intensidade</span>
          <span class="meta-value">${rec.intensity}%</span>
        </div>
      </div>
      <button class="btn-accept" onclick="downloadZWO(${rec.id})">
        📥 Exportar para MyWhoosh (.zwo)
      </button>
      <button class="btn-mywhoosh" id="btn-upload-${rec.id}" onclick="uploadToMyWhoosh(${rec.id})">
        📤 Enviar directo para MyWhoosh
      </button>
      <div class="upload-status" id="upload-status-${rec.id}"></div>
    </div>
  `).join('');
}

// ── Download ZWO ──────────────────────────────────────────

// ── Upload directo para MyWhoosh ──────────────────────────────────────────────
async function uploadToMyWhoosh(workoutId) {
  const workout = (appState.recommendations || []).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino não encontrado'); return; }

  const btn    = document.getElementById('btn-upload-' + workoutId);
  const status = document.getElementById('upload-status-' + workoutId);

  btn.disabled     = true;
  btn.textContent  = '⏳ A enviar...';
  status.className = 'upload-status';
  status.textContent = '';

  try {
    const res = await fetch(`${API_BASE}/mywhoosh-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: CONFIG.uploadSecret,
        workout,
        ftp: getActiveFtp() || 200
      })
    });

    const data = await res.json();

    if (!res.ok || data.error) {
      throw new Error(data.error || 'Erro desconhecido');
    }

    btn.textContent  = '✅ Enviado!';
    status.className = 'upload-status success';
    status.textContent = data.message || 'Treino enviado com sucesso!';

  } catch (err) {
    console.error('uploadToMyWhoosh:', err);
    btn.disabled     = false;
    btn.textContent  = '📤 Enviar directo para MyWhoosh';
    status.className = 'upload-status error';
    status.textContent = '❌ ' + err.message;
  }
}

async function downloadZWO(workoutId) {
  const workout = (appState.recommendations || []).find(r => r.id === workoutId);
  if (!workout) { showAlert('Treino não encontrado'); return; }

  try {
    showLoading('A gerar ficheiro .zwo...');

    const res = await fetch(`${API_BASE}/generate-zwo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workout,
        ftp: getActiveFtp() || 200
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erro ao gerar ZWO');

    const blob = new Blob([data.zwoContent], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const today = new Date();
    const dd = String(today.getDate()).padStart(2,'0');
    const mm = String(today.getMonth()+1).padStart(2,'0');
    const datePrefix = `${dd}_${mm}`;
    a.download = `${datePrefix}_${workout.title.replace(/[^a-z0-9]/gi, '_')}.zwo`;
    document.body.appendChild(a);
    a.click();
    URL.revokeObjectURL(url);
    a.remove();

    showAlert('✅ Ficheiro .zwo descarregado! Importa-o no MyWhoosh.', 'success');
  } catch (err) {
    showAlert('Erro ao gerar .zwo: ' + err.message);
  } finally {
    hideLoading();
  }
}

// ── Última análise ────────────────────────────────────────
function updateLastSyncUI() {
  document.getElementById('last-sync-time').textContent =
    formatDateTime(appState.lastAnalysis);
}

// ── Análise automática ────────────────────────────────────
function checkAutoAnalysis() {
  const now = new Date();
  if (now.getHours() < CONFIG.autoAnalyzeHour) return;
  if (appState.lastAnalysis) {
    const last = new Date(appState.lastAnalysis);
    if (last.toDateString() === now.toDateString()) return;
  }
  const ftp = getActiveFtp();
  if (ftp) {
    console.log('Análise automática diária...');
    analyzeAndRecommend();
  }
}

// ── Init ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  loadState();

  // Restaurar duração selecionada
  if (appState.selectedDuration) {
    document.getElementById('duration-select').value = appState.selectedDuration;
  }

  // Mostrar dados guardados imediatamente
  syncFtpToInput();
  if (appState.athleteData) { updateStatsUI(); updateHistoryUI(); }
  if (appState.analise) updateAnaliseUI();
  if ((appState.recommendations || []).length > 0) updateRecommendationsUI();
  updateLastSyncUI();

  // Listener: FTP manual
  document.getElementById('ftp-input').addEventListener('change', (e) => {
    const val = parseInt(e.target.value);
    if (val >= 100 && val <= 500) {
      appState.manualFtp = val;
      document.getElementById('ftp-status').textContent = '✏️ introduzido manualmente';
      document.getElementById('ftp-status').className = 'ftp-status manual';
      document.getElementById('stat-ftp').textContent = `${val}W`;
      saveState();
    } else if (!e.target.value) {
      // Campo limpo → volta ao Intervals
      appState.manualFtp = null;
      syncFtpToInput();
      saveState();
    }
  });

  // Listener: duração
  document.getElementById('duration-select').addEventListener('change', (e) => {
    appState.selectedDuration = parseInt(e.target.value);
    saveState();
  });

  // Listener: botão analisar
  document.getElementById('btn-analyze').addEventListener('click', analyzeAndRecommend);

  // Buscar dados Intervals.icu em background
  try { await fetchIntervalsData(); } catch(e) {}

  // Análise automática
  checkAutoAnalysis();
});
