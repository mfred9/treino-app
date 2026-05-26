// Configuração
const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9
};

// Estado da aplicação
let appState = {
  lastAnalysis: null,
  athleteData: null,
  workouts: [],
  recommendations: []
};

function loadState() {
  const saved = localStorage.getItem('treinoAppState');
  if (saved) {
    try {
      appState = JSON.parse(saved);
    } catch(e) {
      console.log('Estado inválido, a reiniciar...');
    }
  }
}

function saveState() {
  localStorage.setItem('treinoAppState', JSON.stringify(appState));
}

function showLoading(text = 'A carregar...') {
  document.getElementById('loading').style.display = 'flex';
  document.getElementById('loading-text').textContent = text;
}

function hideLoading() {
  document.getElementById('loading').style.display = 'none';
}

function showAlert(message, type = 'error') {
  const container = document.getElementById('alert-container');
  const alert = document.createElement('div');
  alert.className = 'alert';
  if (type === 'success') {
    alert.style.background = 'rgba(16, 185, 129, 0.1)';
    alert.style.borderColor = 'rgba(16, 185, 129, 0.3)';
    alert.style.color = '#6ee7b7';
  }
  alert.textContent = message;
  container.innerHTML = '';
  container.appendChild(alert);
  setTimeout(() => alert.remove(), 6000);
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('pt-PT');
}

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h${minutes}min`;
  return `${minutes}min`;
}

// Buscar dados do Intervals.icu
async function fetchIntervalsData() {
  try {
    showLoading('A buscar dados do Intervals.icu...');

    const response = await fetch('/.netlify/functions/intervals-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ athleteId: CONFIG.athleteId })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Erro ao buscar dados do Intervals.icu');
    }

    appState.athleteData = data.athlete;
    appState.workouts = data.workouts || [];

    saveState();
    updateStatsUI();
    updateHistoryUI();

    return data;
  } catch (error) {
    console.error('fetchIntervalsData error:', error);
    showAlert('Erro ao buscar dados do Intervals.icu: ' + error.message);
    throw error;
  } finally {
    hideLoading();
  }
}

function updateStatsUI() {
  if (!appState.athleteData) return;

  const athlete = appState.athleteData;

  document.getElementById('stat-ftp').textContent =
    athlete.ftp ? `${athlete.ftp}W` : '---W';

  document.getElementById('stat-ctl').textContent =
    athlete.ctl ? Math.round(athlete.ctl) : '0';

  document.getElementById('stat-atl').textContent =
    athlete.atl ? Math.round(athlete.atl) : '0';

  const tsb = Math.round((athlete.ctl || 0) - (athlete.atl || 0));
  document.getElementById('stat-tsb').textContent = tsb > 0 ? `+${tsb}` : `${tsb}`;

  let formText = 'Normal';
  if (tsb > 10) formText = 'Ótima';
  else if (tsb > 0) formText = 'Boa';
  else if (tsb < -10) formText = 'Fadiga';
  else if (tsb < -20) formText = 'Alta Fadiga';
  document.getElementById('stat-tsb-sub').textContent = formText;

  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const weekWorkouts = (appState.workouts || []).filter(w =>
    new Date(w.start_date_local) >= weekAgo
  );
  const weekTSS = weekWorkouts.reduce((sum, w) => sum + (w.icu_training_load || 0), 0);

  document.getElementById('stat-workouts').textContent = weekWorkouts.length;
  document.getElementById('stat-tss').textContent = `TSS: ${Math.round(weekTSS)}`;
}

function updateHistoryUI() {
  const tbody = document.getElementById('history-tbody');
  const workouts = appState.workouts || [];

  if (workouts.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:2rem;color:#64748b;">Sem treinos recentes</td></tr>';
    return;
  }

  tbody.innerHTML = workouts.slice(0, 10).map(w => `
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

