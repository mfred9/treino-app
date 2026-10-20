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
//   { secret, action: 'aulas' }   → datas das aulas marcadas (calendário), para o quadro de horas
// ═══════════════════════════════════════════════════════════════════════════
import * as cheerio from 'cheerio';

export const config = { api: { bodyParser: true } };

const BASE        = 'https://www.regibox.pt';
const SESSION_KEY = 'regibox:session';
// Marcas que têm de existir em cada página para a considerarmos "autenticada e válida"
// (não sabemos como a Regibox responde a quem não tem sessão, por isso exigimos sinais positivos).
const OK_HOME  = /home-bookings-(?:card|list|wrapper)|home-wods-wrapper|Workout do dia/;
const OK_WOD   = /wod-card|wod-empty/;
const OK_CLASS = /feed_time_slot|a_remaining|msg-image-container/;
const OK_CAL   = /const rawEvents\s*=/;
const SESSION_TTL = 60 * 60 * 6; // 6h — a duração real da sessão da Regibox é desconhecida; se expirar, faz login de novo
const TIMEOUT_MS  = 12000;
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const boxId     = () => process.env.REGIBOX_BOX_ID || '178';
const loginPage = () => `${BASE}/php8/app3/pwa/${boxId()}/pages/login/index.php?type=direct&lang=pt&id_box=${boxId()}&pwa=${boxId()}`;
const loginFormUrl = () => `${BASE}/php8/app3/pwa/${boxId()}/pages/login/login.php?pwa=${boxId()}&type=direct&lang=pt&id_box=${boxId()}`;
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

// Cabeçalhos de "navegação" parecidos com os do Chrome (para páginas HTML)
const NAV_HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1'
};

