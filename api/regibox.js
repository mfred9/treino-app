// ═══════════════════════════════════════════════════════════════════════════
// api/regibox.js — Leitura da Regibox (CrossFit): WOD do dia + marcações
// SÓ LEITURA: não marca, não cancela e não grava resultados.
//
// Variáveis de ambiente (Vercel):
//   REGIBOX_EMAIL, REGIBOX_PASSWORD  → login da conta Regibox
//   REGIBOX_BOX_ID (opcional, por omissão 178)
//   UPLOAD_SECRET                    → mesmo segredo dos outros endpoints
//   UPSTASH_REDIS_REST_URL / _TOKEN  → guarda a sessão (opcional, mais rápido)
//
// Pedidos (POST, JSON):
//   { secret, action: 'wod',       date: 'AAAA-MM-DD' }
//   { secret, action: 'marcacoes' }
// ═══════════════════════════════════════════════════════════════════════════
import * as cheerio from 'cheerio';

export const config = { api: { bodyParser: true } };

const BASE        = 'https://www.regibox.pt';
const SESSION_KEY = 'regibox:session';
const SESSION_TTL = 60 * 60 * 6; // 6h — a duração real da sessão da Regibox é desconhecida; se expirar, faz login de novo
const TIMEOUT_MS  = 12000;
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const boxId     = () => process.env.REGIBOX_BOX_ID || '178';
const loginPage = () => `${BASE}/php8/app3/pwa/${boxId()}/pages/login/index.php?type=direct&lang=pt&id_box=${boxId()}&pwa=${boxId()}`;
const loginPost = () => `${BASE}/php8/app3/pwa/${boxId()}/pages/login/scripts/verifica_acesso.php?pwa=${boxId()}&pwa=${boxId()}&type=direct&id_box=${boxId()}`;

// ── Redis (REST) ─────────────────────────────────────────────────────────────
async function redis(command) {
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

// ── Cookies ──────────────────────────────────────────────────────────────────
function mergeCookies(jar, res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const sc of list) {
    const [pair] = sc.split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
}
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');

async function rfetch(url, jar, opts = {}) {
  const headers = { 'User-Agent': UA, 'Accept-Language': 'pt-PT,pt;q=0.9', ...(opts.headers || {}) };
  if (Object.keys(jar).length) headers.Cookie = cookieHeader(jar);
  const res = await fetch(url, {
    ...opts, headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  mergeCookies(jar, res);
  const text = await res.text();
  return { res, text };
}

// ── Login ────────────────────────────────────────────────────────────────────
// A página de login traz os campos escondidos (csrf_token, acs, ...) e os nomes
// dos campos de email/password (com sufixo variável). Lemos tudo do HTML.
export function parseLoginForm(html) {
  const $ = cheerio.load(html);
  const form = $('form').filter((_, f) => /verifica_acesso/.test($(f).attr('action') || '')).first();
  const scope = form.length ? form : $('body');
  const fields = {};
  scope.find('input[type="hidden"][name]').each((_, el) => { fields[$(el).attr('name')] = $(el).attr('value') || ''; });
  const loginName = scope.find('input[name^="login"]').filter((_, el) => $(el).attr('name') !== 'login').first().attr('name');
  const passName  = scope.find('input[type="password"][name]').first().attr('name');
  if (!fields.csrf_token || !loginName || !passName) return null;
  return { fields, loginName, passName };
}

async function doLogin() {
  const email = process.env.REGIBOX_EMAIL, password = process.env.REGIBOX_PASSWORD;
  if (!email || !password) throw new Error('REGIBOX_EMAIL / REGIBOX_PASSWORD não estão configurados no Vercel.');

  const jar = {};
  const { res: r1, text: html } = await rfetch(loginPage(), jar);
  if (r1.status >= 400) throw new Error(`Página de login da Regibox devolveu HTTP ${r1.status}.`);
  const form = parseLoginForm(html);
  if (!form) throw new Error('Não encontrei o formulário de login (a Regibox pode ter mudado a página).');

  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form.fields)) body.set(k, v);
  body.set(form.loginName, email);
  body.set(form.passName, password);

  const { res: r2, text: out } = await rfetch(loginPost(), jar, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: BASE,
      Referer: loginPage(),
      Accept: 'application/json, text/javascript, */*; q=0.01'
    },
    body: body.toString()
  });
  if (r2.status >= 400) throw new Error(`Login recusado pela Regibox (HTTP ${r2.status}).`);
  // Resposta de sucesso conhecida: {"action":"verifica_acesso_fun","id":"178",...}
  // O formato de erro (password errada) não foi capturado — a confirmação real é a verificação a seguir.
  try { JSON.parse(out); } catch { /* ignora */ }

  const { res: r3, text: home } = await rfetch(`${BASE}/php8/app3/pages/home.php`, jar, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  if (looksLoggedOut(r3, home, 200)) throw new Error('Login falhou: confirma REGIBOX_EMAIL e REGIBOX_PASSWORD no Vercel.');

  await redis(['SET', SESSION_KEY, JSON.stringify(jar), 'EX', SESSION_TTL]);
  return jar;
}

