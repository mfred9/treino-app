// Configuração
const CONFIG = {
  athleteId: 'i155206',
  autoAnalyzeHour: 9 // Hora automática (9h da manhã)
};

// Estado da aplicação
let appState = {
  lastAnalysis: null,
  athleteData: null,
  workouts: [],
  recommendations: []
};

// Carregar estado do localStorage
function loadState() {
  const saved = localStorage.getItem('treinoAppState');
  if (saved) {
    appState = JSON.parse(saved);
  }
}

// Guardar estado no localStorage
function saveState() {
  localStorage.setItem('treinoAppState', JSON.stringify(appState));
}

// Mostrar/esconder loading
function showLoading(text = 'A carregar...') {
  document.getElementById('loading').style.display = 'flex';
  document.getElementById('loading-text').textContent = text;
}

function hideLoading() {
  document.getElementById('loading').style.display = 'none';
}

// Mostrar alerta
function showAlert(message, type = 'error') {
  const container = document.getElementById('alert-container');
  const alert = document.createElement('div');
  alert.className = 'alert';
  alert.textContent = message;
  container.innerHTML = '';
  container.appendChild(alert);
  
  setTimeout(() => {
    alert.remove();
  }, 5000);
}

// Formatar data
function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('pt-PT');
}

// Formatar tempo
function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  
  if (hours > 0) {
    return `${hours}h${minutes}min`;
  }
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
    
    if (!response.ok) {
      throw new Error('Erro ao buscar dados do Intervals.icu');
    }
    
    const data = await response.json();
    appState.athleteData = data.athlete;
    appState.workouts = data.workouts;
    
    saveState();
    updateStatsUI();
    updateHistoryUI();
    
    return data;
  } catch (error) {
    console.error('Erro:', error);
    showAlert('Erro ao buscar dados do Intervals.icu. Verifica a tua ligação.');
    throw error;
  } finally {
    hideLoading();
  }
}

// Atualizar estatísticas na UI
function updateStatsUI() {
  if (!appState.athleteData) return;
  
  const athlete = appState.athleteData;
  
  document.getElementById('stat-ftp').textContent = `${athlete.ftp || '---'}W`;
  document.getElementById('stat-ctl').textContent = Math.round(athlete.ctl || 0);
  document.getElementById('stat-atl').textContent = Math.round(athlete.atl || 0);
  
  const tsb = Math.round((athlete.ctl || 0) - (athlete.atl || 0));
  document.getElementById('stat-tsb').textContent = tsb > 0 ? `+${tsb}` : tsb;
  
  // Avaliar forma
  let formText = 'Normal';
  if (tsb > 10) formText = 'Ótima';
  else if (tsb < -10) formText = 'Fadiga';
  document.getElementById('stat-tsb-sub').textContent = formText;
  
  // Treinos da semana
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  
  const weekWorkouts = appState.workouts.filter(w => {
    return new Date(w.start_date_local) >= weekAgo;
  });
  
  const weekTSS = weekWorkouts.reduce((sum, w) => sum + (w.icu_training_load || 0), 0);
  
  document.getElementById('stat-workouts').textContent = weekWorkouts.length;
  document.getElementById('stat-tss').textContent = `TSS: ${Math.round(weekTSS)}`;
}

