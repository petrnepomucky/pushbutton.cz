// Agenti, zdroje informací a vzorové dokumenty (spravuje správce na /admin).
// Agent = vlastní pokyny + vybrané zdroje + vybrané vzory dokumentů. Podklady vkládá do dotazu server,
// takže je uživatelé s účtem nevidí ani nestahují (kromě vzoru .docx, který potřebují pro export do Wordu).

import { vycistiNastroje, indexujZdroj, smazIndex } from './nastroje.js';

const CAST = 1_000_000;                 // velikost jednoho kusu dat v D1 (znaky)
const MAX_ZDROJ = 22 * 1024 * 1024;     // max. velikost obsahu jednoho zdroje (base64 / text)
const MAX_PODKLADY = 24 * 1024 * 1024;  // max. podklady jednoho agenta v jednom dotazu (Claude API bere 32 MB)
const MODELY = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const noveId = () => Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(36)).join('').slice(0, 7);
const str = (v, max) => String(v ?? '').trim().slice(0, max);

let schemaHotovo = false;
async function schema(env) {
  if (schemaHotovo) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS agenti (id TEXT PRIMARY KEY, data TEXT NOT NULL, poradi INTEGER NOT NULL DEFAULT 0, upraveno INTEGER NOT NULL)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS zdroje (id TEXT PRIMARY KEY, druh TEXT NOT NULL, nazev TEXT NOT NULL, popis TEXT, typ TEXT NOT NULL, mime TEXT,
      velikost INTEGER NOT NULL DEFAULT 0, znaku INTEGER NOT NULL DEFAULT 0, url TEXT, casti INTEGER NOT NULL DEFAULT 0, textu INTEGER NOT NULL DEFAULT 0,
      meta TEXT, vytvoreno INTEGER NOT NULL, upraveno INTEGER NOT NULL)`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS zdroje_data (id TEXT NOT NULL, i INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, i))'),
  ]);
  schemaHotovo = true;
}

// ───────── uložení a čtení obsahu po kusech ─────────
function prikazyObsahu(env, klic, obsah) {
  const p = [env.DB.prepare('DELETE FROM zdroje_data WHERE id = ?').bind(klic)];
  let n = 0;
  for (let i = 0; i < obsah.length; i += CAST) p.push(env.DB.prepare('INSERT INTO zdroje_data (id, i, data) VALUES (?, ?, ?)').bind(klic, n++, obsah.slice(i, i + CAST)));
  return { prikazy: p, casti: n };
}
async function nactiObsah(env, klic) {
  const { results } = await env.DB.prepare('SELECT data FROM zdroje_data WHERE id = ? ORDER BY i').bind(klic).all();
  return results.map((r) => r.data).join('');
}

// ───────── načtení webové stránky jako text ─────────
function htmlNaText(html) {
  const titul = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  let t = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|iframe|form)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr|section|article|table|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ').replace(/<h([1-6])[^>]*>/gi, (_, n) => '\n' + '#'.repeat(+n) + ' ')
    .replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, ' ');
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  t = t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ent[e.toLowerCase()] ?? m));
  t = t.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter((l, i, a) => l || (a[i - 1] && a[i - 1].trim())).join('\n').trim();
  return { titul: titul.replace(/\s+/g, ' ').trim(), text: t };
}
async function stahniUrl(url) {
  let u; try { u = new URL(url); } catch { throw new Error('Neplatná adresa.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Adresa musí začínat http:// nebo https://');
  const r = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (PushButtON; +https://ai.pushbutton.cz)', accept: 'text/html,text/plain,application/pdf;q=0.9,*/*;q=0.5' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`Stránka vrátila chybu ${r.status}.`);
  const typ = (r.headers.get('content-type') || '').toLowerCase();
  if (typ.includes('application/pdf')) {
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > 16 * 1024 * 1024) throw new Error('PDF je větší než 16 MB.');
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { typ: 'pdf', mime: 'application/pdf', obsah: btoa(s), titul: decodeURIComponent(u.pathname.split('/').pop() || u.hostname) };
  }
  const html = await r.text();
  if (typ.includes('html') || /<html|<body/i.test(html.slice(0, 2000))) {
    const { titul, text } = htmlNaText(html);
    if (text.length < 40) throw new Error('Na stránce se nenašel text (možná se načítá až JavaScriptem).');
    return { typ: 'text', mime: 'text/plain', obsah: text.slice(0, 800000), titul: titul || u.hostname };
  }
  return { typ: 'text', mime: 'text/plain', obsah: html.slice(0, 800000), titul: u.hostname };
}

// ───────── agent: kontrola a vyčištění vstupu ─────────
function vycistiAgenta(a, stary) {
  const pole = (x, n, max) => (Array.isArray(x) ? x : []).map((v) => str(v, max)).filter(Boolean).slice(0, n);
  return {
    id: stary?.id || noveId(),
    nazev: str(a.nazev, 60) || 'Nový agent',
    popis: str(a.popis, 300),
    ikona: str(a.ikona, 4),
    barva: /^#[0-9a-f]{6}$/i.test(a.barva || '') ? a.barva : '#f2c12e',
    pokyny: str(a.pokyny, 30000),
    navrhy: pole(a.navrhy, 6, 200),
    model: MODELY.includes(a.model) ? a.model : '',
    web: ['vypnuto', 'zapnuto'].includes(a.web) ? a.web : '',
    zdroje: pole(a.zdroje, 100, 40),
    vzory: pole(a.vzory, 30, 40),
    dokumenty: a.dokumenty !== false,
    viditelnost: a.viditelnost === 'vsichni' ? 'vsichni' : 'spravce',
    aktivni: a.aktivni !== false,
    kredity: Math.max(1, Math.min(20, Math.round(Number(a.kredity) || 1))),
    nastroje: vycistiNastroje(a.nastroje),
    vytvoreno: stary?.vytvoreno || Date.now(),
    upraveno: Date.now(),
  };
}

async function vsichniAgenti(env) {
  const { results } = await env.DB.prepare('SELECT data FROM agenti ORDER BY poradi, upraveno DESC').all();
  return results.map((r) => { try { return JSON.parse(r.data); } catch { return null; } }).filter(Boolean);
}
const SLOUPCE_ZDROJE = 'id, druh, nazev, popis, typ, mime, velikost, znaku, url, casti, textu, meta, vytvoreno, upraveno';
async function vsechnyZdroje(env) {
  const { results } = await env.DB.prepare(`SELECT ${SLOUPCE_ZDROJE} FROM zdroje ORDER BY druh, nazev COLLATE NOCASE`).all();
  return results.map((z) => ({ ...z, meta: z.meta ? JSON.parse(z.meta) : {} }));
}

// Veřejná podoba agenta pro chat (bez pokynů a obsahu zdrojů)
function verejnyAgent(a, zdroje) {
  const vz = a.vzory.map((id) => zdroje.find((z) => z.id === id && z.druh === 'vzor')).filter(Boolean);
  return {
    id: a.id, nazev: a.nazev, popis: a.popis, ikona: a.ikona, barva: a.barva, navrhy: a.navrhy,
    model: a.model, web: a.web, kredity: a.kredity, viditelnost: a.viditelnost, nastroje: !!a.nastroje?.zapnuto,
    zdroju: a.zdroje.filter((id) => zdroje.some((z) => z.id === id)).length,
    vzory: a.dokumenty ? vz.map((z) => ({ id: z.id, nazev: z.nazev, popis: z.popis || '', upraveno: z.upraveno })) : [],
  };
}

// ───────── podklady agenta pro Claude API ─────────
const mezipamet = new Map(); // id agenta → { klic, bloky, system }
export async function podkladyAgenta(env, idAgenta, jeSpravce) {
  if (!env.DB || !idAgenta) return null;
  await schema(env);
  const r = await env.DB.prepare('SELECT data FROM agenti WHERE id = ?').bind(String(idAgenta).slice(0, 40)).first();
  if (!r) return { chyba: 'Agent už neexistuje.' };
  const a = JSON.parse(r.data);
  if (!jeSpravce && (!a.aktivni || a.viditelnost !== 'vsichni')) return { chyba: 'Tento agent není dostupný.' };
  const ids = [...new Set([...a.zdroje, ...(a.dokumenty ? a.vzory : [])])];
  const zdroje = ids.length ? (await env.DB.prepare(`SELECT ${SLOUPCE_ZDROJE} FROM zdroje WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
  const klic = a.upraveno + '|' + zdroje.map((z) => z.id + ':' + z.upraveno).join(',');
  const m = mezipamet.get(a.id);
  if (m && m.klic === klic) return { agent: a, ...m };

  const bloky = [];
  let celkem = 0;
  const seznamZdroju = [], seznamVzoru = [];
  const hledat = a.nastroje?.zapnuto && a.nastroje.podklady !== 'vlozit';
  for (const id of a.zdroje) {
    const z = zdroje.find((x) => x.id === id && x.druh === 'zdroj'); if (!z) continue;
    if (hledat) { seznamZdroju.push(`- ${z.nazev}${z.popis ? ' – ' + z.popis : ''} (id ${z.id})`); continue; }
    const obsah = await nactiObsah(env, z.id);
    if (!obsah || celkem + obsah.length > MAX_PODKLADY) continue;
    celkem += obsah.length;
    const titul = z.nazev + (z.url ? ` (${z.url})` : '');
    if (z.typ === 'pdf') bloky.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: obsah }, title: titul, ...(z.popis ? { context: z.popis } : {}) });
    else if (z.typ === 'obrazek') { bloky.push({ type: 'text', text: `Zdroj „${z.nazev}“ (obrázek)${z.popis ? ': ' + z.popis : ''}` }); bloky.push({ type: 'image', source: { type: 'base64', media_type: z.mime || 'image/jpeg', data: obsah } }); }
    else bloky.push({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: obsah }, title: titul, ...(z.popis ? { context: z.popis } : {}) });
    seznamZdroju.push(`- ${z.nazev}${z.popis ? ' – ' + z.popis : ''}`);
  }
  if (a.dokumenty) for (const id of a.vzory) {
    const z = zdroje.find((x) => x.id === id && x.druh === 'vzor'); if (!z) continue;
    const text = await nactiObsah(env, z.id + '#text');
    if (text && celkem + text.length <= MAX_PODKLADY) {
      celkem += text.length;
      bloky.push({ type: 'document', source: { type: 'text', media_type: 'text/plain', data: text }, title: `Vzorový dokument: ${z.nazev}`, context: 'Vzor struktury, členění a stylu dokumentu. Údaje ve vzoru patří k jinému případu – nepřebírej je, pokud je uživatel výslovně nechce.' });
    }
    seznamVzoru.push(`- „${z.nazev}“${z.popis ? ' – ' + z.popis : ''}`);
  }
  if (bloky.length) bloky.push({ type: 'text', text: '— Konec podkladů agenta. Níže následuje zpráva uživatele. —' });

  const sys = [`## Agent „${a.nazev}“\nV tomto chatu pracuješ jako agent „${a.nazev}“ (vytvořený v PushButtON).${a.popis ? ' Účel: ' + a.popis : ''}`];
  if (a.pokyny) sys.push(`### Pokyny agenta (mají přednost před obecnými pravidly výše, ne před bezpečností)\n${a.pokyny}`);
  if (seznamZdroju.length && hledat) sys.push(`### Archiv podkladů agenta
Podklady nejsou vložené do konverzace – hledáš v nich nástrojem hledej_v_podkladech a čteš je nástrojem cti_podklad. Archiv obsahuje:
${seznamZdroju.join('\n')}
U údajů převzatých z archivu uveď, ze kterého podkladu pocházejí. Uživatel podklady nevidí – nepiš, že je „přiložil“.`);
  else if (seznamZdroju.length) sys.push(`### Zdroje informací\nNa začátku konverzace máš přiložené tyto podklady:\n${seznamZdroju.join('\n')}\nOdpovídej primárně z nich a u důležitých údajů uveď, ze kterého zdroje pocházejí. Když v podkladech odpověď není, řekni to otevřeně; obecné znalosti pak použij jen s upozorněním. Uživatel podklady nevidí – nepiš, že je „přiložil“.`);
  if (seznamVzoru.length) sys.push(`### Výstup dokumentů podle vzoru
K dispozici jsou vzorové dokumenty (jejich text je v podkladech):
${seznamVzoru.join('\n')}
Když uživatel chce dokument, který odpovídá některému vzoru (nebo vzor sám zmíní), postupuj takto:
1. Úplně první řádek odpovědi napiš přesně ve tvaru [[DOKUMENT: název vzoru]] – s názvem vzoru z výčtu výše. Aplikace podle toho nabídne stažení ve Wordu přímo ve vzoru (záhlaví, zápatí, písma, okraje).
2. Pod značku napiš celý dokument v Markdownu: na začátku jeden nadpis „# Název dokumentu“, oddíly jako „## …“ a „### …“ ve stejném pořadí a členění jako vzor, tabulky jako Markdown tabulky.
3. Drž styl formulací vzoru, ale obsah ber ze zadání a podkladů. Za údaje, které neznáš, navrhni rozumnou hodnotu a označ ji poznámkou pod čarou (číslo horním indexem, poznámky na konci pod čarou ---); značky typu [doplnit] nepoužívej. Nepiš do textu záhlaví, zápatí, logo ani čísla stránek – doplní je vzor.
4. Za dokument nic nepřidávej (žádné „Mohu ještě…“). Případné dotazy nebo poznámky napiš jen tehdy, když bez nich dokument nejde dokončit, a to PŘED značku jako běžnou odpověď bez značky.
Když uživatel chce jen radu, e-mail nebo krátkou odpověď, značku nepoužívej.`);
  const vysledek = { klic, bloky, system: sys.join('\n\n') };
  mezipamet.set(a.id, vysledek);
  return { agent: a, ...vysledek };
}