// minLen: só para páginas que nunca vêm vazias (ex.: home.php); respostas curtas
// noutras páginas (lista de aulas vazia, JSON pequeno) são normais.
function looksLoggedOut(res, text, minLen = 0) {
  if (res.status >= 300 && res.status < 400) return true;
  if (res.status === 401 || res.status === 403) return true;
  if ((text || '').length < minLen) return true;
  return /name="csrf_token"|verifica_acesso/.test(text || '');
}

async function getSession() {
  const raw = await redis(['GET', SESSION_KEY]);
  if (raw) { try { return { jar: JSON.parse(raw), fresh: false }; } catch { /* continua */ } }
  return { jar: await doLogin(), fresh: true };
}

// GET autenticado com 1 tentativa extra (login novo) se a sessão tiver expirado
async function authedGet(path, state, minLen = 0) {
  const url = `${BASE}/php8/app3/${path}`;
  const hdr = { headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: `${BASE}/php8/app3/pages/app.php` } };
  let { res, text } = await rfetch(url, state.jar, hdr);
  if (looksLoggedOut(res, text, minLen) && !state.fresh) {
    state.jar = await doLogin(); state.fresh = true;
    ({ res, text } = await rfetch(url, state.jar, hdr));
  }
  if (looksLoggedOut(res, text, minLen)) throw new Error('A Regibox pediu login outra vez. Tenta de novo dentro de instantes.');
  if (res.status >= 400) throw new Error(`A Regibox devolveu HTTP ${res.status}.`);
  return text;
}

// ── Parsers (HTML → JSON) ────────────────────────────────────────────────────
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

