// PushButtON – nástroje agenta (agentní režim)
//
// Agent s nástroji pracuje v jednom dotazu sám ve smyčce: hledá v podkladech, čte předpisy, ověřuje subjekty a místa,
// hledá a čte web, počítá výměry. Všechny nástroje běží na straně Claude API (server tools a MCP connector),
// takže prohlížeč dostává jeden souvislý stream.
//
//  • vlastní MCP server tohoto workeru:  POST /mcp/<id agenta>   (Authorization: Bearer <HMAC tajemství a id agenta>)
//      hledej_v_podkladech, cti_podklad      – archiv agenta (zdroje + vzory), fulltext v D1 (FTS5)
//      predpis_hledej, predpis_ustanoveni    – předpisy z e-Sbírky (katalog v legislativa.js + libovolný předpis na vyžádání)
//      subjekt_ares                          – ARES (IČO, název, sídlo, DIČ)
//      misto_ruian                           – RÚIAN / katastr (adresa → adresní místo, parcela, k. ú., stavební objekt)
//  • Hlídač státu (veřejné zakázky a smlouvy – srovnatelné zakázky a ceny): MCP mcp.api.hlidacstatu.cz, secret HLIDAC_TOKEN
//  • web_search + web_fetch (Anthropic) – katalogové listy, normy (názvy a platnost), ceny, předpisy výrobců
//  • code_execution (Anthropic) – výpočty výměr a kontrola součtů; s webovými nástroji je zdarma

import { PREDPISY, paragrafy, bezDiakritiky, predpisPodleOznaceni } from './legislativa.js';

export const MCP_BETA = 'mcp-client-2025-11-20';
const USEK = 1800, PREKRYV = 200; // délka úseku pro fulltext (znaky)

export const VYCHOZI_NASTROJE = { podklady: 'hledat', legislativa: true, registry: true, hlidac: true, web: true, vypocty: true };
export function vycistiNastroje(n) {
  if (!n || typeof n !== 'object' || !n.zapnuto) return { zapnuto: false };
  return {
    zapnuto: true,
    podklady: n.podklady === 'vlozit' ? 'vlozit' : 'hledat',
    legislativa: n.legislativa !== false, registry: n.registry !== false, hlidac: n.hlidac !== false,
    web: n.web !== false, vypocty: n.vypocty !== false,
    domeny: (Array.isArray(n.domeny) ? n.domeny : String(n.domeny || '').split(/[\s,]+/)).map((d) => String(d).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)).slice(0, 30),
    kroku: Math.max(2, Math.min(12, Math.round(Number(n.kroku) || 6))),
  };
}

// ───────── autorizace MCP: token = HMAC-SHA256(tajemství, 'mcp:' + id agenta) ─────────
async function hmac(tajne, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(tajne), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const tajemstvi = (env) => env.MCP_TAJNY || env.APP_HESLO || '';
export const tokenMcp = (env, idAgenta) => hmac(tajemstvi(env), 'mcp:' + idAgenta);
async function shodne(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))));
  let r = 0; for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i]; return r === 0;
}