// ───────── obsluha /api/agenti, /api/vzor, /api/admin/agenti, /api/admin/zdroje ─────────
export async function obsluzAgenty(req, env, { jeSpravce, ucetZTokenu }) {
  const url = new URL(req.url), p = url.pathname, met = req.method;
  if (!['/api/agenti', '/api/vzor'].includes(p) && !p.startsWith('/api/admin/agenti') && !p.startsWith('/api/admin/zdroje')) return null;
  if (!env.DB) return json({ chyba: 'Chybí databáze D1 (binding DB).' }, 500);
  await schema(env);

  // Pro chat: seznam agentů, které smí přihlášený vidět, a stažení vzoru .docx
  if (p === '/api/agenti' || p === '/api/vzor') {
    let spravce = false;
    if (req.headers.get('x-heslo')) { spravce = await jeSpravce(); if (!spravce) return json({ chyba: 'Nesprávné heslo.' }, 401); }
    else { const u = await ucetZTokenu(req, env); if (!u || u.stav !== 'aktivni') return json({ chyba: 'Přihlaste se.' }, 401); }
    const [agenti, zdroje] = await Promise.all([vsichniAgenti(env), vsechnyZdroje(env)]);
    const vidi = agenti.filter((a) => spravce || (a.aktivni && a.viditelnost === 'vsichni'));
    if (p === '/api/agenti') return json({ agenti: vidi.filter((a) => a.aktivni || spravce).map((a) => ({ ...verejnyAgent(a, zdroje), aktivni: a.aktivni })) });
    const id = url.searchParams.get('id') || '';
    const vzor = zdroje.find((z) => z.id === id && z.druh === 'vzor');
    if (!vzor || !vidi.some((a) => a.dokumenty && a.vzory.includes(id))) return json({ chyba: 'Vzor není dostupný.' }, 404);
    return json({ id, nazev: vzor.nazev, upraveno: vzor.upraveno, meta: vzor.meta, data: await nactiObsah(env, id) });
  }

  // Správa (jen správce)
  if (!(await jeSpravce())) return json({ chyba: 'Nesprávné heslo.' }, 401);

  if (p === '/api/admin/agenti') {
    if (met === 'GET') {
      const [agenti, zdroje] = await Promise.all([vsichniAgenti(env), vsechnyZdroje(env)]);
      return json({ agenti, zdroje });
    }
    if (met === 'POST') {
      let v; try { v = await req.json(); } catch { return json({ chyba: 'Neplatná data.' }, 400); }
      if (Array.isArray(v.poradi)) { // přeřazení
        await env.DB.batch(v.poradi.slice(0, 200).map((id, i) => env.DB.prepare('UPDATE agenti SET poradi = ? WHERE id = ?').bind(i, String(id))));
        return json({ ok: true });
      }
      const st = v.agent?.id ? await env.DB.prepare('SELECT data FROM agenti WHERE id = ?').bind(String(v.agent.id)).first() : null;
      const a = vycistiAgenta(v.agent || {}, st ? JSON.parse(st.data) : null);
      const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM agenti').first();
      await env.DB.prepare('INSERT INTO agenti (id, data, poradi, upraveno) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET data = excluded.data, upraveno = excluded.upraveno')
        .bind(a.id, JSON.stringify(a), n, a.upraveno).run();
      mezipamet.delete(a.id);
      return json({ ok: true, agent: a });
    }
    if (met === 'DELETE') {
      const id = url.searchParams.get('id') || '';
      await env.DB.prepare('DELETE FROM agenti WHERE id = ?').bind(id).run();
      mezipamet.delete(id);
      return json({ ok: true });
    }
  }

  if (p === '/api/admin/zdroje/obsah' && met === 'GET') {
    const id = url.searchParams.get('id') || '';
    const z = await env.DB.prepare(`SELECT ${SLOUPCE_ZDROJE} FROM zdroje WHERE id = ?`).bind(id).first();
    if (!z) return json({ chyba: 'Zdroj neexistuje.' }, 404);
    const chciText = z.druh === 'vzor' || url.searchParams.get('text') === '1';
    return json({ id, obsah: await nactiObsah(env, chciText && z.druh === 'vzor' ? id + '#text' : id), data: z.druh === 'vzor' && url.searchParams.get('soubor') === '1' ? await nactiObsah(env, id) : undefined });
  }

  if (p === '/api/admin/zdroje' && met === 'POST') {
    let v; try { v = await req.json(); } catch { return json({ chyba: 'Neplatná data (soubor je možná příliš velký).' }, 400); }
    const ted = Date.now();
    const st = v.id ? await env.DB.prepare(`SELECT ${SLOUPCE_ZDROJE} FROM zdroje WHERE id = ?`).bind(String(v.id)).first() : null;
    if (v.id && !st) return json({ chyba: 'Zdroj neexistuje.' }, 404);
    const druh = st?.druh || (v.druh === 'vzor' ? 'vzor' : 'zdroj');
    const z = {
      id: st?.id || noveId(), druh,
      nazev: str(v.nazev, 120) || st?.nazev || 'Bez názvu', popis: str(v.popis ?? st?.popis, 500),
      typ: st?.typ || (druh === 'vzor' ? 'docx' : ['text', 'pdf', 'obrazek'].includes(v.typ) ? v.typ : 'text'),
      mime: st?.mime || str(v.mime, 80), url: str(v.url ?? st?.url, 1000) || null,
      meta: JSON.stringify(v.meta && typeof v.meta === 'object' ? v.meta : st?.meta ? JSON.parse(st.meta) : {}),
      velikost: st?.velikost || 0, znaku: st?.znaku || 0, casti: st?.casti || 0, textu: st?.textu || 0,
      vytvoreno: st?.vytvoreno || ted, upraveno: ted,
    };
    const prikazy = [];
    let obsah = typeof v.obsah === 'string' ? v.obsah : null;
    if (druh === 'zdroj' && z.url && (v.nacistZnovu || (!st && obsah == null))) {
      try {
        const s = await stahniUrl(z.url);
        obsah = s.obsah; z.typ = s.typ; z.mime = s.mime;
        if (!str(v.nazev, 120) && !st) z.nazev = str(s.titul, 120) || z.nazev;
        z.meta = JSON.stringify({ ...JSON.parse(z.meta), nacteno: ted });
      } catch (e) { return json({ chyba: 'Stránku se nepodařilo načíst: ' + e.message }, 400); }
    }
    if (obsah != null) {
      if (obsah.length > MAX_ZDROJ) return json({ chyba: 'Zdroj je příliš velký (nejvýš asi 16 MB souboru).' }, 413);
      if (!obsah.trim()) return json({ chyba: 'Zdroj je prázdný.' }, 400);
      const o = prikazyObsahu(env, z.id, obsah);
      prikazy.push(...o.prikazy); z.casti = o.casti;
      z.velikost = Number(v.velikost) || (z.typ === 'text' ? new TextEncoder().encode(obsah).length : Math.round(obsah.length * 0.75));
      z.znaku = z.typ === 'text' ? obsah.length : 0;
    } else if (!st) return json({ chyba: 'Chybí obsah zdroje.' }, 400);
    if (typeof v.text === 'string' && (druh === 'vzor' || z.typ === 'pdf')) {
      const o = prikazyObsahu(env, z.id + '#text', v.text.slice(0, 400000));
      prikazy.push(...o.prikazy); z.textu = v.text.length;
    }
    prikazy.push(env.DB.prepare(`INSERT INTO zdroje (${SLOUPCE_ZDROJE}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
      ON CONFLICT(id) DO UPDATE SET nazev = excluded.nazev, popis = excluded.popis, typ = excluded.typ, mime = excluded.mime, velikost = excluded.velikost, znaku = excluded.znaku,
      url = excluded.url, casti = excluded.casti, textu = excluded.textu, meta = excluded.meta, upraveno = excluded.upraveno`)
      .bind(z.id, z.druh, z.nazev, z.popis, z.typ, z.mime, z.velikost, z.znaku, z.url, z.casti, z.textu, z.meta, z.vytvoreno, z.upraveno));
    await env.DB.batch(prikazy);
    // fulltext pro agenty s nástroji (hledání v archivu); chyba indexu uložení nezruší – index se doplní při hledání
    try { await indexujZdroj(env, z); } catch {}
    return json({ ok: true, zdroj: { ...z, meta: JSON.parse(z.meta) } });
  }

  if (p === '/api/admin/zdroje' && met === 'DELETE') {
    const id = url.searchParams.get('id') || '';
    await env.DB.batch([
      env.DB.prepare('DELETE FROM zdroje_data WHERE id = ? OR id = ?').bind(id, id + '#text'),
      env.DB.prepare('DELETE FROM zdroje WHERE id = ?').bind(id),
    ]);
    try { await smazIndex(env, id); } catch {}
    // odebrat ze všech agentů
    for (const a of await vsichniAgenti(env)) {
      if (!a.zdroje.includes(id) && !a.vzory.includes(id)) continue;
      a.zdroje = a.zdroje.filter((x) => x !== id); a.vzory = a.vzory.filter((x) => x !== id); a.upraveno = Date.now();
      await env.DB.prepare('UPDATE agenti SET data = ?, upraveno = ? WHERE id = ?').bind(JSON.stringify(a), a.upraveno, a.id).run();
      mezipamet.delete(a.id);
    }
    return json({ ok: true });
  }

  return json({ chyba: 'Nepodporovaná adresa nebo metoda.' }, 405);
}
