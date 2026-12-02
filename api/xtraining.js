// ═══════════════════════════════════════════════════════════════════════════
// api/xtraining.js — Leitura do XTraining (CrossFit): aulas marcadas/feitas
// SÓ LEITURA: não marca, não cancela e não grava resultados.
//
// A box mudou da Regibox para o XTraining (app.xtraining.pt) em nov/2026.
// O XTraining usa Supabase como backend (API REST tipo PostgREST + Auth/GoTrue),
// por isso já não é preciso cheerio nem scraping de HTML — só pedidos à API.
//
// Variáveis de ambiente (Vercel):
//   XTRAINING_EMAIL, XTRAINING_PASSWORD → login da conta XTraining
//   UPLOAD_SECRET                       → mesmo segredo dos outros endpoints
//   UPSTASH_REDIS_REST_URL / _TOKEN     → guarda o token de sessão (opcional, mais rápido)
//
// Pedidos (POST, JSON):
//   { secret, action: 'aulas' } → datas das aulas realmente feitas (presenca=true), para o quadro de horas
// ═══════════════════════════════════════════════════════════════════════════

export const config = { api: { bodyParser: true } };

// Projecto Supabase do XTraining. A "apikey" é a chave pública (publishable/anon)
// do projecto — é suposto ser pública, tal como uma chave publishable do Stripe;
// o acesso aos dados é controlado pelas políticas RLS da Supabase, não por este valor.
const SUPABASE_URL = 'https://ixmbbaqmesliiduewcsi.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_zYRAdP71u0JixSGpgwSJEg_taBEl-zR';

// ID de atleta do Fred no XTraining — fixo (app de uso pessoal).
const ATLETA_ID = 194;

const TOKEN_KEY = 'xtraining:token';
const TOKEN_TTL = 55 * 60; // 55min — a sessão real dura 1h (expires_in:3600), guardamos com margem
const TIMEOUT_MS = 12000;

// ── Redis (REST) ─────────────────────────────────────────────────────────────
async function redisCmd(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command)
    });
    return (await r.json()).result;
  } catch { return null; }
}

async function getCachedToken() {
  const v = await redisCmd(['GET', TOKEN_KEY]);
  return v || null;
}

async function setCachedToken(token) {
  await redisCmd(['SET', TOKEN_KEY, token, 'EX', TOKEN_TTL]);
}

// ── Login (Supabase Auth, password grant) ───────────────────────────────────
async function doLogin() {
  const email = process.env.XTRAINING_EMAIL, password = process.env.XTRAINING_PASSWORD;
  if (!email || !password) throw new Error('XTRAINING_EMAIL / XTRAINING_PASSWORD não estão configurados no Vercel.');

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Login no XTraining falhou: ${data.error_description || data.msg || data.error || `HTTP ${res.status}`}`);
  }
  await setCachedToken(data.access_token);
  return data.access_token;
}

async function getToken() {
  const cached = await getCachedToken();
  if (cached) return cached;
  return doLogin();
}

// ── Pedido autenticado à API REST (PostgREST), com retry de login se o token expirou ──
async function authedGet(path, state) {
  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${state.token}` };
  let res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });

  if ((res.status === 401 || res.status === 403) && !state.fresh) {
    state.token = await doLogin();
    state.fresh = true;
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${state.token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`XTraining devolveu HTTP ${res.status} em ${path}${txt ? ' · ' + txt.slice(0, 200) : ''}`);
  }
  return res.json();
}

// ── Datas (Europe/Lisbon) ────────────────────────────────────────────────────
function lisbonDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Devolve as datas (AAAA-MM-DD) das aulas MARCADAS (estado='marcada', independente
// de presença confirmada — critério igual ao que já estava em produção com a Regibox),
// entre `inicio` e `fim` inclusive, ordenadas e sem repetidos.
async function aulasMarcadas(state, inicio, fim) {
  const select = encodeURIComponent('id,aula_id,estado,presenca,aula:aulas!inner(data)');
  const path = `reservas?select=${select}&atleta_id=eq.${ATLETA_ID}&estado=neq.cancelada&aula.data=gte.${inicio}&aula.data=lte.${fim}`;
  const linhas = await authedGet(path, state);

  const datas = new Set();
  for (const r of linhas || []) {
    if (r.estado === 'marcada' && r.aula?.data) {
      datas.add(r.aula.data);
    }
  }
  return [...datas].sort();
}

// ── Handler ──────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const body = req.body || {};
  const secret = process.env.UPLOAD_SECRET;
  if (!secret || body.secret !== secret) return res.status(401).json({ error: 'Não autorizado.' });

  const { action } = body;
  try {
    if (action === 'aulas') {
      const state = { token: await getToken(), fresh: false };
      // 400 dias para trás cobre com folga as 26 semanas / 6 meses do quadro de horas.
      const inicio = lisbonDate(-400);
      const fim = lisbonDate(0);
      const aulasDatas = await aulasMarcadas(state, inicio, fim);
      const aulas = aulasDatas.map(data => ({ data }));
      return res.status(200).json({
        ok: true,
        aulas,
        primeira: aulas[0]?.data || null,
        ultima: aulas[aulas.length - 1]?.data || null
      });
    }

    return res.status(400).json({ error: 'Action inválida. Usa: aulas.' });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Erro ao contactar o XTraining.' });
  }
}