// ───────── fulltext nad podklady agenta (D1 FTS5) ─────────
let schemaHotovo = false;
async function schema(env) {
  if (schemaHotovo) return;
  await env.DB.batch([
    env.DB.prepare("CREATE VIRTUAL TABLE IF NOT EXISTS podklady_fts USING fts5(zdroj UNINDEXED, usek UNINDEXED, nazev, text, tokenize = 'unicode61 remove_diacritics 2')"),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS podklady_index (id TEXT PRIMARY KEY, upraveno INTEGER NOT NULL, useku INTEGER NOT NULL DEFAULT 0)'),
  ]);
  schemaHotovo = true;
}
async function textZdroje(env, z) {
  const klic = z.druh === 'vzor' || z.typ === 'pdf' ? z.id + '#text' : z.typ === 'text' ? z.id : null;
  if (!klic) return '';
  const { results } = await env.DB.prepare('SELECT data FROM zdroje_data WHERE id = ? ORDER BY i').bind(klic).all();
  return results.map((r) => r.data).join('');
}
export function rozdelNaUseky(text) {
  const out = [];
  const t = String(text || '').replace(/\r/g, '');
  let i = 0;
  while (i < t.length) {
    let konec = Math.min(t.length, i + USEK);
    if (konec < t.length) { // konec raději na hranici odstavce nebo věty
      const okno = t.slice(i + USEK * 0.6, konec);
      const k = Math.max(okno.lastIndexOf('\n\n'), okno.lastIndexOf('\n'), okno.lastIndexOf('. '));
      if (k > 0) konec = i + USEK * 0.6 + k + 1;
    }
    out.push(t.slice(i, konec).trim());
    if (konec >= t.length) break;
    i = Math.max(konec - PREKRYV, i + 1);
  }
  return out.filter(Boolean);
}
// Přeindexuje zdroj, pokud se od posledního indexu změnil. Volá se po uložení zdroje i líně před hledáním.
export async function indexujZdroj(env, z) {
  await schema(env);
  const st = await env.DB.prepare('SELECT upraveno FROM podklady_index WHERE id = ?').bind(z.id).first();
  if (st && st.upraveno === z.upraveno) return false;
  const useky = rozdelNaUseky(await textZdroje(env, z));
  const prikazy = [env.DB.prepare('DELETE FROM podklady_fts WHERE zdroj = ?').bind(z.id)];
  useky.forEach((u, i) => prikazy.push(env.DB.prepare('INSERT INTO podklady_fts (zdroj, usek, nazev, text) VALUES (?, ?, ?, ?)').bind(z.id, i, z.nazev, u)));
  prikazy.push(env.DB.prepare('INSERT INTO podklady_index (id, upraveno, useku) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET upraveno = ?2, useku = ?3').bind(z.id, z.upraveno, useky.length));
  for (let i = 0; i < prikazy.length; i += 80) await env.DB.batch(prikazy.slice(i, i + 80));
  return true;
}
export async function smazIndex(env, id) {
  await schema(env);
  await env.DB.batch([env.DB.prepare('DELETE FROM podklady_fts WHERE zdroj = ?').bind(id), env.DB.prepare('DELETE FROM podklady_index WHERE id = ?').bind(id)]);
}

const STOP = new Set('a i o u v s k z na do od po pro pri při za ze se je jsou byl byla bylo by aby ale nebo ani jak jako ktery která které který jeho jejich tak take také tento tato toto ten ta to the and for with podle mezi pouze jen'.split(' ').map(bezDiakritiky));
export function dotazFts(dotaz) {
  const slova = [...new Set(bezDiakritiky(dotaz).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w)))].slice(0, 12);
  // české tvary: u delších slov hledáme kmen (bez posledních 2 znaků) jako předponu
  return slova.map((w) => (/^\d+$/.test(w) ? `"${w}"` : `"${w.length > 6 ? w.slice(0, -2) : w}"*`)).join(' OR ');
}

async function zdrojeAgenta(env, a) {
  const ids = [...new Set([...(a.zdroje || []), ...(a.dokumenty ? a.vzory || [] : [])])];
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT id, druh, nazev, popis, typ, upraveno, meta FROM zdroje WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  return results;
}

