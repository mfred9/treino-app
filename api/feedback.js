export const config = { api: { bodyParser: true } };

// ─── Redis (Upstash REST API) — mesmo padrão usado em ai-counter.js ──────────
async function redisCommand(url, token, command) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch(_) {}
    throw new Error(`Redis error: ${res.status} ${detail}`.trim());
  }
  return res.json();
}

const TTL_DIAS = 14; // janela de pendência para treinos gerados (alinhado com REALIZADOS)
const TTL_SEGUNDOS = TTL_DIAS * 24 * 60 * 60;

function keyWorkout(workoutId)            { return `treino:feedback:workout:${workoutId}`; }
function keyFeedback(tipo, id)            { return `treino:feedback:resposta:${tipo}:${id}`; }
function keyWorkoutIndex()                { return `treino:feedback:workout-index`; } // SET de workoutIds guardados

export default async function handler(req, res) {
  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!redisUrl || !redisToken) {
    return res.status(200).json({ redisAvailable: false, pendentesRealizados: [], pendentesGerados: [], feedbackDado: {} });
  }

  try {
    // ── GET: listar pendentes (gerados, a partir do índice no Redis) + feedback já dado ──
    if (req.method === 'GET') {
      const idxRaw = await redisCommand(redisUrl, redisToken, ['SMEMBERS', keyWorkoutIndex()]);
      const workoutIds = idxRaw.result || [];

      // Buscar todos os treinos guardados + respectivo feedback em paralelo
      const workouts = await Promise.all(workoutIds.map(async (id) => {
        const wRaw = await redisCommand(redisUrl, redisToken, ['GET', keyWorkout(id)]);
        if (!wRaw.result) return null; // expirou (TTL) — ignorar, limpar do índice abaixo
        const fRaw = await redisCommand(redisUrl, redisToken, ['GET', keyFeedback('gerado', id)]);
        return {
          id,
          workout: JSON.parse(wRaw.result),
          feedback: fRaw.result ? JSON.parse(fRaw.result) : null
        };
      }));

      // Limpar do índice quaisquer ids que já expiraram (TTL do Redis já os removeu)
      const validIds = workouts.filter(Boolean).map(w => w.id);
      const expiredIds = workoutIds.filter(id => !validIds.includes(id));
      if (expiredIds.length > 0) {
        await redisCommand(redisUrl, redisToken, ['SREM', keyWorkoutIndex(), ...expiredIds]);
      }

      const pendentesGerados = workouts.filter(w => w && !w.feedback);
      const feedbackGeradoDado = Object.fromEntries(
        workouts.filter(w => w && w.feedback).map(w => [w.id, w.feedback])
      );

      // Treinos REALIZADOS: o frontend já tem a lista (vem do Intervals.icu);
      // aqui só verificamos quais já têm feedback guardado, dado um conjunto de IDs.
      // Passados via query string: ?activityIds=123,456,789
      const activityIdsParam = req.query?.activityIds || '';
      const activityIds = activityIdsParam ? activityIdsParam.split(',').filter(Boolean) : [];
      const feedbackRealizadoDado = {};
      if (activityIds.length > 0) {
        const results = await Promise.all(activityIds.map(async (id) => {
          const fRaw = await redisCommand(redisUrl, redisToken, ['GET', keyFeedback('realizado', id)]);
          return [id, fRaw.result ? JSON.parse(fRaw.result) : null];
        }));
        results.forEach(([id, fb]) => { if (fb) feedbackRealizadoDado[id] = fb; });
      }

      return res.status(200).json({
        redisAvailable: true,
        pendentesGerados,
        feedbackGeradoDado,
        feedbackRealizadoDado
      });
    }

    // ── POST: guardar treino gerado (para poder dar feedback mais tarde) ──
    if (req.method === 'POST') {
      const { modo, workoutId, workout, tipo, respostas } = req.body || {};

      if (modo === 'save-workout') {
        if (!workoutId || !workout) return res.status(400).json({ error: 'workoutId e workout são obrigatórios.' });
        await redisCommand(redisUrl, redisToken, ['SET', keyWorkout(workoutId), JSON.stringify(workout), 'EX', TTL_SEGUNDOS]);
        await redisCommand(redisUrl, redisToken, ['SADD', keyWorkoutIndex(), workoutId]);
        await redisCommand(redisUrl, redisToken, ['EXPIRE', keyWorkoutIndex(), TTL_SEGUNDOS]);
        return res.status(200).json({ ok: true });
      }

      if (modo === 'save-feedback') {
        // tipo: 'realizado' | 'gerado'  |  id: activityId ou workoutId
        const { id } = req.body || {};
        console.log('[feedback] save-feedback recebido:', JSON.stringify({ tipo, id, temRespostas: !!respostas }));
        if (!tipo || !id || !respostas) return res.status(400).json({ error: 'tipo, id e respostas são obrigatórios.' });
        await redisCommand(redisUrl, redisToken, [
          'SET', keyFeedback(tipo, id),
          JSON.stringify({ respostas, timestamp: new Date().toISOString() }),
          'EX', TTL_SEGUNDOS
        ]);
        return res.status(200).json({ ok: true });
      }

      return res.status(400).json({ error: 'modo inválido. Usa "save-workout" ou "save-feedback".' });
    }

    return res.status(405).json({ error: 'Método não suportado.' });
  } catch (err) {
    console.error('[feedback] erro:', err.message);
    return res.status(500).json({ error: 'Erro ao aceder ao Redis: ' + err.message });
  }
}
