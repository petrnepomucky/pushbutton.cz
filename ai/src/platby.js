// PushButtON – dokoupení kreditů QR platbou (převodem na účet, bez platební brány a poplatků)
//
// Postup: uživatel v Nastavení vybere balíček → vznikne objednávka s vlastním variabilním symbolem a QR platbou →
// po zaplacení klikne „Zaplatil(a) jsem“ → správci přijde e-mail s odkazem → správce po kontrole platby na účtu
// kredity připíše jedním tlačítkem (v e-mailu nebo v Nastavení → Účty).
//
// Nastavení ve wrangler.jsonc → vars:
//   PLATBA_UCET   … číslo účtu pro platby (např. 2800121635/2010)
//   CENA_KREDITU  … cena 1 kreditu v Kč (zatím jen náklady na Claude API, bez zisku)

const BALICKY = [25, 50, 100, 250];
const MAX_CEKAJICICH = 3; // nezaplacených objednávek na účet
const VS_START = 100001;

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const nahodne = (n = 10) => hex(crypto.getRandomValues(new Uint8Array(n)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const kc = (n) => n.toLocaleString('cs-CZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' Kč';

export const cenaKreditu = (env) => Math.max(0.1, Number(env.CENA_KREDITU) || 2);

// České číslo účtu (předčíslí-číslo/banka) → IBAN
export function iban(cislo) {
  const m = String(cislo || '').replace(/\s/g, '').match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
  if (!m) return null;
  const bban = m[3] + (m[1] || '').padStart(6, '0') + m[2].padStart(10, '0');
  const cislice = (bban + 'CZ00').replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let zb = 0; for (const c of cislice) zb = (zb * 10 + +c) % 97;
  return 'CZ' + String(98 - zb).padStart(2, '0') + bban;
}

// QR Platba (formát SPAYD, Česká bankovní asociace)
function spayd(ib, castka, vs, zprava) {
  return `SPD*1.0*ACC:${ib}*AM:${castka.toFixed(2)}*CC:CZK*X-VS:${vs}*MSG:${zprava.replace(/\*/g, '').slice(0, 60)}`;
}

async function podpis(env, id) {
  const k = await crypto.subtle.importKey('raw', enc.encode('platby:' + (env.APP_HESLO || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(id))).slice(0, 40);
}
function stejne(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

let schemaHotovo = false;
async function schema(env) {
  if (schemaHotovo) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS objednavky (id TEXT PRIMARY KEY, vs INTEGER NOT NULL UNIQUE, ucet TEXT NOT NULL, kredity INTEGER NOT NULL,
      castka REAL NOT NULL, stav TEXT NOT NULL DEFAULT 'ceka', vytvoreno INTEGER NOT NULL, nahlaseno INTEGER, vyrizeno INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS objednavky_ucet ON objednavky (ucet)'),
  ]);
  schemaHotovo = true;
}

function platebniUdaje(env, o) {
  const cislo = env.PLATBA_UCET || '';
  const ib = iban(cislo);
  const zprava = `PushButtON kredity ${o.kredity}`;
  return { ucet: cislo, iban: ib, castka: o.castka, vs: o.vs, zprava, qr: ib ? spayd(ib, o.castka, o.vs, zprava) : null };
}
const verejna = (env, o) => ({ id: o.id, kredity: o.kredity, castka: o.castka, stav: o.stav, vytvoreno: o.vytvoreno, nahlaseno: o.nahlaseno || null, vyrizeno: o.vyrizeno || null, platba: o.stav === 'ceka' ? platebniUdaje(env, o) : null });

// Připíše kredity – jen jednou (objednávka musí být ve stavu „ceka“)
async function pripis(env, id) {
  const o = await env.DB.prepare("UPDATE objednavky SET stav = 'zaplaceno', vyrizeno = ? WHERE id = ? AND stav = 'ceka' RETURNING *").bind(Date.now(), id).first();
  if (!o) return null;
  await env.DB.prepare('UPDATE ucty SET kredity = kredity + ? WHERE id = ?').bind(o.kredity, o.ucet).run();
  return o;
}
async function zrus(env, id, ucet) {
  const q = ucet
    ? env.DB.prepare("UPDATE objednavky SET stav = 'zruseno', vyrizeno = ? WHERE id = ? AND ucet = ? AND stav = 'ceka' AND nahlaseno IS NULL RETURNING id").bind(Date.now(), id, ucet)
    : env.DB.prepare("UPDATE objednavky SET stav = 'zruseno', vyrizeno = ? WHERE id = ? AND stav = 'ceka' RETURNING id").bind(Date.now(), id);
  return q.first();
}

async function upozorniSpravce(env, o, u, zaklad) {
  if (!env.POSTA) return;
  const odkaz = `${zaklad}/api/ucet/platba?id=${o.id}&k=${await podpis(env, o.id)}`;
  const radky = [['Účet', `${u.jmeno} (${u.email})`], ['Kredity', String(o.kredity)], ['Částka', kc(o.castka)], ['Variabilní symbol', String(o.vs)]];
  await env.POSTA.send({
    to: env.ADMIN_EMAIL,
    from: { email: env.ODESILATEL || 'ucty@posta.pushbutton.cz', name: 'PushButtON' },
    subject: `Platba za kredity: ${kc(o.castka)}, VS ${o.vs} (${u.jmeno})`,
    text: `Uživatel oznámil zaplacení kreditů.\n\n${radky.map(([a, b]) => `${a}: ${b}`).join('\n')}\n\nAž platba dorazí na účet ${env.PLATBA_UCET || ''}, připište kredity: ${odkaz}`,
    html: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;color:#1c1c1a;max-width:480px">
      <p style="margin:0 0 14px"><b>Uživatel oznámil zaplacení kreditů</b></p>
      <table style="border-collapse:collapse;margin:0 0 18px;font-size:14px">${radky.map(([a, b]) => `<tr><td style="padding:3px 14px 3px 0;color:#77756e">${a}</td><td>${esc(b)}</td></tr>`).join('')}</table>
      <a href="${esc(odkaz)}" style="display:inline-block;background:#1c1c1a;color:#fff;text-decoration:none;padding:11px 22px;border-radius:10px;font-weight:600">Otevřít a připsat kredity</a>
      <p style="margin:18px 0 0;font-size:12.5px;color:#77756e">Kredity připište až po kontrole, že platba s tímto VS dorazila na účet ${esc(env.PLATBA_UCET || '')}.</p></div>`,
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

const STAV = { ceka: 'čeká na platbu', zaplaceno: 'zaplaceno, kredity připsány', zruseno: 'zrušeno' };

// /api/ucet/kredity*, /api/ucet/platba, /api/admin/objednavky. Vrací Response, nebo null.
export async function obsluzPlatby(req, env, ctx, { jeSpravce, ucetZTokenu }) {
  const url = new URL(req.url), p = url.pathname;
  if (!p.startsWith('/api/ucet/kredity') && p !== '/api/ucet/platba' && p !== '/api/admin/objednavky') return null;
  if (!env.DB) return json({ chyba: 'Chybí databáze D1 (binding DB).' }, 500);
  await schema(env);
  const cena = cenaKreditu(env);

  // ── uživatel s účtem ──
  if (p.startsWith('/api/ucet/kredity')) {
    const u = await ucetZTokenu(req, env);
    if (!u) return json({ chyba: 'Přihlaste se.' }, 401);
    if (u.stav !== 'aktivni') return json({ chyba: 'Kredity lze dokoupit až po schválení účtu.' }, 403);
    const moje = async () => (await env.DB.prepare('SELECT * FROM objednavky WHERE ucet = ? ORDER BY vytvoreno DESC LIMIT 10').bind(u.id).all()).results.map((o) => verejna(env, o));

    if (p === '/api/ucet/kredity' && req.method === 'GET') {
      return json({ cena, balicky: BALICKY.map((k) => ({ kredity: k, castka: Math.round(k * cena * 100) / 100 })), zapnuto: !!iban(env.PLATBA_UCET), kredity: u.kredity, objednavky: await moje() });
    }
    let v = {}; try { v = await req.json(); } catch {}
    if (p === '/api/ucet/kredity' && req.method === 'POST') {
      if (!iban(env.PLATBA_UCET)) return json({ chyba: 'Platby zatím nejsou nastavené.' }, 503);
      const kredity = Math.round(Number(v.kredity));
      if (!BALICKY.includes(kredity)) return json({ chyba: 'Neplatný balíček.' }, 400);
      const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM objednavky WHERE ucet = ? AND stav = 'ceka'").bind(u.id).first();
      if (n >= MAX_CEKAJICICH) return json({ chyba: 'Máte už několik nezaplacených objednávek. Zaplaťte nebo zrušte některou z nich.' }, 429);
      const o = { id: nahodne(10), ucet: u.id, kredity, castka: Math.round(kredity * cena * 100) / 100, vytvoreno: Date.now() };
      for (let pokus = 0; pokus < 5; pokus++) {
        const { m } = await env.DB.prepare('SELECT MAX(vs) AS m FROM objednavky').first();
        o.vs = Math.max(VS_START, (m || 0) + 1);
        try {
          await env.DB.prepare("INSERT INTO objednavky (id, vs, ucet, kredity, castka, stav, vytvoreno) VALUES (?, ?, ?, ?, ?, 'ceka', ?)").bind(o.id, o.vs, o.ucet, o.kredity, o.castka, o.vytvoreno).run();
          return json({ objednavka: verejna(env, { ...o, stav: 'ceka' }), objednavky: await moje() });
        } catch (e) { if (!/UNIQUE/i.test(String(e?.message))) throw e; }
      }
      return json({ chyba: 'Objednávku se nepodařilo založit, zkuste to znovu.' }, 500);
    }
    if (p === '/api/ucet/kredity/zaplaceno' && req.method === 'POST') {
      const o = await env.DB.prepare("UPDATE objednavky SET nahlaseno = ? WHERE id = ? AND ucet = ? AND stav = 'ceka' AND nahlaseno IS NULL RETURNING *").bind(Date.now(), String(v.id || ''), u.id).first();
      if (o) ctx.waitUntil(upozorniSpravce(env, o, u, env.ZAKLAD_URL || url.origin).catch((e) => console.error('E-mail o platbě se neodeslal:', e?.message || e)));
      return json({ ok: !!o, objednavky: await moje() });
    }
    if (p === '/api/ucet/kredity/zrusit' && req.method === 'POST') {
      const o = await zrus(env, String(v.id || ''), u.id);
      return o ? json({ ok: true, objednavky: await moje() }) : json({ chyba: 'Objednávku už nejde zrušit.' }, 400);
    }
    return json({ chyba: 'Nepodporovaná adresa nebo metoda.' }, 405);
  }

  // ── stránka z e-mailu správci (GET zobrazí, změnu dělá až tlačítko) ──
  if (p === '/api/ucet/platba') {
    const id = url.searchParams.get('id') || '', k = url.searchParams.get('k') || '';
    if (!env.APP_HESLO || !stejne(k, await podpis(env, id))) return stranka('Neplatný odkaz', '<h1>Neplatný odkaz</h1><p>Odkaz je poškozený nebo neplatný.</p>');
    let hlaska = '';
    if (req.method === 'POST') {
      const f = await req.formData().catch(() => null);
      const akce = f?.get('akce');
      if (akce === 'pripsat') hlaska = (await pripis(env, id)) ? '<p><b>Kredity připsány.</b></p>' : '<p>Objednávka už byla vyřízená.</p>';
      if (akce === 'zrusit') hlaska = (await zrus(env, id)) ? '<p><b>Objednávka zrušena.</b></p>' : '<p>Objednávka už byla vyřízená.</p>';
    }
    const o = await env.DB.prepare('SELECT o.*, u.jmeno, u.email, u.kredity AS zustatek FROM objednavky o LEFT JOIN ucty u ON u.id = o.ucet WHERE o.id = ?').bind(id).first();
    if (!o) return stranka('Objednávka neexistuje', '<h1>Objednávka neexistuje</h1>');
    const tl = o.stav === 'ceka' ? '<form method="post" class="t"><button class="ano" name="akce" value="pripsat">Platba přišla – připsat</button><button class="ne" name="akce" value="zrusit">Zrušit</button></form>' : '';
    return stranka('Platba VS ' + o.vs, `<h1>Platba za kredity</h1>${hlaska}
      <dl><dt>Účet</dt><dd>${esc(o.jmeno || '—')} · ${esc(o.email || '')}</dd><dt>Kredity</dt><dd>${o.kredity}</dd><dt>Částka</dt><dd>${kc(o.castka)}</dd>
      <dt>Variabilní symbol</dt><dd>${o.vs}</dd><dt>Stav</dt><dd>${STAV[o.stav] || esc(o.stav)}</dd><dt>Zůstatek účtu</dt><dd>${o.zustatek ?? '—'} kreditů</dd></dl>${tl}
      <p style="margin-top:16px;font-size:13px;color:#77756e">Připisujte až po kontrole, že platba s tímto VS dorazila na účet ${esc(env.PLATBA_UCET || '')}.</p>`);
  }

  // ── správce v aplikaci ──
  if (p === '/api/admin/objednavky') {
    if (!(await jeSpravce())) return json({ chyba: 'Nesprávné heslo.' }, 401);
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT o.id, o.vs, o.kredity, o.castka, o.stav, o.vytvoreno, o.nahlaseno, o.vyrizeno, u.jmeno, u.email FROM objednavky o
        LEFT JOIN ucty u ON u.id = o.ucet ORDER BY CASE o.stav WHEN 'ceka' THEN 0 ELSE 1 END, o.nahlaseno IS NULL, o.vytvoreno DESC LIMIT 100`).all();
      return json({ objednavky: results, cena, ucet: env.PLATBA_UCET || '' });
    }
    if (req.method === 'POST') {
      let v = {}; try { v = await req.json(); } catch {}
      const id = String(v.id || '');
      const o = v.akce === 'pripsat' ? await pripis(env, id) : v.akce === 'zrusit' ? await zrus(env, id) : null;
      return o ? json({ ok: true }) : json({ chyba: 'Objednávka už byla vyřízená nebo neexistuje.' }, 400);
    }
    return json({ chyba: 'Nepodporovaná metoda.' }, 405);
  }
  return null;
}