// ───────── definice nástrojů vlastního MCP serveru ─────────
const NASTROJE = {
  hledej_v_podkladech: {
    skupina: 'podklady',
    description: 'Fulltextové hledání v archivu podkladů agenta: dřívější technické zprávy, rozpočty a výkazy, ceníky, revizní zprávy, interní postupy, vzorové dokumenty. Vrací nejrelevantnější úseky s id zdroje a číslem úseku. Hledej konkrétními věcnými slovy (materiál, konstrukce, lokalita, druh práce), klidně víckrát s jinými slovy. Celý kontext úseku přečteš nástrojem cti_podklad.',
    inputSchema: { type: 'object', properties: {
      dotaz: { type: 'string', description: 'Hledaná slova, např. „asfalt ACO 11 obrubníky Zakrytá“' },
      zdroj: { type: 'string', description: 'Nepovinně id jednoho zdroje, ve kterém hledat' },
      pocet: { type: 'integer', minimum: 1, maximum: 15, description: 'Počet výsledků (výchozí 8)' },
    }, required: ['dotaz'] },
  },
  cti_podklad: {
    skupina: 'podklady',
    description: 'Přečte souvislý text podkladu z archivu agenta po úsecích (1 úsek ≈ 1 800 znaků). Bez parametru zdroj vrátí seznam všech podkladů (id, název, popis, počet úseků).',
    inputSchema: { type: 'object', properties: {
      zdroj: { type: 'string', description: 'Id zdroje (z výsledků hledání nebo ze seznamu)' },
      od: { type: 'integer', minimum: 0, description: 'Číslo prvního úseku (výchozí 0)' },
      pocet: { type: 'integer', minimum: 1, maximum: 10, description: 'Kolik úseků přečíst (výchozí 4)' },
    } },
  },
  predpis_hledej: {
    skupina: 'legislativa',
    description: 'Hledá ustanovení v aktuálním znění předpisů z e-Sbírky (ZZVZ a prováděcí předpisy, stavební zákon a vyhlášky 146/2024 a 131/2024, BOZP a staveniště, práce ve výškách, zákoník práce, vyhrazená technická zařízení, technické požadavky na výrobky, odpady, metrologie, požární ochrana, občanský zákoník). Vrací paragrafy s krátkou ukázkou; celé znění přes predpis_ustanoveni.',
    inputSchema: { type: 'object', properties: {
      dotaz: { type: 'string', description: 'Věcná slova, např. „práce ve výškách ochrana proti pádu“' },
      predpis: { type: 'string', description: 'Nepovinně zúžit na předpis: zkratka z katalogu (zzvz, v169, sz, v146, bozp, nv591, nv362, zp, vtz, nv190…) nebo číslo/rok' },
    }, required: ['dotaz'] },
  },
  predpis_ustanoveni: {
    skupina: 'legislativa',
    description: 'Vrátí plné aktuální znění ustanovení předpisu z e-Sbírky. Funguje pro předpisy z katalogu i pro jakýkoli jiný předpis Sbírky zadaný jako číslo/rok (stáhne se). Paragraf zadej číslem („89“), rozsahem („89-92“) nebo „seznam“ pro přehled paragrafů s nadpisy.',
    inputSchema: { type: 'object', properties: {
      predpis: { type: 'string', description: 'Zkratka z katalogu nebo číslo/rok, např. „zzvz“, „134/2016“, „591/2006“' },
      paragraf: { type: 'string', description: 'Např. „89“, „89-92“, „příloha“ nebo „seznam“' },
    }, required: ['predpis', 'paragraf'] },
  },
  subjekt_ares: {
    skupina: 'registry',
    description: 'Údaje o subjektu z ARES (obchodní firma, IČO, DIČ, sídlo, právní forma). Hledá podle IČO nebo názvu.',
    inputSchema: { type: 'object', properties: { ico: { type: 'string' }, nazev: { type: 'string' } } },
  },
  misto_ruian: {
    skupina: 'registry',
    description: 'Ověří adresu v RÚIAN a vrátí oficiální znění adresy, katastrální území, parcelu a stavební objekt v místě adresy (ČÚZK). Použij pro identifikační údaje akce (místo plnění).',
    inputSchema: { type: 'object', properties: { adresa: { type: 'string', description: 'Např. „Zakrytá 1, Praha“' } }, required: ['adresa'] },
  },
};

// ───────── provedení nástrojů ─────────
const zkrat = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { accept: 'application/json', 'user-agent': 'PushButtON (+https://ai.pushbutton.cz)', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`${new URL(url).hostname} vrátil ${r.status}`);
  return r.json();
}

