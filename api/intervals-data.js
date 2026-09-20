// Vercel Function — método oficial body parser
export const config = { api: { bodyParser: true } };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { athleteId, action } = req.body;
    const apiKey = process.env.INTERVALS_API_KEY;

    if (!apiKey) throw new Error('API Key do Intervals.icu não configurada');

    const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;

    // ── Acção isolada: "percursos iguais" (Dashboard Teste) ──────────────────
    // Não interfere em nada do fluxo de sincronização normal abaixo.
    if (action === 'find-similar-routes') {
      return await handleFindSimilarRoutes(req, res, athleteId, authHeader);
    }

    // 1. Dados do atleta
    const athleteRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}`,
      { headers: { 'Authorization': authHeader } }
    );
    if (!athleteRes.ok) throw new Error(`Erro ao buscar atleta: ${athleteRes.status}`);
    const athlete = await athleteRes.json();

    let ftp = athlete.ftp || athlete.cycling_ftp || null;
    if (!ftp && athlete.sportSettings) {
      const ride = athlete.sportSettings.find(s => s.type === 'Ride');
      if (ride) ftp = ride.ftp;
    }

    let ctl          = athlete.ctl || athlete.fitness || 0;
    let atl          = athlete.atl || athlete.fatigue || 0;
    let rampRate     = null;
    let eftp         = null;
    let weightHistory = [];

    // 2. Wellness
    const today = new Date().toISOString().split('T')[0];
    const thirtyAgo = new Date();
    thirtyAgo.setDate(thirtyAgo.getDate() - 30);
    const oldest = thirtyAgo.toISOString().split('T')[0];

    // Para actividades — buscar desde 1 Jan do ano anterior (para ter histórico completo)
    const currentYear = new Date().getFullYear();
    const activitiesOldest = `${currentYear - 1}-01-01`;

    try {
      const wellnessRes = await fetch(
        `https://intervals.icu/api/v1/athlete/${athleteId}/wellness?oldest=${oldest}&newest=${today}`,
        { headers: { 'Authorization': authHeader } }
      );
      if (wellnessRes.ok) {
        const wellness = await wellnessRes.json();
        const recent = [...wellness].reverse().find(w => w.ctl != null);
        if (recent) {
          ctl       = recent.ctl       || ctl;
          atl       = recent.atl       || atl;
          rampRate  = recent.rampRate  || null;
          eftp      = recent.eFTP || recent.eftp || recent.estimatedFTP || null;
        }
        // Histórico de peso dos últimos 30 dias
        weightHistory = wellness
          .filter(w => w.weight && w.id)
          .map(w => ({ date: w.id, weight: w.weight }))
          .sort((a, b) => a.date.localeCompare(b.date));
      }
    } catch(e) {}

    // 3. Actividades
    const workoutsRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${activitiesOldest}&fields=id,name,type,start_date_local,moving_time,elapsed_time,distance,icu_weighted_avg_watts,icu_training_load,icu_intensity,icu_hrss,total_elevation_gain,icu_zone_times,icu_eftp,average_heartrate,max_heartrate,perceived_exertion`,
      { headers: { 'Authorization': authHeader } }
    );
    if (!workoutsRes.ok) throw new Error(`Erro ao buscar treinos: ${workoutsRes.status}`);
    const workouts = await workoutsRes.json();

    // Diagnóstico: ver campos reais do primeiro treino
    if (workouts.length > 0) {
      const s = workouts[0];
      console.log('CAMPOS TREINO #1:', JSON.stringify({ name: s.name, type: s.type, moving_time: s.moving_time, elapsed_time: s.elapsed_time, distance: s.distance }));
    }
    // Normalizar: moving_time/elapsed_time podem vir a 0 em treinos indoor
    const cyclingWorkouts = workouts.map(w => ({
      ...w,
      moving_time:  w.moving_time  || w.elapsed_time || 0,
      elapsed_time: w.elapsed_time || w.moving_time  || 0,
      distance:     w.distance     || 0
    }));
    console.log('Total actividades:', workouts.length);

    if (!ftp && cyclingWorkouts.length > 0) {
      const maxNP = Math.max(...cyclingWorkouts.map(w => w.icu_weighted_avg_watts || 0));
      if (maxNP > 0) ftp = Math.round(maxNP * 0.95);
    }

    // eFTP — calculamos as 3 fontes de forma independente, para mostrar as três
    // na app (transparência) em vez de esconder qual "venceu".
    let eftpMmp = null, eftpActivityVal = null, eftpEstimadoVal = null;

    // 1) /mmp-model — o mesmo modelo que alimenta o valor das definições do
    // Intervals.icu. Parsing defensivo porque a forma exacta da resposta não
    // está 100% documentada publicamente.
    try {
      const mmpRes = await fetch(
        `https://intervals.icu/api/v1/athlete/${athleteId}/mmp-model?type=Ride`,
        { headers: { 'Authorization': authHeader } }
      );
      if (mmpRes.ok) {
        const mmp = await mmpRes.json();
        console.log('[eftp] mmp-model response (debug):', JSON.stringify(mmp).slice(0, 600));
        const candidato =
          mmp.eftp ?? mmp.icu_eftp ?? mmp.ftp ??
          (Array.isArray(mmp) ? (mmp.find(m => /eftp/i.test(m.type || m.name || ''))?.ftp) : null) ??
          (Array.isArray(mmp?.models) ? (mmp.models.find(m => /eftp/i.test(m.type || m.name || ''))?.ftp) : null);
        if (candidato && Number.isFinite(Number(candidato))) eftpMmp = Math.round(Number(candidato));
      } else {
        console.warn('[eftp] mmp-model devolveu status', mmpRes.status);
      }
    } catch (e) {
      console.warn('[eftp] falha ao chamar mmp-model:', e.message);
    }

    // 2) icu_eftp da actividade de ciclismo mais recente que o tenha
    const eftpActivity = [...cyclingWorkouts]
      .filter(w => w.icu_eftp && (w.type || '').toLowerCase() !== 'run')
      .sort((a, b) => new Date(b.start_date_local) - new Date(a.start_date_local))[0];
    if (eftpActivity) eftpActivityVal = eftpActivity.icu_eftp;

    // 3) Estimativa local (95% da melhor NP recente), igual ao método já usado
    // para estimar o FTP — calculada sempre que houver dados, mesmo que as
    // outras duas fontes já existam (para se poder comparar na tabela).
    if (cyclingWorkouts.length > 0) {
      const maxNP2 = Math.max(...cyclingWorkouts.map(w => w.icu_weighted_avg_watts || 0));
      if (maxNP2 > 0) eftpEstimadoVal = Math.round(maxNP2 * 0.95);
    }

    // Melhor valor disponível, por ordem de confiança — usado pela caixa de
    // sugestão (sobe/mantém).
    eftp = eftpMmp ?? eftpActivityVal ?? eftpEstimadoVal ?? null;
    const eftpEstimadoLocal = !eftpMmp && !eftpActivityVal && !!eftpEstimadoVal;


    // 4. Buscar wellness dos últimos 2 dias (sono, HRV, energia)
    let wellnessData = null;
    try {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 2);
      const wellnessOldest = yesterday.toISOString().split('T')[0];

      const wRes = await fetch(
        `https://intervals.icu/api/v1/athlete/${athleteId}/wellness?oldest=${wellnessOldest}&newest=${today}`,
        { headers: { 'Authorization': authHeader } }
      );

      if (wRes.ok) {
        const wList = await wRes.json();
        console.log(`[wellness] Total registos recebidos: ${wList.length}`);
        wList.forEach(w => {
          const campos = Object.entries(w).filter(([k,v]) => v !== null && v !== undefined && k !== 'id').map(([k,v]) => `${k}=${v}`);
          console.log(`[wellness] ${w.id}: ${campos.join(', ') || '(sem dados)'}`);
        });

        // Pegar registo mais recente com dados
        const recent = [...wList].reverse().find(w =>
          w.sleepSecs || w.sleepScore || w.hrv || w.restingHR ||
          w.mentalEnergy || w.physicalEnergy || w.spO2
        );
        if (recent) {
          console.log(`[wellness] Seleccionado: ${recent.id}`);
          wellnessData = {
            date:           recent.id,
            sleepSecs:      recent.sleepSecs      || null,
            sleepScore:     recent.sleepScore     || null,
            sleepQuality:   recent.sleepQuality   || null,
            hrv:            recent.hrv            || null,
            hrvSDNN:        recent.hrvSDNN        || null,
            restingHR:      recent.restingHR      || null,
            mentalEnergy:   recent.mentalEnergy   || null,
            physicalEnergy: recent.physicalEnergy || null,
            mood:           recent.mood           || null,
            motivation:     recent.motivation     || null,
            spO2:           recent.spO2           || null,
            weight:         recent.weight         || null
          };
          console.log('Wellness data found:', wellnessData.date,
            Object.entries(wellnessData).filter(([k,v]) => v && k !== 'date').map(([k]) => k));
        }
      }
    } catch(e) {
      console.log('Wellness sono não disponível:', e.message);
    }

    return res.status(200).json({
      athlete: { name: athlete.name, ftp, ctl, atl, weight: athlete.weight, rampRate, eftp, eftpEstimadoLocal, eftpMmp, eftpActivityVal, eftpEstimadoVal },
      workouts: cyclingWorkouts,
      wellnessData:  wellnessData,
      weightHistory: weightHistory
    });

  } catch (err) {
    console.error('intervals-data:', err.message);
    return res.status(500).json({ error: err.message });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// "PERCURSOS IGUAIS" — feature isolada, só usada pela Dashboard Teste.
// Filtro em 2 fases: (1) distância/desnível/duração — barato, sem pedidos
// extra; (2) forma real do GPS (latlng) — só para quem sobrevive à fase 1.
// Não interfere em nada do fluxo de sincronização principal deste ficheiro.
// ═══════════════════════════════════════════════════════════════════════════

function haversineMetros(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// Amostra N pontos igualmente espaçados ao longo do traçado [[lat,lng], ...]
function amostrarPercurso(latlng, n = 20) {
  if (!Array.isArray(latlng) || latlng.length < 2) return null;
  const amostra = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.round((i / (n - 1)) * (latlng.length - 1));
    amostra.push(latlng[idx]);
  }
  return amostra;
}

// Distância média (m) entre pontos correspondentes de 2 percursos já amostrados
// (mesmo sentido, como combinado — sem testar a versão invertida)
function distanciaMediaEntrePercursos(amostraA, amostraB) {
  let soma = 0;
  for (let i = 0; i < amostraA.length; i++) {
    const [latA, lonA] = amostraA[i];
    const [latB, lonB] = amostraB[i];
    soma += haversineMetros(latA, lonA, latB, lonB);
  }
  return soma / amostraA.length;
}

const LIMIAR_PERCURSO_IGUAL_M = 150; // distância média abaixo da qual consideramos "mesmo percurso"
const MAX_CANDIDATOS_GPS      = 15;  // tecto de pedidos de streams por verificação, para não estourar o rate limit

async function handleFindSimilarRoutes(req, res, athleteId, authHeader) {
  try {
    const { activityId } = req.body;
    if (!activityId) return res.status(400).json({ error: 'activityId obrigatório' });

    // Actividade alvo (metadados)
    const alvoRes = await fetch(`https://intervals.icu/api/v1/activity/${activityId}`, { headers: { 'Authorization': authHeader } });
    if (!alvoRes.ok) return res.status(404).json({ error: 'Actividade alvo não encontrada' });
    const alvo = await alvoRes.json();

    const tipo = (alvo.type || '').toLowerCase();
    if (tipo.includes('virtual') || !(tipo.includes('ride') || tipo.includes('run'))) {
      return res.status(400).json({ error: 'Só é possível comparar saídas outdoor de bicicleta ou corrida' });
    }

    // Traçado GPS da actividade alvo
    const alvoStreamsRes = await fetch(`https://intervals.icu/api/v1/activity/${activityId}/streams?types=latlng`, { headers: { 'Authorization': authHeader } });
    if (!alvoStreamsRes.ok) return res.status(400).json({ error: 'Esta actividade não tem dados de GPS' });
    const alvoStreams  = await alvoStreamsRes.json();
    const alvoLatlng   = alvoStreams.find(s => s.type === 'latlng')?.data;
    const alvoAmostra  = amostrarPercurso(alvoLatlng);
    if (!alvoAmostra) return res.status(400).json({ error: 'Esta actividade não tem dados de GPS suficientes' });

    // Histórico do mesmo tipo (~13 meses, já alinhado com o resto da app)
    const currentYear = new Date().getFullYear();
    const oldest = `${currentYear - 1}-01-01`;
    const listaRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${oldest}&fields=id,name,type,start_date_local,moving_time,distance,total_elevation_gain`,
      { headers: { 'Authorization': authHeader } }
    );
    if (!listaRes.ok) throw new Error('Erro ao buscar histórico de actividades');
    const todas = await listaRes.json();

    // Fase 1 — filtro barato (margens largas, o GPS é que decide de facto)
    const dentroMargem = (a, b, margem) => b > 0 && Math.abs(a - b) / b <= margem;
    const candidatos = todas.filter(w =>
      w.id !== alvo.id &&
      (w.type || '').toLowerCase() === tipo &&
      dentroMargem(w.distance || 0, alvo.distance || 0, 0.20) &&
      dentroMargem(w.total_elevation_gain || 0, alvo.total_elevation_gain || 0, 0.20) &&
      dentroMargem(w.moving_time || 0, alvo.moving_time || 0, 0.25)
    ).slice(0, MAX_CANDIDATOS_GPS);

    // Fase 2 — comparação de forma real (só para os candidatos da fase 1)
    const encontrados = [];
    for (const c of candidatos) {
      try {
        const sRes = await fetch(`https://intervals.icu/api/v1/activity/${c.id}/streams?types=latlng`, { headers: { 'Authorization': authHeader } });
        if (!sRes.ok) continue;
        const streams = await sRes.json();
        const latlng  = streams.find(s => s.type === 'latlng')?.data;
        const amostra = amostrarPercurso(latlng);
        if (!amostra) continue;

        const distMedia = distanciaMediaEntrePercursos(alvoAmostra, amostra);
        if (distMedia <= LIMIAR_PERCURSO_IGUAL_M) {
          encontrados.push({
            id: c.id,
            nome: c.name,
            data: c.start_date_local,
            distancia: c.distance,
            duracao: c.moving_time,
            desnivel: c.total_elevation_gain,
            distanciaMediaM: Math.round(distMedia)
          });
        }
      } catch (e) {
        console.warn('[percursos-iguais] falha a comparar', c.id, e.message);
      }
    }

    encontrados.sort((a, b) => new Date(b.data) - new Date(a.data));
    return res.status(200).json({
      alvo: { id: alvo.id, nome: alvo.name, data: alvo.start_date_local },
      candidatosAnalisados: candidatos.length,
      encontrados
    });
  } catch (err) {
    console.error('find-similar-routes:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
