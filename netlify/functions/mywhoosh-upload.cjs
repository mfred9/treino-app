const crypto = require('crypto');

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const body = JSON.parse(event.body);

    // ── Verificar token de segurança ─────────────────────────────────────────
    const secret = process.env.UPLOAD_SECRET;
    if (!secret || body.secret !== secret) {
      return {
        statusCode: 401,
        headers,
        body: JSON.stringify({ error: 'Não autorizado.' })
      };
    }

    const { workout, ftp } = body;

    if (!workout || !workout.rawIntervals) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Dados do treino inválidos.' })
      };
    }

    const email    = process.env.MYWHOOSH_EMAIL;
    const password = process.env.MYWHOOSH_PASSWORD;

    if (!email || !password) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: 'Credenciais MyWhoosh não configuradas no Netlify.' })
      };
    }

    // ── 1. Login ─────────────────────────────────────────────────────────────
    const deviceId = 'web-' + crypto.randomUUID();

    const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Username: email,
        Password: password,
        Platform: 'Android',
        Action: 1001,
        DeviceId: deviceId,
        CorrelationId: crypto.randomUUID()
      })
    });

    if (!loginRes.ok) {
      throw new Error(`Login falhou: HTTP ${loginRes.status}`);
    }

    const loginData = await loginRes.json();

    if (!loginData.Success) {
      throw new Error(`Login falhou: ${loginData.Message || 'Credenciais inválidas'}`);
    }

    const token   = loginData.AccessToken;
    const userId  = loginData.WhooshId;

    // ── 2. Converter rawIntervals → WorkoutStepsArray ─────────────────────────
    // Não precisamos de parse XML — usamos directamente os intervalos já calculados
    const steps = [];
    let stepId    = 1;
    let totalTime = 0;

    for (const interval of workout.rawIntervals) {
      const durationSec = Math.round(interval.duracao * 60);
      const power       = parseFloat((interval.ftp / 100).toFixed(2));

      steps.push({
        Id: stepId++,
        StepType: 'E_Normal',
        Power: power,
        StartPower: 0,
        EndPower: 0,
        Time: durationSec,
        Rpm: 0,
        Pace: 1,
        IntervalId: 0,
        WorkoutMessage: [],
        IsManualGrade: false,
        ManualGradeValue: 0,
        ShowAveragePower: false,
        FlatRoad: 0
      });

      totalTime += durationSec;
    }

    // ── 3. Construir payload ──────────────────────────────────────────────────
    const workoutId   = Math.floor(Date.now() / 1000);
    const now = new Date(); const dd = String(now.getDate()).padStart(2,'0'); const mm = String(now.getMonth()+1).padStart(2,'0'); const workoutName = `${dd}_${mm}_${workout.title} — ${workout.duration}min @ FTP${ftp}W`;

    const workoutData = {
      Id: workoutId,
      Name: workoutName,
      Description: `Gerado por Treino App v12 — TSS ~${workout.tss}`,
      Mode: 'E_Ride',
      ERGMode: 'E_OFF',
      FTPMode: 'E_NoFTP',
      IsRecovery: workout.type === 'recovery',
      IsIntervals: ['threshold','vo2max','anaerobic','sprint','overunder','sweetspot'].includes(workout.type),
      IsTT: false,
      IsTSS: false,
      IsIF: false,
      FTPMultiplier: 0,
      StressPoint: workout.tss || 0,
      Time: totalTime,
      CategoryId: 1,
      SubcategoryId: 0,
      Type: 'E_Custom',
      DisplayType: 'E_byWatts',
      StepCount: steps.length,
      IsFavorite: false,
      CompletedCount: 0,
      WorkoutStepsArray: steps,
      AuthorName: '',
      TSS: workout.tss || 0,
      IF: parseFloat(((workout.intensity || 70) / 100).toFixed(2)),
      KJ: 0,
      IsVODAvailable: false,
      SportsModeType: 0,
      WorkoutSteps: {},
      WorkoutstepsTMap: [],
      WokoutAssociationId: 0
    };

    // ── 4. Upload ─────────────────────────────────────────────────────────────
    const uploadRes = await fetch('https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        SportsModeType: 0,
        UserId: userId,
        WorkoutsData: [workoutData]
      })
    });

    if (uploadRes.status === 200 || uploadRes.status === 201) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          message: `✅ "${workoutName}" enviado para MyWhoosh com sucesso!`
        })
      };
    }

    // Tentar ler erro detalhado
    let errorDetail = '';
    try {
      const errData = await uploadRes.json();
      errorDetail = errData.Message || errData.message || JSON.stringify(errData);
    } catch(e) {
      errorDetail = `HTTP ${uploadRes.status}`;
    }

    throw new Error(`Upload falhou: ${errorDetail}`);

  } catch (err) {
    console.error('mywhoosh-upload error:', err.message);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