// Atualizar histórico na UI
function updateHistoryUI() {
  const tbody = document.getElementById('history-tbody');
  
  if (appState.workouts.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Sem treinos recentes</td></tr>';
    return;
  }
  
  // Mostrar últimos 10 treinos
  const recent = appState.workouts.slice(0, 10);
  
  tbody.innerHTML = recent.map(w => `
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

// Analisar e gerar recomendações
async function analyzeAndRecommend() {
  try {
    showLoading('A analisar dados e gerar recomendações...');
    
    // 1. Buscar dados atualizados
    await fetchIntervalsData();
    
    // 2. Chamar função para gerar recomendações
    const response = await fetch('/.netlify/functions/generate-recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        athleteData: appState.athleteData,
        recentWorkouts: appState.workouts.slice(0, 14) // Últimos 14 treinos
      })
    });
    
    if (!response.ok) {
      throw new Error('Erro ao gerar recomendações');
    }
    
    const data = await response.json();
    appState.recommendations = data.recommendations;
    appState.lastAnalysis = new Date().toISOString();
    
    saveState();
    updateRecommendationsUI();
    updateLastSyncTime();
    
  } catch (error) {
    console.error('Erro:', error);
    showAlert('Erro ao gerar recomendações. Tenta novamente.');
  } finally {
    hideLoading();
  }
}

// Atualizar recomendações na UI
function updateRecommendationsUI() {
  const grid = document.getElementById('recommendations-grid');
  
  if (appState.recommendations.length === 0) {
    grid.innerHTML = '<div class="empty-state"><p style="font-size: 48px; margin-bottom: 1rem;">🤖</p><p>Nenhuma recomendação disponível</p></div>';
    return;
  }
  
  const icons = {
    'recovery': '🔄',
    'endurance': '📊',
    'sweetspot': '🎯',
    'threshold': '💪',
    'vo2max': '⚡'
  };
  
  grid.innerHTML = appState.recommendations.map(rec => `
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

// Download ficheiro ZWO
async function downloadZWO(workoutId) {
  try {
    const workout = appState.recommendations.find(r => r.id === workoutId);
    if (!workout) return;
    
    showLoading('A gerar ficheiro .zwo...');
    
    const response = await fetch('/.netlify/functions/generate-zwo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        workout,
        ftp: appState.athleteData.ftp
      })
    });
    
    if (!response.ok) {
      throw new Error('Erro ao gerar ZWO');
    }
    
    const data = await response.json();
    
    // Download do ficheiro
    const blob = new Blob([data.zwoContent], { type: 'application/xml' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workout.title.replace(/[^a-z0-9]/gi, '_')}.zwo`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    a.remove();
    
    showAlert('Ficheiro .zwo descarregado com sucesso! Importa-o no MyWhoosh.', 'success');
    
  } catch (error) {
    console.error('Erro:', error);
    showAlert('Erro ao gerar ficheiro .zwo');
  } finally {
    hideLoading();
  }
}

// Atualizar tempo de última sincronização
function updateLastSyncTime() {
  const elem = document.getElementById('last-sync-time');
  if (appState.lastAnalysis) {
    const date = new Date(appState.lastAnalysis);
    const now = new Date();
    const diffHours = Math.floor((now - date) / (1000 * 60 * 60));
    
    if (diffHours < 1) {
      elem.textContent = 'Agora mesmo';
    } else if (diffHours < 24) {
      elem.textContent = `Há ${diffHours}h`;
    } else {
      elem.textContent = formatDate(appState.lastAnalysis);
    }
  }
}

// Verificar se deve fazer análise automática
function checkAutoAnalysis() {
  const now = new Date();
  const currentHour = now.getHours();
  
  // Verificar se já passou da hora de análise (9h)
  if (currentHour >= CONFIG.autoAnalyzeHour) {
    // Verificar se já foi feita análise hoje
    if (appState.lastAnalysis) {
      const lastAnalysisDate = new Date(appState.lastAnalysis);
      const isToday = lastAnalysisDate.toDateString() === now.toDateString();
      
      if (!isToday) {
        console.log('Executando análise automática diária...');
        analyzeAndRecommend();
      }
    } else {
      // Primeira vez
      console.log('Executando primeira análise...');
      analyzeAndRecommend();
    }
  }
}

// Inicialização
document.addEventListener('DOMContentLoaded', async () => {
  loadState();
  
  // Atualizar UI com dados guardados
  if (appState.athleteData) {
    updateStatsUI();
    updateHistoryUI();
  }
  
  if (appState.recommendations.length > 0) {
    updateRecommendationsUI();
  }
  
  updateLastSyncTime();
  
  // Event listeners
  document.getElementById('btn-analyze').addEventListener('click', analyzeAndRecommend);
  
  // Carregar dados iniciais
  try {
    await fetchIntervalsData();
  } catch (error) {
    // Silenciar erro inicial
  }
  
  // Verificar análise automática
  checkAutoAnalysis();
});
