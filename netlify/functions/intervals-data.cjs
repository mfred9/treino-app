const fetch = require('node-fetch');

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  try {
    const { athleteId } = JSON.parse(event.body);
    const apiKey = process.env.INTERVALS_API_KEY;

    if (!apiKey) {
      throw new Error('API Key do Intervals.icu não configurada');
    }

    const authHeader = `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;

    // 1. Buscar dados do atleta
    const athleteResponse = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}`,
      { headers: { 'Authorization': authHeader } }
    );

    if (!athleteResponse.ok) {
      const errText = await athleteResponse.text();
      console.error('Athlete API error:', athleteResponse.status, errText);
      throw new Error(`Erro ao buscar dados do atleta: ${athleteResponse.status}`);
    }

    const athlete = await athleteResponse.json();

    // Debug: ver todos os campos disponíveis
    console.log('Athlete data:', JSON.stringify({
      name: athlete.name,
      ftp: athlete.ftp,
      cycling_ftp: athlete.cycling_ftp,
      ctl: athlete.ctl,
      atl: athlete.atl,
      fitness: athlete.fitness,
      fatigue: athlete.fatigue,
      keys: Object.keys(athlete)
    }));

    // FTP: tentar vários campos possíveis
    let ftp = athlete.ftp
      || athlete.cycling_ftp
      || null;

    // Buscar sportSettings se FTP não encontrado
    if (!ftp && athlete.sportSettings) {
      const rideSettings = athlete.sportSettings.find(s => s.type === 'Ride');
      if (rideSettings) ftp = rideSettings.ftp;
    }

    // CTL/ATL do atleta
    let ctl      = athlete.ctl || athlete.fitness || 0;
    let atl      = athlete.atl || athlete.fatigue || 0;
    let rampRate = null;
    let eftp     = null;

    // 2. Buscar wellness recente para CTL/ATL mais fiável
    const today = new Date().toISOString().split('T')[0];
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 60);
    const oldest = thirtyDaysAgo.toISOString().split('T')[0];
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
          ctl      = recent.ctl      || ctl;
          atl      = recent.atl      || atl;
          rampRate = recent.rampRate  != null ? recent.rampRate  : null;
          eftp     = recent.eFTP || recent.eftp || recent.estimatedFTP || null;
        }
      }
    } catch (e) {
      console.log('Wellness fetch failed:', e.message);
    }

    // 3. Buscar atividades recentes
    const workoutsRes = await fetch(
      `https://intervals.icu/api/v1/athlete/${athleteId}/activities?oldest=${activitiesOldest}&fields=id,name,type,start_date_local,moving_time,elapsed_time,distance,icu_weighted_avg_watts,icu_training_load,icu_intensity,icu_hrss,total_elevation_gain,icu_zone_times,average_heartrate,max_heartrate,perceived_exertion`,
      { headers: { 'Authorization': authHeader } }
    );

    if (!workoutsRes.ok) {
      throw new Error(`Erro ao buscar treinos: ${workoutsRes.status}`);
    }

    const workouts = await workoutsRes.json();

    // Filtrar ciclismo (incluir VirtualRide)
    if (workouts.length > 0) {
      const s = workouts[0];
      console.log('CAMPOS TREINO #1:', JSON.stringify({ name: s.name, type: s.type, moving_time: s.moving_time, elapsed_time: s.elapsed_time, distance: s.distance }));
    }
    const cyclingWorkouts = workouts.map(w => ({
      ...w,
      moving_time:  w.moving_time  || w.elapsed_time || 0,
      elapsed_time: w.elapsed_time || w.moving_time  || 0,
      distance:     w.distance     || 0
    })); // normalizado — mostrar todas as actividades
    console.log('Total actividades:', workouts.length);

    // 4. Se FTP ainda null, estimar dos treinos
    if (!ftp && cyclingWorkouts.length > 0) {
      const maxNP = Math.max(...cyclingWorkouts.map(w => w.icu_weighted_avg_watts || 0));
      if (maxNP > 0) {
        ftp = Math.round(maxNP * 0.95);
        console.log('FTP estimado dos treinos:', ftp);
      }
    }

    console.log('FTP final usado:', ftp);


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
        // Pegar registo mais recente com dados
        const recent = [...wList].reverse().find(w =>
          w.sleepSecs || w.sleepScore || w.hrv || w.restingHR ||
          w.mentalEnergy || w.physicalEnergy || w.spO2
        );
        if (recent) {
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

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        athlete: {
          name: athlete.name,
          ftp: ftp,
          ctl: ctl,
          atl: atl,
          weight: athlete.weight,
          rampRate: rampRate,
          eftp: eftp
        },
        workouts: cyclingWorkouts,
        wellnessData: wellnessData
      })
    };

  } catch (error) {
    console.error('Erro intervals-data:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};