async function provedNastroj(env, a, nazev, v) {
  if (nazev === 'hledej_v_podkladech' || nazev === 'cti_podklad') {
    const zdroje = await zdrojeAgenta(env, a);
    for (const z of zdroje) await indexujZdroj(env, z);
    if (nazev === 'cti_podklad' && !v.zdroj) {
      const { results } = zdroje.length ? await env.DB.prepare(`SELECT id, useku FROM podklady_index WHERE id IN (${zdroje.map(() => '?').join(',')})`).bind(...zdroje.map((z) => z.id)).all() : { results: [] };
      if (!zdroje.length) return 'Agent nemá žádné podklady.';
      return 'Podklady agenta:\n' + zdroje.map((z) => `- id ${z.id} · ${z.druh === 'vzor' ? 'vzor' : 'zdroj'} · „${z.nazev}“${z.popis ? ' – ' + z.popis : ''} · úseků: ${results.find((r) => r.id === z.id)?.useku ?? 0}${z.typ === 'obrazek' ? ' (obrázek – text nemá)' : ''}`).join('\n');
    }
    if (nazev === 'cti_podklad') {
      const z = zdroje.find((x) => x.id === v.zdroj);
      if (!z) return 'Tento zdroj agent nemá. Seznam podkladů vrátí cti_podklad bez parametrů.';
      const od = Math.max(0, Number(v.od) || 0), pocet = Math.min(10, Math.max(1, Number(v.pocet) || 4));
      const { results } = await env.DB.prepare('SELECT usek, text FROM podklady_fts WHERE zdroj = ? AND usek >= ? AND usek < ? ORDER BY usek').bind(z.id, od, od + pocet).all();
      const { useku } = (await env.DB.prepare('SELECT useku FROM podklady_index WHERE id = ?').bind(z.id).first()) || { useku: 0 };
      if (!results.length) return useku ? `Úsek ${od} neexistuje (zdroj má ${useku} úseků, číslováno od 0).` : `Zdroj „${z.nazev}“ nemá textovou vrstvu (obrázek nebo PDF nahrané bez textu – v administraci u něj zvolte „Připravit pro hledání“).`;
      return `„${z.nazev}“ – úseky ${od}–${od + results.length - 1} z ${useku} (úseky se o ~200 znaků překrývají)\n\n` + results.map((r) => `[úsek ${r.usek}]\n${r.text}`).join('\n\n');
    }
    const q = dotazFts(v.dotaz);
    if (!q) return 'Zadej věcná slova k hledání.';
    const ids = v.zdroj ? zdroje.filter((z) => z.id === v.zdroj).map((z) => z.id) : zdroje.map((z) => z.id);
    if (!ids.length) return 'Agent nemá žádné podklady, ve kterých by šlo hledat.';
    const pocet = Math.min(15, Math.max(1, Number(v.pocet) || 8));
    const { results } = await env.DB.prepare(`SELECT zdroj, usek, nazev, snippet(podklady_fts, 3, '«', '»', ' … ', 60) AS ukazka, bm25(podklady_fts, 0, 0, 2.0, 1.0) AS skore
      FROM podklady_fts WHERE podklady_fts MATCH ? AND zdroj IN (${ids.map(() => '?').join(',')}) ORDER BY skore LIMIT ?`).bind(q, ...ids, pocet).all();
    if (!results.length) return `Nic nenalezeno pro „${v.dotaz}“. Zkus jiná nebo obecnější slova, případně cti_podklad bez parametrů pro seznam podkladů.`;
    return `Výsledky pro „${v.dotaz}“ (nejrelevantnější první):\n\n` + results.map((r, i) => `${i + 1}. „${r.nazev}“ (zdroj ${r.zdroj}, úsek ${r.usek})\n${r.ukazka}`).join('\n\n');
  }

  if (nazev === 'predpis_hledej') {
    const slova = [...new Set(bezDiakritiky(v.dotaz).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)))].slice(0, 12).map((w) => (w.length > 6 ? w.slice(0, -2) : w));
    if (!slova.length) return 'Zadej věcná slova k hledání.';
    let ids;
    if (v.predpis) { const p = await predpisPodleOznaceni(env, v.predpis).catch(() => null); if (!p?.paragrafy) return `Předpis „${v.predpis}“ se nepodařilo načíst${PREDPISY[p?.id] ? ' – teprve se stahuje z e-Sbírky' : ''}.`; ids = [p.id]; }
    else ids = Object.keys(PREDPISY).filter((k) => k !== 'oz');
    const nalez = [], chybi = [];
    for (const id of ids) {
      const p = await paragrafy(env, id);
      if (!p) { chybi.push(PREDPISY[id]?.nazev || id); continue; }
      for (const par of p.paragrafy) {
        const nadpis = bezDiakritiky(par.n + ' ' + par.u), text = bezDiakritiky(par.t);
        let s = 0, zasahu = 0;
        for (const w of slova) { const vN = nadpis.includes(w), vT = text.includes(w); if (vN) s += 3; if (vT) s += 1; if (vN || vT) zasahu++; }
        if (zasahu) nalez.push({ s: s + zasahu * 2, id, citace: p.citace || PREDPISY[id]?.nazev || id, par });
      }
    }
    nalez.sort((x, y) => y.s - x.s);
    const top = nalez.slice(0, 10);
    if (!top.length) return `Nic nenalezeno.${chybi.length ? ' Zatím nestažené předpisy: ' + chybi.join('; ') : ''}`;
    return top.map((x) => `• ${x.citace} – ${x.par.o}${x.par.n ? ' (' + x.par.n + ')' : ''} [predpis: ${x.id}]\n  ${zkrat(x.par.t.replace(/\s+/g, ' '), 420)}`).join('\n') + (chybi.length ? `\n\n(Zatím nestažené: ${chybi.join('; ')})` : '');
  }

  if (nazev === 'predpis_ustanoveni') {
    const p = await predpisPodleOznaceni(env, v.predpis).catch((e) => ({ chyba: e.message }));
    if (p && !p.chyba && !p.paragrafy && PREDPISY[p.id]) return `${PREDPISY[p.id].nazev}: aktuální znění se teprve stahuje z e-Sbírky (proběhne automaticky během hodiny). Zatím vycházej z obecné znalosti a v dokumentu uveď poznámku „ověřit znění na e-sbirka.cz“.`;
    if (!p || p.chyba || !p.paragrafy) return `Předpis „${v.predpis}“ se nepodařilo načíst${p?.chyba ? ': ' + p.chyba : ''}. Zkontroluj číslo/rok nebo zkratku.`;
    const hl = `${p.citace || v.predpis} – znění účinné od ${p.ucinnost || '?'} (e-Sbírka ${p.zneni || ''})`;
    const co = bezDiakritiky(v.paragraf).trim();
    if (co === 'seznam') return hl + '\n\n' + p.paragrafy.map((x) => `${x.o}${x.n ? ' – ' + x.n : ''}`).join('\n').slice(0, 12000);
    let vyber;
    if (co.startsWith('prilo')) vyber = p.paragrafy.filter((x) => !x.c);
    else {
      const m = co.match(/(\d+[a-z]?)\s*(?:-|–|az)\s*(\d+[a-z]?)/) || co.match(/(\d+[a-z]?)/);
      if (!m) return 'Paragraf zadej číslem, rozsahem nebo „seznam“.';
      const od = parseInt(m[1], 10), doo = parseInt(m[2] || m[1], 10);
      vyber = p.paragrafy.filter((x) => x.c && ((m[2] ? (parseInt(x.c, 10) >= od && parseInt(x.c, 10) <= doo) : x.c === m[1])));
    }
    if (!vyber.length) return `${hl}\n\nUstanovení „${v.paragraf}“ v předpisu není. Přehled dá paragraf „seznam“.`;
    return zkrat(hl + '\n\n' + vyber.map((x) => `${x.o}${x.n ? ' – ' + x.n : ''}${x.u ? '\n(' + x.u + ')' : ''}\n${x.t}`).join('\n\n'), 60000);
  }

  if (nazev === 'subjekt_ares') {
    const B = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty';
    const fmt = (s) => [`${s.obchodniJmeno} · IČO ${s.ico}${s.dic ? ' · DIČ ' + s.dic : ''}`, `Sídlo: ${s.sidlo?.textovaAdresa || ''}`, s.datumVzniku ? `Vznik: ${s.datumVzniku}` : '', s.datumZaniku ? `ZANIKL: ${s.datumZaniku}` : ''].filter(Boolean).join('\n');
    const ico = String(v.ico || '').replace(/\D/g, '');
    if (ico) return fmt(await getJson(`${B}/${ico.padStart(8, '0')}`));
    if (!v.nazev) return 'Zadej IČO nebo název.';
    const d = await getJson(`${B}/vyhledat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ obchodniJmeno: String(v.nazev).slice(0, 200), pocet: 5, start: 0 }) });
    return (d.ekonomickeSubjekty || []).map(fmt).join('\n\n') || 'Nic nenalezeno.';
  }

  if (nazev === 'misto_ruian') {
    const G = 'https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN';
    const d = await getJson(`${G}/Vyhledavaci_sluzba_nad_daty_RUIAN/MapServer/exts/GeocodeSOE/findAddressCandidates?SingleLine=${encodeURIComponent(String(v.adresa).slice(0, 200))}&outSR=5514&maxLocations=3&f=json`);
    const k = (d.candidates || [])[0];
    if (!k) return `Adresa „${v.adresa}“ se v RÚIAN nenašla. Zkus ji napsat přesněji (ulice číslo, obec).`;
    const { x, y } = k.location;
    const vrstva = async (n, pole) => {
      try {
        const r = await getJson(`${G}/Prohlizeci_sluzba_nad_daty_RUIAN/MapServer/${n}/query?geometry=${x},${y}&geometryType=esriGeometryPoint&inSR=5514&spatialRel=esriSpatialRelIntersects&outFields=${pole}&returnGeometry=false&f=json`);
        return (r.features || []).map((f) => f.attributes);
      } catch { return []; }
    };
    const [parcely, ku, so] = await Promise.all([vrstva(5, '*'), vrstva(7, '*'), vrstva(3, '*')]);
    const atr = (o) => Object.entries(o || {}).filter(([kk, h]) => h !== null && h !== '' && !/shape|objectid|globalid|datum|id_trans|nespr/i.test(kk)).map(([kk, h]) => `${kk}: ${h}`).join(', ');
    const dalsi = (d.candidates || []).slice(1).map((c) => c.address).join('; ');
    return [`Adresa (RÚIAN): ${k.address}`, `Souřadnice S-JTSK: ${Math.round(x)}, ${Math.round(y)}`,
      ku[0] ? `Katastrální území: ${atr(ku[0])}` : '', parcely[0] ? `Parcela v místě adresního bodu: ${atr(parcely[0])}` : '', so[0] ? `Stavební objekt: ${atr(so[0])}` : '',
      dalsi ? `Další shody: ${dalsi}` : '', 'Pozn.: parcela je určena podle adresního bodu – u areálů ověř rozsah na nahlizenidokn.cuzk.gov.cz.'].filter(Boolean).join('\n');
  }
  throw new Error('Neznámý nástroj.');
}

// ───────── MCP server (Streamable HTTP, odpovědi jako JSON) ─────────
export async function obsluzMcp(req, env) {
  const url = new URL(req.url);
  const m = url.pathname.match(/^\/mcp\/([A-Za-z0-9_-]{1,40})$/);
  if (!m) return null;
  const odpoved = (d, s = 200) => new Response(d === null ? null : JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!tajemstvi(env) || !env.DB) return odpoved({ error: 'not configured' }, 503);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !(await shodne(token, await tokenMcp(env, m[1])))) return odpoved({ error: 'unauthorized' }, 401);
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const r = await env.DB.prepare('SELECT data FROM agenti WHERE id = ?').bind(m[1]).first();
  if (!r) return odpoved({ error: 'agent not found' }, 404);
  const a = JSON.parse(r.data);
  const n = vycistiNastroje(a.nastroje);
  const povolene = Object.entries(NASTROJE).filter(([, t]) => n.zapnuto && n[t.skupina] && (t.skupina !== 'podklady' || n.podklady === 'hledat'));

  let vstup; try { vstup = await req.json(); } catch { return odpoved({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  const jeden = async (z) => {
    if (!z || z.jsonrpc !== '2.0' || typeof z.method !== 'string') return { jsonrpc: '2.0', id: z?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    if (z.id === undefined) return null; // notifikace
    const ok = (result) => ({ jsonrpc: '2.0', id: z.id, result });
    switch (z.method) {
      case 'initialize': return ok({ protocolVersion: z.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'pushbutton-agent', version: '1.0.0' }, instructions: 'Nástroje agenta PushButtON: archiv podkladů, předpisy z e-Sbírky, ARES a RÚIAN.' });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: povolene.map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
      case 'tools/call': {
        const jmeno = z.params?.name;
        if (!povolene.some(([k]) => k === jmeno)) return { jsonrpc: '2.0', id: z.id, error: { code: -32602, message: `Unknown tool: ${jmeno}` } };
        try {
          const text = await provedNastroj(env, a, jmeno, z.params?.arguments || {});
          return ok({ content: [{ type: 'text', text: zkrat(String(text), 80000) }], isError: false });
        } catch (e) {
          return ok({ content: [{ type: 'text', text: `Nástroj ${jmeno} selhal: ${e.message || e}` }], isError: true });
        }
      }
      default: return { jsonrpc: '2.0', id: z.id, error: { code: -32601, message: `Method not found: ${z.method}` } };
    }
  };
  if (Array.isArray(vstup)) {
    const out = (await Promise.all(vstup.map(jeden))).filter(Boolean);
    return out.length ? odpoved(out) : new Response(null, { status: 202 });
  }
  const out = await jeden(vstup);
  return out ? odpoved(out) : new Response(null, { status: 202 });
}

// ───────── sestavení nástrojů do dotazu na Claude API ─────────
export async function nastrojeProDotaz(env, a, { zaklad, omezit }) {
  const n = vycistiNastroje(a.nastroje);
  if (!n.zapnuto) return null;
  const tools = [], mcp_servers = [], popis = [];
  if (n.web) {
    const ws = { type: 'web_search_20260209', name: 'web_search', max_uses: omezit ? 4 : 10 };
    const wf = { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: omezit ? 4 : 10, max_content_tokens: 40000, citations: { enabled: true }, response_inclusion: 'excluded' };
    if (n.domeny.length) { ws.allowed_domains = n.domeny; }
    tools.push(ws, wf);
    popis.push('- **web_search / web_fetch** – hledání a čtení webu: katalogové listy výrobců, technické listy materiálů, názvy a platnost norem (např. csnonline.cz, unmz.cz), ceny a dostupnost, metodiky (portal-vz.cz, ÚOHS), technické podmínky (pjpk.rsd.cz – TP, TKP).');
  }
  if (n.vypocty) {
    tools.push({ type: 'code_execution_20260521', name: 'code_execution' });
    popis.push('- **code_execution** – výpočty v Pythonu: výměry (plochy, objemy, tonáže, délky), přepočty vrstev, kontrola součtů výkazu. Každé číslo ve výkazu výměr spočítej, ne odhadni.');
  }
  const vlastni = Object.entries(NASTROJE).filter(([, t]) => n[t.skupina] && (t.skupina !== 'podklady' || n.podklady === 'hledat'));
  if (vlastni.length && tajemstvi(env)) {
    mcp_servers.push({ type: 'url', url: `${zaklad}/mcp/${a.id}`, name: 'pushbutton', authorization_token: await tokenMcp(env, a.id) });
    tools.push({ type: 'mcp_toolset', mcp_server_name: 'pushbutton' });
    if (n.podklady === 'hledat') popis.push('- **hledej_v_podkladech / cti_podklad** – archiv agenta (dřívější zprávy, rozpočty, ceníky, revize, postupy). Začni vždy tady: najdi podobné akce a převezmi osvědčené formulace, skladby, položky a jednotkové ceny.');
    if (n.legislativa) popis.push('- **predpis_hledej / predpis_ustanoveni** – aktuální znění předpisů z e-Sbírky; každý odkaz na předpis v dokumentu si ověř tímto nástrojem.');
    if (n.registry) popis.push('- **subjekt_ares / misto_ruian** – ověření zadavatele či dodavatele (ARES) a místa plnění (adresa, k. ú., parcela z RÚIAN/katastru).');
  }
  if (n.hlidac && env.HLIDAC_TOKEN) {
    mcp_servers.push({ type: 'url', url: env.HLIDAC_URL || 'https://mcp.api.hlidacstatu.cz', name: 'hlidac', authorization_token: env.HLIDAC_TOKEN });
    tools.push({ type: 'mcp_toolset', mcp_server_name: 'hlidac', default_config: { enabled: false },
      configs: Object.fromEntries(['search_public_tenders', 'get_public_tender_detail', 'list_public_tender_cpv_groups', 'search_contracts', 'get_contract_detail'].map((k) => [k, { enabled: true }])) });
    popis.push('- **Hlídač státu** (search_public_tenders, get_public_tender_detail, search_contracts, get_contract_detail) – srovnatelné veřejné zakázky a smlouvy z registru smluv: rozsah, technické požadavky, skutečné ceny. Každý dotaz čerpá placenou kvótu – použij ho cíleně (1–3 dotazy), hlavně pro předpokládanou hodnotu a obvyklý rozsah. U převzatých údajů uveď zdroj „Hlídač státu“ s odkazem.');
  }
  const system = `## Nástroje agenta
Pracuješ jako agent: k úkolu si sám obstaráváš podklady nástroji, dokud nemáš vše potřebné. Postupuj v krocích (nejvýš zhruba ${n.kroku} kol hledání), paralelně tam, kde na sobě dotazy nezávisí. Mezi kroky nepiš uživateli průběžné komentáře – piš až výsledek.
${popis.join('\n')}
Pravidla: fakta z nástrojů nepřikrášluj a nevymýšlej; když nástroj nic nenajde, řekni to a postupuj podle obecných znalostí s poznámkou pod čarou, co ověřit. Na konci dokumentu uveď krátký oddíl **Podklady a zdroje** (archiv, předpisy se zněním, weby, Hlídač státu).`;
  return { tools, mcp_servers, system, kroku: n.kroku };
}
