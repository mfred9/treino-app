// Vercel Function — método oficial body parser
export const config = { api: { bodyParser: true } };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  try {
    const { athleteId } = req.body;
    const apiKey = process.env.INTERVALS_API_KEY;

    if (!apiKey) throw new Error('API Key do Intervals.icu não configurada');

    const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;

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
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${activitiesOldest}&fields=id,name,type,start_date_local,moving_time,elapsed_time,distance,icu_weighted_avg_watts,icu_training_load,icu_intensity,icu_hrss,total_elevation_gain,icu_zone_times,average_heartrate,max_heartrate,perceived_exertion`,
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
      athlete: { name: athlete.name, ftp, ctl, atl, weight: athlete.weight, rampRate, eftp },
      workouts: cyclingWorkouts,
      wellnessData:  wellnessData,
      weightHistory: weightHistory
    });

  } catch (err) {
    console.error('intervals-data:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
