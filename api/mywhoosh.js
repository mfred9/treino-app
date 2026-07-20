import crypto from 'crypto';
import https  from 'https';
import http   from 'http';
import zlib   from 'zlib';

export const config = { api: { bodyParser: true } };

// ── Helpers ───────────────────────────────────────────────────────────────────
async function mwLogin() {
  const loginRes = await fetch('https://services.mywhoosh.com/http-service/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      Username: process.env.MYWHOOSH_EMAIL,
      Password: process.env.MYWHOOSH_PASSWORD,
      Platform: 'Android', Action: 1001,
      DeviceId: 'web-' + crypto.randomUUID(),
      CorrelationId: crypto.randomUUID()
    })
  });
  if (!loginRes.ok) throw new Error(`Login falhou: HTTP ${loginRes.status}`);
  const d = await loginRes.json();
  if (!d.Success) throw new Error(`Login falhou: ${d.Message || 'Credenciais inválidas'}`);
  return d;
}

function downloadBuffer(url) {
  return new Promise((resolve, reject) => {
    const request = (u) => {
      const mod = u.startsWith('https') ? https : http;
      mod.get(u, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) return request(res.headers.location);
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end',  () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    };
    request(url);
  });
}

// ── Handler ───────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Método não permitido' });

  const body   = req.body || {};
  const secret = process.env.UPLOAD_SECRET;
  if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

  const { action } = body;

  try {
    // ── ACTION: list ─────────────────────────────────────────────────────────
    if (action === 'list') {
      const loginData = await mwLogin();
      const token     = loginData.AccessToken;
      const whooshId  = loginData.WhooshId;

      const listRes = await fetch('https://coaching.mywhoosh.com/api/v2/workout-builder/my-workouts', {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type':  'application/json',
          'Origin':  'https://workout.mywhoosh.com',
          'Referer': 'https://workout.mywhoosh.com/'
        }
      });
      const listText = await listRes.text();
      if (!listRes.ok) throw new Error(`Erro ao listar: HTTP ${listRes.status} — ${listText.substring(0,200)}`);

      const listData     = JSON.parse(listText);
      const workoutsList = listData.data || listData.workouts || listData.items || listData || [];
      const arr          = Array.isArray(workoutsList) ? workoutsList : [];

      const workouts = arr.map(w => ({
        id:       w.WorkoutId || w.workoutId || w._id || w.id || null,
        name:     w.Name || w.name || w.title || 'Treino sem nome',
        duration: w.Time || w.time || w.duration || null,
        tss:      w.StressPoint || w.tss || w.TSS || null
      })).filter(w => w.name);

      return res.status(200).json({ workouts, whooshId });
    }

    // ── ACTION: upload ───────────────────────────────────────────────────────
    if (action === 'upload') {
      const { workout, ftp } = body;
      if (!workout?.rawIntervals) return res.status(400).json({ error: 'Dados do treino inválidos.' });

      const loginData = await mwLogin();

      const steps = [];
      let stepId = 1, totalTime = 0;
      for (const interval of workout.rawIntervals) {
        const sec = Math.round(interval.duracao * 60);
        steps.push({
          Id: stepId++, StepType: 'E_Normal',
          Power: parseFloat((interval.ftp / 100).toFixed(2)),
          StartPower: 0, EndPower: 0, Time: sec,
          Rpm: 0, Pace: 1, IntervalId: 0, WorkoutMessage: [],
          IsManualGrade: false, ManualGradeValue: 0,
          ShowAveragePower: false, FlatRoad: 0
        });
        totalTime += sec;
      }

      const now = new Date();
      const dd  = String(now.getDate()).padStart(2,'0');
      const mm  = String(now.getMonth()+1).padStart(2,'0');
      const workoutName = `${dd}_${mm}_${workout.title.replace(/\s+/g,'-')}-${workout.duration}min-${ftp}W`;

      const uploadRes = await fetch('https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${loginData.AccessToken}` },
        body: JSON.stringify({
          SportsModeType: 0, UserId: loginData.WhooshId,
          WorkoutsData: [{
            Id: Math.floor(Date.now() / 1000), Name: workoutName,
            Description: `Gerado por Treino App — TSS ~${workout.tss}`,
            Mode: 'E_Ride', ERGMode: 'E_OFF', FTPMode: 'E_NoFTP',
            IsRecovery: workout.type === 'recovery',
            IsIntervals: ['threshold','vo2max','anaerobic','sprint','overunder','sweetspot'].includes(workout.type),
            IsTT: false, IsTSS: false, IsIF: false,
            FTPMultiplier: 0, StressPoint: workout.tss || 0, Time: totalTime,
            CategoryId: 1, SubcategoryId: 0, Type: 'E_Custom', DisplayType: 'E_byWatts',
            StepCount: steps.length, IsFavorite: false, CompletedCount: 0,
            WorkoutStepsArray: steps, AuthorName: '',
            TSS: workout.tss || 0, IF: parseFloat(((workout.intensity||70)/100).toFixed(2)),
            KJ: 0, IsVODAvailable: false, SportsModeType: 0,
            WorkoutSteps: {}, WorkoutstepsTMap: [], WokoutAssociationId: 0
          }]
        })
      });

      if (uploadRes.status === 200 || uploadRes.status === 201)
        return res.status(200).json({ success: true, message: `✅ "${workoutName}" enviado para MyWhoosh!` });

      let errMsg = `HTTP ${uploadRes.status}`;
      try { const d = await uploadRes.json(); errMsg = d.Message || d.message || errMsg; } catch(e) {}
      throw new Error(`Upload falhou: ${errMsg}`);
    }

    // ── ACTION: delete ───────────────────────────────────────────────────────
    if (action === 'delete') {
      const { workoutId } = body;
      if (!workoutId) return res.status(400).json({ error: 'workoutId obrigatório.' });

      const loginData = await mwLogin();
      const token     = loginData.AccessToken;

      const url    = `https://coaching.mywhoosh.com/api/v2/client/custom-workout-upload/0/${workoutId}`;
      const delRes = await fetch(url, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type':  'application/json',
          'Origin':  'https://workout.mywhoosh.com',
          'Referer': 'https://workout.mywhoosh.com/'
        }
      });

      const delText = await delRes.text();
      if (!delRes.ok) throw new Error(`Erro ao eliminar: HTTP ${delRes.status} — ${delText.substring(0,200)}`);
      return res.status(200).json({ success: true, message: 'Treino eliminado.' });
    }

    return res.status(400).json({ error: 'Action inválida. Usa: list, upload ou delete.' });

  } catch (err) {
    console.error('mywhoosh:', err.message);
    return res.status(500).json({ error: err.message });
  }
}
