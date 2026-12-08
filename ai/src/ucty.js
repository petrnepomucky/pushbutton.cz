// Účty s kredity pro ostatní uživatele (správce dál používá APP_HESLO).
// 1 kredit = 1 dotaz. Nový účet čeká na schválení správcem – e-mailem (odkaz Schválit) nebo v Nastavení aplikace.

const KREDITY_START = 5;
const RELACE_DNI = 90;
const MAX_CEKAJICICH = 50;
const MAX_REGISTRACI_IP = 3; // za 24 h

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const nahodne = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (t) => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function json(data, status = 200, hlavicky = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...hlavicky } });
}

async function hashHesla(heslo, sul) {
  const klic = await crypto.subtle.importKey('raw', enc.encode(heslo), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(sul), iterations: 100000 }, klic, 256));
}
function stejne(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
// Podpis schvalovacího odkazu v e-mailu (klíčem je APP_HESLO, odkaz nejde podvrhnout)
async function podpis(env, id) {
  const k = await crypto.subtle.importKey('raw', enc.encode('ucty:' + (env.APP_HESLO || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(id))).slice(0, 40);
}

let schemaHotovo = false;
async function schema(env) {
  if (schemaHotovo) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS ucty (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, jmeno TEXT, heslo TEXT NOT NULL, sul TEXT NOT NULL, poznamka TEXT,
      stav TEXT NOT NULL DEFAULT 'ceka', kredity INTEGER NOT NULL DEFAULT 0, pouzito INTEGER NOT NULL DEFAULT 0,
      vytvoreno INTEGER NOT NULL, schvaleno INTEGER, posledni INTEGER, ip TEXT)`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS relace (token TEXT PRIMARY KEY, ucet TEXT NOT NULL, vyprsi INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS relace_ucet ON relace (ucet)'),
  ]);
  schemaHotovo = true;
}

// Účty bez omezení (vedení apod.): proměnná NEOMEZENE_UCTY ve wrangler.jsonc – e-maily oddělené čárkou.
// Po schválení správcem nemají kredity ani omezení účtu (model Přesný, delší odpovědi, víc hledání).
export const jeNeomezeny = (env, u) => !!u?.email && String(env?.NEOMEZENE_UCTY || '').toLowerCase().split(/[\s,;]+/).filter(Boolean).includes(String(u.email).toLowerCase());
const verejny = (u, env) => u && { id: u.id, jmeno: u.jmeno, email: u.email, stav: u.stav, kredity: u.kredity, pouzito: u.pouzito, ...(jeNeomezeny(env, u) ? { neomezeny: true } : {}) };

async function novaRelace(env, ucet) {
  const token = nahodne(32);
  await env.DB.prepare('INSERT INTO relace (token, ucet, vyprsi) VALUES (?, ?, ?)').bind(await sha(token), ucet, Date.now() + RELACE_DNI * 864e5).run();
  return token;
}

// Účet podle hlavičky x-token (nebo null)
export async function ucetZTokenu(req, env) {
  const t = req.headers.get('x-token');
  if (!t || !env.DB || t.length > 100) return null;
  await schema(env);
  return env.DB.prepare('SELECT u.* FROM relace r JOIN ucty u ON u.id = r.ucet WHERE r.token = ? AND r.vyprsi > ?').bind(await sha(t), Date.now()).first();
}

// Odečte 1 kredit; vrací zbývající počet, nebo null když nejde (došly / účet není aktivní)
export async function odectiKredit(env, id, n = 1) {
  const r = await env.DB.prepare("UPDATE ucty SET kredity = kredity - ?1, pouzito = pouzito + 1, posledni = ?2 WHERE id = ?3 AND stav = 'aktivni' AND kredity >= ?1 RETURNING kredity").bind(n, Date.now(), id).first();
  return r ? r.kredity : null;
}
export async function vratKredit(env, id, n = 1) {
  await env.DB.prepare('UPDATE ucty SET kredity = kredity + ?, pouzito = MAX(pouzito - 1, 0) WHERE id = ?').bind(n, id).run();
}

async function upozorniSpravce(env, u, zaklad) {
  if (!env.POSTA) return;
  const k = await podpis(env, u.id);
  const odkaz = `${zaklad}/api/ucet/rozhodni?id=${u.id}&k=${k}`;
  const text = `Nový účet v PushButtON čeká na schválení.\n\nJméno: ${u.jmeno}\nE-mail: ${u.email}\nPoznámka: ${u.poznamka || '—'}\n\nSchválit nebo zamítnout: ${odkaz}\n\nPo schválení dostane ${KREDITY_START} kreditů. Kredity dobijete v Nastavení aplikace → Účty.`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;color:#1c1c1a;max-width:480px">
    <p style="margin:0 0 14px"><b>Nový účet čeká na schválení</b></p>
    <table style="border-collapse:collapse;margin:0 0 18px;font-size:14px">
      <tr><td style="padding:3px 14px 3px 0;color:#77756e">Jméno</td><td>${esc(u.jmeno)}</td></tr>
      <tr><td style="padding:3px 14px 3px 0;color:#77756e">E-mail</td><td>${esc(u.email)}</td></tr>
      <tr><td style="padding:3px 14px 3px 0;color:#77756e;vertical-align:top">Poznámka</td><td>${esc(u.poznamka || '—')}</td></tr>
    </table>
    <a href="${esc(odkaz)}" style="display:inline-block;background:#1c1c1a;color:#fff;text-decoration:none;padding:11px 22px;border-radius:10px;font-weight:600">Otevřít a schválit</a>
    <p style="margin:18px 0 0;font-size:12.5px;color:#77756e">Po schválení dostane ${KREDITY_START} kreditů (1 kredit = 1 dotaz).</p></div>`;
  await env.POSTA.send({
    to: env.ADMIN_EMAIL,
    from: { email: env.ODESILATEL || 'ucty@posta.pushbutton.cz', name: 'PushButtON' },
    subject: `Nový účet: ${u.jmeno} (${u.email})`,
    text, html,
  });
}

function stranka(nadpis, obsah) {
  return new Response(`<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(nadpis)} – PushButtON</title>
<style>body{margin:0;font:16px/1.5 -apple-system,"Segoe UI",Inter,Arial,sans-serif;color:#1c1c1a;background:#f6f5f1;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
.k{background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.08);padding:28px;max-width:420px;width:100%}h1{font-size:20px;margin:0 0 14px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0 0 20px;font-size:15px}dt{color:#77756e}dd{margin:0;word-break:break-word}
.t{display:flex;gap:10px;flex-wrap:wrap}button{font:inherit;font-weight:600;border:0;border-radius:10px;padding:12px 20px;cursor:pointer}
.ano{background:#1c1c1a;color:#fff;flex:1}.ne{background:#ecebe6;color:#1c1c1a}p{margin:0 0 10px;color:#4a4944}</style></head>
<body><div class="k">${obsah}</div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

async function zmenStav(env, id, akce, pocet) {
  const u = await env.DB.prepare('SELECT * FROM ucty WHERE id = ?').bind(id).first();
  if (!u) return null;
  const ted = Date.now();
  if (akce === 'schvalit') await env.DB.prepare("UPDATE ucty SET stav = 'aktivni', schvaleno = COALESCE(schvaleno, ?), kredity = CASE WHEN schvaleno IS NULL THEN ? ELSE kredity END WHERE id = ?").bind(ted, KREDITY_START, id).run();
  else if (akce === 'zamitnout' || akce === 'blokovat') await env.DB.prepare("UPDATE ucty SET stav = ? WHERE id = ?").bind(akce === 'zamitnout' ? 'zamitnuto' : 'blokovano', id).run();
  else if (akce === 'kredity') await env.DB.prepare('UPDATE ucty SET kredity = MAX(kredity + ?, 0) WHERE id = ?').bind(Math.max(-1000, Math.min(1000, Math.round(Number(pocet) || 0))), id).run();
  else if (akce === 'smazat') await env.DB.batch([env.DB.prepare('DELETE FROM relace WHERE ucet = ?').bind(id), env.DB.prepare('DELETE FROM ucty WHERE id = ?').bind(id)]);
  else return null;
  return akce === 'smazat' ? { id } : env.DB.prepare('SELECT * FROM ucty WHERE id = ?').bind(id).first();
}

// Obsluha /api/ucet/* a /api/admin/ucty. Vrací Response, nebo null, když adresa nepatří sem.
export async function obsluzUcty(req, env, ctx, { jeSpravce }) {
  const url = new URL(req.url), p = url.pathname;
  if (!p.startsWith('/api/ucet') && p !== '/api/admin/ucty') return null;
  if (!env.DB) return json({ chyba: 'Chybí databáze D1 (binding DB).' }, 500);
  await schema(env);
  const ted = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || '';

  if (p === '/api/ucet/registrace' && req.method === 'POST') {
    let v; try { v = await req.json(); } catch { return json({ chyba: 'Neplatný požadavek.' }, 400); }
    const jmeno = String(v.jmeno || '').trim().slice(0, 80);
    const email = String(v.email || '').trim().toLowerCase().slice(0, 120);
    const heslo = String(v.heslo || '');
    const poznamka = String(v.poznamka || '').trim().slice(0, 500);
    if (jmeno.length < 2) return json({ chyba: 'Vyplňte jméno.' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ chyba: 'Zadejte platný e-mail.' }, 400);
    if (heslo.length < 8) return json({ chyba: 'Heslo musí mít aspoň 8 znaků.' }, 400);
    const { n: zIp } = await env.DB.prepare('SELECT COUNT(*) AS n FROM ucty WHERE ip = ? AND vytvoreno > ?').bind(ip, ted - 864e5).first();
    if (zIp >= MAX_REGISTRACI_IP) return json({ chyba: 'Z této sítě už dnes vzniklo několik účtů. Zkuste to zítra.' }, 429);
    const { n: ceka } = await env.DB.prepare("SELECT COUNT(*) AS n FROM ucty WHERE stav = 'ceka'").first();
    if (ceka >= MAX_CEKAJICICH) return json({ chyba: 'Právě čeká na schválení příliš mnoho účtů. Zkuste to později.' }, 429);
    if (await env.DB.prepare('SELECT 1 FROM ucty WHERE email = ?').bind(email).first()) return json({ chyba: 'Účet s tímto e-mailem už existuje – přihlaste se.' }, 409);
    const sul = nahodne(16);
    const u = { id: nahodne(12), email, jmeno, poznamka, stav: 'ceka', kredity: 0, pouzito: 0 };
    await env.DB.prepare('INSERT INTO ucty (id, email, jmeno, heslo, sul, poznamka, stav, kredity, vytvoreno, ip) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
      .bind(u.id, email, jmeno, await hashHesla(heslo, sul), sul, poznamka, 'ceka', ted, ip).run();
    const token = await novaRelace(env, u.id);
    const zaklad = env.ZAKLAD_URL || url.origin;
    ctx.waitUntil(upozorniSpravce(env, u, zaklad).catch((e) => console.error('E-mail správci se neodeslal:', e?.message || e)));
    return json({ token, ucet: verejny(u, env) });
  }

  if (p === '/api/ucet/prihlaseni' && req.method === 'POST') {
    let v; try { v = await req.json(); } catch { return json({ chyba: 'Neplatný požadavek.' }, 400); }
    const email = String(v.email || '').trim().toLowerCase();
    const u = await env.DB.prepare('SELECT * FROM ucty WHERE email = ?').bind(email).first();
    const ok = u && stejne(await hashHesla(String(v.heslo || ''), u.sul), u.heslo);
    if (!ok) { await new Promise((r) => setTimeout(r, 800)); return json({ chyba: 'Nesprávný e-mail nebo heslo.' }, 401); }
    if (u.stav === 'zamitnuto' || u.stav === 'blokovano') return json({ chyba: 'Tento účet není povolený.' }, 403);
    return json({ token: await novaRelace(env, u.id), ucet: verejny(u, env) });
  }

  if (p === '/api/ucet' && req.method === 'GET') {
    const u = await ucetZTokenu(req, env);
    if (!u) return json({ chyba: 'Přihlášení vypršelo.' }, 401);
    return json({ ucet: verejny(u, env) });
  }

  if (p === '/api/ucet/odhlaseni' && req.method === 'POST') {
    const t = req.headers.get('x-token');
    if (t) await env.DB.prepare('DELETE FROM relace WHERE token = ?').bind(await sha(t)).run();
    return json({ ok: true });
  }

  // Schvalovací stránka z e-mailu. GET jen zobrazí, změnu dělá až tlačítko (POST) – náhledy odkazů v poště nic neschválí.
  if (p === '/api/ucet/rozhodni') {
    const id = url.searchParams.get('id') || '', k = url.searchParams.get('k') || '';
    if (!env.APP_HESLO || !stejne(k, await podpis(env, id))) return stranka('Neplatný odkaz', '<h1>Neplatný odkaz</h1><p>Odkaz je poškozený nebo neplatný.</p>');
    let u = await env.DB.prepare('SELECT * FROM ucty WHERE id = ?').bind(id).first();
    if (!u) return stranka('Účet neexistuje', '<h1>Účet neexistuje</h1><p>Mezitím byl nejspíš smazán.</p>');
    let hlaska = '';
    if (req.method === 'POST') {
      const f = await req.formData().catch(() => null);
      const akce = f?.get('akce');
      if (['schvalit', 'zamitnout'].includes(akce)) { u = await zmenStav(env, id, akce); hlaska = akce === 'schvalit' ? `<p><b>Schváleno.</b> Účet má ${u.kredity} kreditů a může hned začít.</p>` : '<p><b>Zamítnuto.</b></p>'; }
    }
    const STAV = { ceka: 'čeká na schválení', aktivni: 'aktivní', zamitnuto: 'zamítnutý', blokovano: 'zablokovaný' };
    const tl = u.stav === 'ceka'
      ? '<form method="post" class="t"><button class="ano" name="akce" value="schvalit">Schválit</button><button class="ne" name="akce" value="zamitnout">Zamítnout</button></form>'
      : u.stav === 'zamitnuto' ? '<form method="post" class="t"><button class="ano" name="akce" value="schvalit">Přesto schválit</button></form>' : '';
    return stranka('Účet ' + u.jmeno, `<h1>${u.stav === 'ceka' ? 'Nový účet' : 'Účet'}</h1>${hlaska}
      <dl><dt>Jméno</dt><dd>${esc(u.jmeno)}</dd><dt>E-mail</dt><dd>${esc(u.email)}</dd><dt>Poznámka</dt><dd>${esc(u.poznamka || '—')}</dd>
      <dt>Stav</dt><dd>${STAV[u.stav] || esc(u.stav)}</dd><dt>Kredity</dt><dd>${u.kredity} (použito ${u.pouzito})</dd></dl>${tl}
      <p style="margin-top:16px;font-size:13px;color:#77756e">Kredity dobijete v aplikaci: Nastavení → Účty.</p>`);
  }

  // Správa účtů v aplikaci (jen správce s heslem)
  if (p === '/api/admin/ucty') {
    if (!(await jeSpravce())) return json({ chyba: 'Nesprávné heslo.' }, 401);
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare("SELECT id, email, jmeno, poznamka, stav, kredity, pouzito, vytvoreno, posledni FROM ucty ORDER BY CASE stav WHEN 'ceka' THEN 0 WHEN 'aktivni' THEN 1 ELSE 2 END, vytvoreno DESC LIMIT 500").all();
      return json({ ucty: results, posta: !!env.POSTA });
    }
    if (req.method === 'POST') {
      let v; try { v = await req.json(); } catch { return json({ chyba: 'Neplatný požadavek.' }, 400); }
      const u = await zmenStav(env, String(v.id || ''), v.akce, v.pocet);
      return u ? json({ ok: true }) : json({ chyba: 'Účet nebo akce neexistuje.' }, 400);
    }
    return json({ chyba: 'Nepodporovaná metoda.' }, 405);
  }

  return json({ chyba: 'Neznámá adresa.' }, 404);
}