function textWithBreaks($, el) {
  const c = $(el).clone();
  c.find('br').replaceWith('\n');
  return c.text().replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function parseWod(html) {
  const $ = cheerio.load(html);
  const vazio = $('.wod-empty').first();
  const workouts = [];
  $('.wod-card').each((_, card) => {
    const c = $(card);
    const onclick = c.find('.wod-act-info').attr('onclick') || '';
    const id = (onclick.match(/[?&]id=(\d+)/) || [])[1] || null;
    const group = c.closest('.wod-group');
    const equipa = clean(c.find('.wod-badge').first().text());
    workouts.push({
      id,
      grupo: clean(group.find('.wod-group-type').first().text()) || null,
      subgrupo: clean(group.find('.wod-group-sub').first().text()) || null,
      titulo: clean(c.find('.wod-card-title').first().text()),
      equipa: /^\d+$/.test(equipa) ? Number(equipa) : null,
      descricao: textWithBreaks($, c.find('.wod-card-desc').first()),
      tipoScore: c.find('.cross-plan-type').map((_, e) => clean($(e).text())).get().filter(Boolean),
      podeRegistar: c.find('.wod-act-register').length > 0
    });
  });
  if (!workouts.length) {
    return { vazio: true, mensagem: clean(vazio.find('.wod-empty-s').text()) || clean(vazio.text()) || 'Sem workouts neste dia.', workouts: [] };
  }
  return { vazio: false, workouts };
}

export function parseMarcacoes(html) {
  const $ = cheerio.load(html);
  const marcacoes = [];
  $('#home-bookings-list li.hb-row').each((_, li) => {
    const l = $(li);
    const a = l.closest('a');
    const onclick = a.attr('onclick') || '';
    const idAula = (onclick.match(/[?&](?:amp;)?id=(\d+)/) || [])[1] || null;
    const hdrEl = l.find('.item-header').first().clone();
    hdrEl.find('i').replaceWith(' → ');            // a seta entre as horas vem como ícone
    const hdr = clean(hdrEl.text());                // "19 OUT 18:30 → 19:30"
    const m = hdr.match(/(\d{1,2})\s+([A-ZÇ]{3,4})\s+(\d{2}:\d{2})\D+(\d{2}:\d{2})/i);
    const lot = clean(l.find('.hb-lot').first().text()); // "17 de 24"
    const lm = lot.match(/(\d+)\s+de\s+(\S+)/);
    const secs = parseInt(l.find('input.timers').attr('value'), 10);
    marcacoes.push({
      idAula,
      local: clean(l.find('.hb-tit-loc').first().text()) || null,
      aula: clean(l.find('.hb-tit-nome').first().text()) || clean(l.find('.tit_list').first().text()),
      dia: m ? Number(m[1]) : null,
      mes: m ? m[2].toUpperCase() : null,
      inicio: m ? m[3] : null,
      fim: m ? m[4] : null,
      inscritos: lm ? Number(lm[1]) : null,
      lotacao: lm ? (lm[2] === '∞' ? null : Number(lm[2])) : null,
      comecaEmSegundos: Number.isFinite(secs) ? secs : null
    });
  });
  // Nota: a Regibox esconde (com JavaScript) a 3.ª marcação em diante ("E mais N aulas"),
  // mas todas vêm no HTML e já estão em `marcacoes`.
  return { marcacoes };
}

export function parseCreditos(html) {
  const t = clean(cheerio.load(html)('.a_remaining').text());
  const m = t.match(/Créditos restantes[^:]*:\s*(\d+)/i);
  return m ? Number(m[1]) : null;
}

// ── Datas (Europe/Lisbon) ────────────────────────────────────────────────────
function lisbonDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

async function creditosRestantes(state) {
  // A lista de aulas de um dia traz "Créditos restantes este mês: N" (só se houver aulas nesse dia)
  for (const off of [1, 2, 3]) {
    try {
      const html = await authedGet(`pages/classes/classes_list.php?date=${lisbonDate(off)}&type=1&plano=0&box=`, state);
      const c = parseCreditos(html);
      if (c !== null) return c;
    } catch { return null; }
  }
  return null;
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
    if (action === 'wod') {
      const date = body.date || lisbonDate(0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Data inválida (usa AAAA-MM-DD).' });
      const state = await getSession();
      const html = await authedGet(`pages/cross/load_wod_dia.php?date=${date}&src=home`, state);
      return res.status(200).json({ ok: true, date, ...parseWod(html) });
    }

    if (action === 'marcacoes') {
      const state = await getSession();
      const home = await authedGet('pages/home.php', state, 200);
      const { marcacoes } = parseMarcacoes(home);
      const creditos = await creditosRestantes(state);
      return res.status(200).json({ ok: true, marcacoes, creditos });
    }

    return res.status(400).json({ error: 'Action inválida. Usa: wod ou marcacoes.' });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Erro ao contactar a Regibox.' });
  }
}