// Pedido com cookies; segue redirecionamentos à mão (até 5) mantendo os cookies de cada passo.
async function rfetch(url, jar, opts = {}) {
  let current = url, method = opts.method || 'GET', body = opts.body, hops = 0, res, text;
  const baseHeaders = { 'User-Agent': UA, 'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.8', ...(opts.headers || {}) };
  for (;;) {
    const headers = { ...baseHeaders };
    if (Object.keys(jar).length) headers.Cookie = cookieHeader(jar);
    res = await fetch(current, { method, body, headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    mergeCookies(jar, res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc && hops < 5) {
      current = new URL(loc, current).toString();
      if (res.status !== 307 && res.status !== 308) { method = 'GET'; body = undefined; delete baseHeaders['Content-Type']; }
      hops++;
      await res.text().catch(() => {});
      continue;
    }
    text = await res.text();
    break;
  }
  return { res, text, finalUrl: current, hops };
}

// Resumo curto de uma resposta, para mensagens de erro (só texto visível, sem cookies/cabeçalhos sensíveis)
function describePage(res, text, finalUrl, hops) {
  const raw = text || '';
  const $ = cheerio.load(raw);
  const titulo = clean($('title').first().text()).slice(0, 80);
  $('script,style').remove();
  const inicio = clean($('body').text() || raw.replace(/<[^>]*>/g, ' ')).slice(0, 160);
  const server = res.headers.get('server') || '?';
  const anti = /just a moment|cf-chl|challenge-platform|captcha|attention required|access denied|checking your browser/i.test(raw)
    || /cloudflare/i.test(server) && !/verifica_acesso/.test(raw) && res.status >= 400;
  return `HTTP ${res.status} · ${finalUrl.replace(BASE, '')} · ${raw.length} bytes · redirecionamentos: ${hops} · ${res.headers.get('content-type') || '?'} · servidor: ${server}`
    + (titulo ? ` · título: "${titulo}"` : '') + (inicio ? ` · início: "${inicio}"` : '')
    + (anti ? ' · ⚠ parece uma verificação anti-bot (a Regibox pode estar a bloquear servidores)' : '');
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

function loginFormFlags(html) {
  const $ = cheerio.load(html || '');
  return {
    csrf: $('input[name="csrf_token"]').length > 0,
    email: $('input[name^="login"]').filter((_, el) => $(el).attr('name') !== 'login').length > 0,
    password: $('input[type="password"]').length > 0
  };
}

async function doLogin() {
  const email = process.env.REGIBOX_EMAIL, password = process.env.REGIBOX_PASSWORD;
  if (!email || !password) throw new Error('REGIBOX_EMAIL / REGIBOX_PASSWORD não estão configurados no Vercel.');

  const jar = {};
  // 1) index.php é só uma "casca" (Framework7): serve para a sessão/cookies.
  const p0 = await rfetch(loginPage(), jar, { headers: NAV_HEADERS });
  if (p0.res.status >= 400) throw new Error(`Página de login da Regibox devolveu erro. Diagnóstico: ${describePage(p0.res, p0.text, p0.finalUrl, p0.hops)}`);

  // 2) O formulário (csrf_token, acs, nomes dos campos) é carregado por JavaScript a partir de login.php.
  const p1 = await rfetch(loginFormUrl(), jar, {
    headers: { Accept: '*/*', Referer: loginPage(), 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'same-origin' }
  });
  let form = p1.res.status < 400 ? parseLoginForm(p1.text) : null;
  if (!form) form = parseLoginForm(p0.text); // por segurança, caso o formulário volte a vir na página principal
  if (!form) {
    const f = loginFormFlags(p1.text);
    throw new Error(`Não encontrei o formulário de login. Diagnóstico (login.php): ${describePage(p1.res, p1.text, p1.finalUrl, p1.hops)} · campos: csrf=${f.csrf} email=${f.email} password=${f.password} · página principal: HTTP ${p0.res.status}, ${(p0.text || '').length} bytes`);
  }

  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form.fields)) body.set(k, v);
  body.set(form.loginName, email);
  body.set(form.passName, password);

  const p2 = await rfetch(loginPost(), jar, {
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
  const loginResp = clean(p2.text).slice(0, 150); // resposta do login (JSON curto, sem dados pessoais)
  if (p2.res.status >= 400) throw new Error(`Login recusado pela Regibox. Diagnóstico: ${describePage(p2.res, p2.text, p2.finalUrl, p2.hops)}`);
  // Resposta de sucesso conhecida: {"action":"verifica_acesso_fun","id":"178",...}
  // O formato de erro (password errada) não foi capturado — a confirmação real é a verificação a seguir.

  const p3 = await rfetch(`${BASE}/php8/app3/pages/home.php`, jar, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  if (looksLoggedOut(p3.res, p3.text, 200) || !OK_HOME.test(p3.text || '')) {
    throw new Error(`Login falhou: confirma REGIBOX_EMAIL e REGIBOX_PASSWORD no Vercel. Diagnóstico: resposta do login: ${loginResp || '(vazia)'} · página inicial: ${describePage(p3.res, p3.text, p3.finalUrl, p3.hops)}`);
  }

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

// GET autenticado com 1 tentativa extra (login novo) se a sessão tiver expirado.
// valid: expressão que a página tem de conter para ser considerada válida.
async function authedGet(path, state, { minLen = 0, valid = null } = {}) {
  const url = `${BASE}/php8/app3/${path}`;
  const hdr = { headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: `${BASE}/php8/app3/pages/app.php` } };
  const bad = (res, text) => looksLoggedOut(res, text, minLen) || (valid && !valid.test(text || ''));
  let { res, text, finalUrl, hops } = await rfetch(url, state.jar, hdr);
  if (bad(res, text) && !state.fresh) {
    state.jar = await doLogin(); state.fresh = true;
    ({ res, text, finalUrl, hops } = await rfetch(url, state.jar, hdr));
  }
  if (bad(res, text)) {
    throw new Error(`A Regibox não devolveu a página esperada (sessão não iniciada?). Diagnóstico: ${describePage(res, text, finalUrl, hops)}`);
  }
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


// A página das aulas traz embebidos os "pontinhos" do calendário (as aulas MARCADAS do utilizador):
//   const rawEvents = [{ date: '2026-10-20', color: '#25c93a' }, ...];
// Devolve [{ data: 'AAAA-MM-DD', cor: '#......' }] sem repetidos, por ordem de data.
export function parseAulasCalendario(html) {
  const m = (html || '').match(/const rawEvents\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (!m) return null;
  const vistos = new Map();
  for (const e of m[1].matchAll(/date:\s*['"](\d{4}-\d{2}-\d{2})['"]\s*,\s*color:\s*['"](#[0-9a-fA-F]{3,8})['"]/g)) {
    if (!vistos.has(e[1])) vistos.set(e[1], e[2]);
  }
  return [...vistos.entries()].map(([data, cor]) => ({ data, cor })).sort((a, b) => a.data.localeCompare(b.data));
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
      const html = await authedGet(`pages/classes/classes_list.php?date=${lisbonDate(off)}&type=1&plano=0&box=`, state, { valid: OK_CLASS });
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
      const html = await authedGet(`pages/cross/load_wod_dia.php?date=${date}&src=home`, state, { valid: OK_WOD });
      return res.status(200).json({ ok: true, date, ...parseWod(html) });
    }

    if (action === 'marcacoes') {
      const state = await getSession();
      const home = await authedGet('pages/home.php', state, { minLen: 200, valid: OK_HOME });
      const { marcacoes } = parseMarcacoes(home);
      const creditos = await creditosRestantes(state);
      return res.status(200).json({ ok: true, marcacoes, creditos });
    }

    if (action === 'aulas') {
      const state = await getSession();
      const html = await authedGet('pages/classes/classes_services.php', state, { minLen: 500, valid: OK_CAL });
      const aulas = parseAulasCalendario(html);
      if (!aulas) throw new Error('Não consegui ler o calendário de aulas (a Regibox pode ter mudado a página).');
      return res.status(200).json({ ok: true, aulas, primeira: aulas[0]?.data || null, ultima: aulas[aulas.length - 1]?.data || null });
    }

    return res.status(400).json({ error: 'Action inválida. Usa: wod, marcacoes ou aulas.' });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Erro ao contactar a Regibox.' });
  }
}