// Analisar e gerar recomendações — SEMPRE executa ao carregar no botão
async function analyzeAndRecommend(forceRefresh = true) {
  const btn = document.getElementById('btn-analyze');
  btn.disabled = true;

  try {
    // 1. Atualizar dados do Intervals.icu
    showLoading('A buscar dados do Intervals.icu...');
    await fetchIntervalsData();

    // 2. Verificar se temos FTP
    const ftp = appState.athleteData?.ftp;
    if (!ftp) {
      showAlert('⚠️ FTP não encontrado no Intervals.icu. Verifica se tens FTP definido nas tuas definições.');
      // Continuar com FTP estimado a partir dos treinos
    }

    // 3. Gerar recomendações
    showLoading('🤖 A analisar com IA e gerar treinos...');

    const response = await fetch('/.netlify/functions/generate-recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        athleteData: appState.athleteData,
        recentWorkouts: (appState.workouts || []).slice(0, 14)
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Erro ao gerar recomendações');
    }

    if (!data.recommendations || data.recommendations.length === 0) {
      throw new Error('Nenhuma recomendação recebida');
    }

    appState.recommendations = data.recommendations;
    appState.lastAnalysis = new Date().toISOString();

    saveState();
    updateRecommendationsUI();
    updateLastSyncTime();

    // Mostrar info de debug se usou fallback
    if (data.debug?.fallback) {
      showAlert('⚠️ IA indisponível — treinos gerados com valores padrão.', 'error');
    } else {
      showAlert('✅ Treinos gerados com sucesso!', 'success');
    }

  } catch (error) {
    console.error('analyzeAndRecommend error:', error);
    showAlert('Erro: ' + error.message);
  } finally {
    hideLoading();
    btn.disabled = false;
  }
}

function updateRecommendationsUI() {
  const grid = document.getElementById('recommendations-grid');
  const recs = appState.recommendations || [];

  if (recs.length === 0) {
    grid.innerHTML = `
      <div style="text-align:center;padding:3rem;color:#64748b;grid-column:1/-1;">
        <p style="font-size:48px;margin-bottom:1rem;">🤖</p>
        <p>Clica em "Analisar e Sugerir Treinos" para receber recomendações personalizadas</p>
      </div>`;
    return;
  }

  const icons = {
    'recovery': '🔄',
    'endurance': '📊',
    'sweetspot': '🎯',
    'threshold': '💪',
    'vo2max': '⚡'
  };

  grid.innerHTML = recs.map(rec => `
    <div class="card">
      <div class="card-title">${icons[rec.type] || '🚴'} ${rec.title}</div>
      <div class="card-description">${rec.description}</div>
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
    </div>
  `).join('');
}

async function downloadZWO(workoutId) {
  try {
    const workout = (appState.recommendations || []).find(r => r.id === workoutId);
    if (!workout) {
      showAlert('Treino não encontrado');
      return;
    }

    showLoading('A gerar ficheiro .zwo...');

    const response = await fetch('/.netlify/functions/generate-zwo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workout,
        ftp: appState.athleteData?.ftp || 200
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Erro ao gerar ZWO');
    }

    const blob = new Blob([data.zwoContent], { type: 'application/xml' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workout.title.replace(/[^a-z0-9]/gi, '_')}.zwo`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    a.remove();

    showAlert('✅ Ficheiro .zwo descarregado! Importa-o no MyWhoosh.', 'success');

  } catch (error) {
    console.error('downloadZWO error:', error);
    showAlert('Erro ao gerar .zwo: ' + error.message);
  } finally {
    hideLoading();
  }
}

function updateLastSyncTime() {
  const elem = document.getElementById('last-sync-time');
  if (!appState.lastAnalysis) return;

  const date = new Date(appState.lastAnalysis);
  const now = new Date();
  const diffMin = Math.floor((now - date) / (1000 * 60));
  const diffHours = Math.floor(diffMin / 60);

  if (diffMin < 1) elem.textContent = 'Agora mesmo';
  else if (diffMin < 60) elem.textContent = `Há ${diffMin}min`;
  else if (diffHours < 24) elem.textContent = `Há ${diffHours}h`;
  else elem.textContent = formatDate(appState.lastAnalysis);
}

function checkAutoAnalysis() {
  const now = new Date();
  if (now.getHours() < CONFIG.autoAnalyzeHour) return;

  if (appState.lastAnalysis) {
    const lastDate = new Date(appState.lastAnalysis);
    if (lastDate.toDateString() === now.toDateString()) return; // já correu hoje
  }

  console.log('Análise automática diária...');
  analyzeAndRecommend();
}

// Inicialização
document.addEventListener('DOMContentLoaded', async () => {
  loadState();

  // Mostrar dados guardados enquanto carrega novos
  if (appState.athleteData) {
    updateStatsUI();
    updateHistoryUI();
  }
  if ((appState.recommendations || []).length > 0) {
    updateRecommendationsUI();
  }
  updateLastSyncTime();

  // Botão sempre executa análise completa
  document.getElementById('btn-analyze').addEventListener('click', () => {
    analyzeAndRecommend(true);
  });

  // Carregar dados do Intervals.icu em background
  try {
    await fetchIntervalsData();
  } catch (e) {
    // erro já mostrado na função
  }

  // Verificar análise automática
  checkAutoAnalysis();
});
