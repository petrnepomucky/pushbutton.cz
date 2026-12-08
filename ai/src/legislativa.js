// PushButtON – legislativa k veřejným zakázkám z e-Sbírky
//
// Worker si aktuální znění předpisů stahuje z e-Sbírky do D1 (tabulky leg_predpisy, leg_data) a do dotazu
// vkládá jen ustanovení, která se hodí k vybranému druhu zakázky a typu dokumentu.
//
// Zdroj dat:
//   • s API klíčem (secret ESBIRKA_KLIC) – oficiální veřejné API https://api.e-sbirka.gov.cz,
//     klíč v hlavičce esel-api-access-key
//   • bez klíče – veřejná cache portálu https://e-sbirka.gov.cz/sbr-cache (stejné cesty a data)
// Až přijde klíč od MV, stačí ho přidat jako secret ESBIRKA_KLIC, v kódu se nic nemění.
//
// Aktualizace: cron (wrangler.jsonc → triggers) jednou za čas ověří, zda nevyšlo nové znění,
// a stahuje text po stránkách (1000 fragmentů). Každá stránka se uloží zvlášť, takže přerušení nevadí.

const API = 'https://api.e-sbirka.gov.cz';
const CACHE = 'https://e-sbirka.gov.cz/sbr-cache';
const KONTROLA_PO = 20 * 3600 * 1000; // jak často ověřit nové znění
const CAST = 900000;                  // velikost jednoho řádku v leg_data
const MAX_ZZVZ = 160000;              // nejvýš znaků vybraných ustanovení ZZVZ na dotaz
export const KREDITY_VZ = 2;          // cena dotazu s legislativou pro účty s kredity

// ───────── katalog předpisů ─────────
// cely: vložit celý předpis; jinak se vybírají paragrafy podle klíčových slov nebo rozsahu (od–do)
export const PREDPISY = {
  zzvz: { stale: '/sb/2016/134', nazev: 'Zákon č. 134/2016 Sb., o zadávání veřejných zakázek' },
  v169: { stale: '/sb/2016/169', nazev: 'Vyhláška č. 169/2016 Sb. – rozsah dokumentace VZ na stavební práce a soupis prací s výkazem výměr', cely: true },
  nv172: { stale: '/sb/2016/172', nazev: 'Nařízení vlády č. 172/2016 Sb. – finanční limity a částky pro účely ZZVZ', cely: true },
  v345: { stale: '/sb/2023/345', nazev: 'Vyhláška č. 345/2023 Sb. – uveřejňování formulářů', cely: true },
  v260: { stale: '/sb/2016/260', nazev: 'Vyhláška č. 260/2016 Sb. – elektronické nástroje a úkony', cely: true },
  oz: { stale: '/sb/2012/89', nazev: 'Zákon č. 89/2012 Sb., občanský zákoník' },
  // Předpisy pro technické zprávy a specifikace (agent je čte nástrojem predpis_hledej / predpis_ustanoveni, do dotazu se nevkládají)
  sz: { stale: '/sb/2021/283', nazev: 'Zákon č. 283/2021 Sb., stavební zákon', tz: true },
  v146: { stale: '/sb/2024/146', nazev: 'Vyhláška č. 146/2024 Sb., o požadavcích na výstavbu', tz: true },
  v131: { stale: '/sb/2024/131', nazev: 'Vyhláška č. 131/2024 Sb., o dokumentaci staveb', tz: true },
  bozp: { stale: '/sb/2006/309', nazev: 'Zákon č. 309/2006 Sb., o zajištění dalších podmínek BOZP', tz: true },
  nv591: { stale: '/sb/2006/591', nazev: 'Nařízení vlády č. 591/2006 Sb., o minimálních požadavcích na BOZP na staveništích', tz: true },
  nv362: { stale: '/sb/2005/362', nazev: 'Nařízení vlády č. 362/2005 Sb., o BOZP při práci ve výškách', tz: true },
  zp: { stale: '/sb/2006/262', nazev: 'Zákon č. 262/2006 Sb., zákoník práce', tz: true },
  vtz: { stale: '/sb/2021/250', nazev: 'Zákon č. 250/2021 Sb., o bezpečnosti práce v souvislosti s provozem vyhrazených technických zařízení', tz: true },
  nv190: { stale: '/sb/2022/190', nazev: 'Nařízení vlády č. 190/2022 Sb., o vyhrazených technických elektrických zařízeních', tz: true },
  nv191: { stale: '/sb/2022/191', nazev: 'Nařízení vlády č. 191/2022 Sb., o vyhrazených technických tlakových zařízeních', tz: true },
  nv192: { stale: '/sb/2022/192', nazev: 'Nařízení vlády č. 192/2022 Sb., o vyhrazených technických zdvihacích zařízeních', tz: true },
  nv193: { stale: '/sb/2022/193', nazev: 'Nařízení vlády č. 193/2022 Sb., o vyhrazených technických plynových zařízeních', tz: true },
  v194: { stale: '/sb/2022/194', nazev: 'Vyhláška č. 194/2022 Sb., o odborné způsobilosti v elektrotechnice', tz: true },
  tpv: { stale: '/sb/1997/22', nazev: 'Zákon č. 22/1997 Sb., o technických požadavcích na výrobky', tz: true },
  odpady: { stale: '/sb/2020/541', nazev: 'Zákon č. 541/2020 Sb., o odpadech', tz: true },
  metr: { stale: '/sb/1990/505', nazev: 'Zákon č. 505/1990 Sb., o metrologii', tz: true },
  v345m: { stale: '/sb/2002/345', nazev: 'Vyhláška č. 345/2002 Sb., měřidla k povinnému ověřování', tz: true },
  po: { stale: '/sb/1985/133', nazev: 'Zákon č. 133/1985 Sb., o požární ochraně', tz: true },
  v246: { stale: '/sb/2001/246', nazev: 'Vyhláška č. 246/2001 Sb., o požární prevenci', tz: true },
};

// ───────── druhy, režimy a dokumenty (stejné klíče má app.js) ─────────
export const DRUHY = { stavba: 'Stavební práce', dodavky: 'Dodávky', sluzby: 'Služby' };
export const REZIMY = { vzmr: 'Veřejná zakázka malého rozsahu', podlimit: 'Podlimitní veřejná zakázka', nadlimit: 'Nadlimitní veřejná zakázka' };

const K_ZADANI = ['zadavaci dokumentace', 'zadavaci podminky', 'technick', 'kvalifikac', 'zpusobilost', 'hodnocen', 'kriteri', 'jistot', 'variant', 'poddodav', 'vysvetleni', 'vyhrazen', 'obchodni', 'lhut', 'nabid', 'mimoradne nizk', 'prohlidk', 'odpovedne', 'casti', 'elektronick'];

export const DOKUMENTY = {
  zd: { nazev: 'Zadávací dokumentace', klice: K_ZADANI, dalsi: ['v169', 'v260'],
    osnova: 'Identifikace zadavatele a VZ; předmět a rozsah plnění (CPV, místo, doba); předpokládaná hodnota; zadávací postup a režim; technické podmínky; obchodní a platební podmínky; kvalifikace (základní, profesní, ekonomická, technická) a způsob prokázání; hodnoticí kritéria a metoda hodnocení; poddodavatelé; jistota (je-li); varianty; vysvětlení a změny ZD; prohlídka místa plnění; lhůta, způsob a forma podání nabídek (elektronický nástroj); otevírání nabídek; zadávací lhůta; další podmínky (odpovědné zadávání – sociální, environmentální, inovace); přílohy.' },
  vyzva: { nazev: 'Výzva k podání nabídek', klice: [...K_ZADANI, 'vyzv', 'zjednodusene'], dalsi: ['v169'],
    osnova: 'Zadavatel a kontaktní osoba; název a předmět VZ; režim (VZMR mimo zákon / zjednodušené podlimitní řízení); předpokládaná hodnota; doba a místo plnění; požadavky na kvalifikaci; hodnoticí kritéria; obsah nabídky; lhůta a způsob podání; obchodní podmínky / návrh smlouvy; vyhrazená práva zadavatele; přílohy.' },
  ts: { nazev: 'Technická specifikace', klice: ['technick', 'norm', 'stitk', 'zkusebn', 'ekvivalent', 'specifikac', 'variant', 'odpovedne'], dalsi: ['v169'],
    osnova: 'Účel a rozsah; popis stávajícího stavu; technické požadavky (výkonové a funkční, parametry s jednotkami a tolerancemi, minimální/maximální hodnoty); odkazy na normy a technické dokumenty s doložkou „nebo rovnocenné“; zkoušky, revize a doklady; dokumentace k předání; záruky a servis; požadavky na BOZP a životní prostředí; seznam příloh.' },
  soupis: { nazev: 'Soupis prací / výkaz výměr', klice: ['technick', 'soupis', 'stavebni prace', 'projektov', 'specifikac'], dalsi: ['v169'], jenTabulka: true,
    osnova: 'Členění podle vyhlášky č. 169/2016 Sb.: stavební objekty a provozní soubory, oddíly (HSV, PSV, M, VRN, ON), položky s číslem, kódem, popisem, měrnou jednotkou a množstvím, výpočet výměr, jednotkové ceny k ocenění dodavatelem. Výstup jako tabulka (lze stáhnout do Excelu).' },
  phz: { nazev: 'Předpokládaná hodnota', klice: ['predpokladan', 'limit', 'maleho rozsahu', 'casti', 'ramcov', 'dynamick', 'opakujic', 'pravideln'], dalsi: [],
    osnova: 'Předmět; metoda stanovení (průzkum trhu, ceny obvyklé, ceníky, rozpočet projektanta, předchozí plnění); sčítání stejných a obdobných plnění a dělení na části; doba plnění a opce; výsledná hodnota bez DPH; určení režimu (VZMR / podlimitní / nadlimitní) podle aktuálních limitů; záznam o stanovení.' },
  kval: { nazev: 'Kvalifikace a čestná prohlášení', klice: ['kvalifikac', 'zpusobilost', 'prokaz', 'doklad', 'jine osoby', 'seznam kvalifikovan', 'certifik', 'cestn', 'referenc', 'profesn', 'ekonomick', 'zahranicn'], dalsi: [],
    osnova: 'Základní způsobilost; profesní způsobilost; ekonomická kvalifikace (je-li požadována); technická kvalifikace (seznam významných dodávek/služeb/prací, osvědčení, osoby, technické vybavení) s minimálními úrovněmi přiměřenými předmětu; způsob prokázání a pravost dokladů; prokázání jinou osobou; vzor čestného prohlášení.' },
  hodnoceni: { nazev: 'Hodnoticí kritéria', klice: ['hodnocen', 'kriteri', 'cena', 'nakladov', 'zivotniho cyklu', 'mimoradne nizk', 'kvalit', 'odpovedne'], dalsi: [],
    osnova: 'Ekonomická výhodnost (cena / náklady životního cyklu / poměr kvality a ceny); dílčí kritéria s vahami; metoda hodnocení a vzorce; hodnocení kvalitativních kritérií (stupnice, popis bodování); postup při shodě; posouzení mimořádně nízké nabídkové ceny.' },
  smlouva: { nazev: 'Návrh smlouvy', klice: ['obchodni', 'smlouv', 'zmen', 'vyhrazen', 'poddodav', 'fakturac', 'zavazk', 'ukonceni', 'uverejn'], dalsi: [], oz: true,
    osnova: 'Smluvní strany; předmět; doba a místo plnění; cena a platební podmínky (fakturace, splatnost); předání a převzetí; jakost a záruka; vady a reklamace; sankce; pojištění; poddodavatelé; vyhrazené změny závazku; ukončení smlouvy; uveřejnění v registru smluv; závěrečná ustanovení; přílohy.' },
  zprava: { nazev: 'Zpráva o hodnocení / oznámení o výběru', klice: ['posouzeni', 'hodnocen', 'vyber', 'oznameni', 'zprav', 'vylouc', 'otevirani', 'objasneni', 'komis', 'dokumentace o zadavacim', 'uzavreni smlouvy', 'vybrany dodavatel', 'mimoradne nizk'], dalsi: ['v345'],
    osnova: 'Identifikace VZ; seznam nabídek; posouzení splnění podmínek účasti; vyloučení s odůvodněním; hodnocení podle kritérií s popisem bodování; výsledné pořadí; vybraný dodavatel; poučení (lhůta pro námitky, je-li); podpisy komise / zadavatele.' },
  zruseni: { nazev: 'Zrušení zadávacího řízení', klice: ['zruseni', 'oznameni', 'zprav', 'dokumentace o zadavacim', 'namitk'], dalsi: ['v345'],
    osnova: 'Identifikace VZ; důvod zrušení s odkazem na konkrétní ustanovení; odůvodnění; poučení; oznámení účastníkům a uveřejnění.' },
  vysvetleni: { nazev: 'Vysvětlení / změna zadávací dokumentace', klice: ['vysvetleni', 'zmen', 'doplneni', 'lhut', 'zadavaci dokumentace', 'zadavaci podminky'], dalsi: [],
    osnova: 'Číslo vysvětlení; znění dotazu (anonymizovaně); odpověď zadavatele; případná změna nebo doplnění ZD; dopad na lhůtu pro podání nabídek (prodloužení); způsob uveřejnění.' },
  namitky: { nazev: 'Rozhodnutí o námitkách', klice: ['namitk', 'prezkum', 'pozastav', 'uzavreni smlouvy', 'lhut', 'vylouc', 'zruseni'], dalsi: [],
    osnova: 'Identifikace stěžovatele a VZ; včasnost a přípustnost; obsah námitek; vypořádání každého bodu s odůvodněním; výrok (vyhovuje / odmítá); poučení o návrhu k ÚOHS a lhůtě.' },
};

const K_REZIM = {
  vzmr: ['maleho rozsahu'],
  podlimit: ['podlimitni', 'zjednodusene'],
  nadlimit: ['nadlimitni', 'otevrene rizeni', 'uzsi rizeni', 'jednaci', 'predbezne oznameni'],
};
const K_DRUH = { stavba: ['stavebni prace'], dodavky: ['dodavk'], sluzby: ['sluzb'] };
const K_VZDY = ['zasady zadavani', 'zadavatel', 'predpokladana hodnota', 'zadavaci podminky', 'podminky ucasti', 'stret zajmu', 'zakladni pojmy', 'vymezeni pojmu'];

// ───────── pomocné funkce ─────────
const bezDiakritiky = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function xhtmlNaText(h) {
  return String(h || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ').replace(/<\/(tr|p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ent[e.toLowerCase()] ?? m))
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

let schemaHotovo = false;
async function schema(env) {
  if (schemaHotovo) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS leg_predpisy (id TEXT PRIMARY KEY, zneni TEXT, citace TEXT, ucinnost TEXT, stazeno INTEGER NOT NULL DEFAULT 0,
      overeno INTEGER NOT NULL DEFAULT 0, novy TEXT, stranka INTEGER NOT NULL DEFAULT 0, stranek INTEGER NOT NULL DEFAULT 0, chyba TEXT, zdroj TEXT)`),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS leg_data (id TEXT NOT NULL, i INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, i))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS leg_zamek (id TEXT PRIMARY KEY, do INTEGER NOT NULL)'),
    env.DB.prepare("INSERT OR IGNORE INTO leg_zamek (id, do) VALUES ('z', 0)"),
  ]);
  schemaHotovo = true;
}

async function esbirka(env, cesta) {
  const zdroje = env.ESBIRKA_KLIC ? [[API, { 'esel-api-access-key': env.ESBIRKA_KLIC }], [CACHE, {}]] : [[CACHE, {}]];
  let posledni;
  for (const [zaklad, hl] of zdroje) {
    try {
      const r = await fetch(zaklad + cesta, { headers: { accept: 'application/json', 'user-agent': 'PushButtON (+https://ai.pushbutton.cz)', ...hl } });
      if (!r.ok) throw new Error(`e-Sbírka vrátila ${r.status}`);
      return { data: await r.json(), zdroj: zaklad === API ? 'api' : 'cache' };
    } catch (e) { posledni = e; }
  }
  throw posledni;
}
const enc = (stale) => encodeURIComponent(stale);

// Rozdělí fragmenty jedné stránky na paragrafy / přílohy. stav drží rozpracovaný paragraf a nadpisy mezi stránkami.
const UROVNE = ['cast', 'hlava', 'dil', 'oddil', 'pododdil'];
function zpracujFragmenty(seznam, stav) {
  const hotove = [];
  stav.uroven = stav.uroven || {};
  for (const f of seznam || []) {
    const typ = f.kodTypuFragmentu || '';
    const hl = Number(f.hloubka) || 0;
    const text = xhtmlNaText(f.xhtml);
    const uroven = typ.toLowerCase();
    if (UROVNE.includes(uroven)) {
      if (stav.p) { hotove.push(stav.p); stav.p = null; }
      for (const u of UROVNE.slice(UROVNE.indexOf(uroven))) delete stav.uroven[u];
      stav.uroven[uroven] = text;
      stav.ceka = uroven; stav.nadpisPred = '';
      continue;
    }
    if (/^Nadpis/i.test(typ)) {
      if (stav.ceka && stav.ceka !== 'paragraf') { stav.uroven[stav.ceka] += ' ' + text; stav.ceka = null; continue; }
      if (stav.p && stav.ceka === 'paragraf') { stav.p.n = text; stav.ceka = null; continue; }
      if (stav.p && hl > stav.pHloubka) { stav.p.t += (stav.p.t ? '\n' : '') + text; continue; }
      if (stav.p) { hotove.push(stav.p); stav.p = null; }
      stav.nadpisPred = text; // společný nadpis nad skupinou paragrafů
      continue;
    }
    if (/^Paragraf$/i.test(typ) || /^(Priloha|Clanek)/i.test(typ)) {
      if (stav.p) hotove.push(stav.p);
      const cislo = (text.match(/§\s*([0-9]+[a-z]?)/i) || (f.zkracenaCitace || '').match(/§\s*([0-9]+[a-z]?)/i) || [])[1];
      const priloha = /^Priloha/i.test(typ);
      stav.p = { c: priloha ? '' : (cislo || ''), o: priloha || !cislo ? text || 'Příloha' : `§ ${cislo}`, n: stav.nadpisPred || '', u: UROVNE.map((u) => stav.uroven[u]).filter(Boolean).join(' › '), t: '' };
      stav.pHloubka = hl; stav.nadpisPred = ''; stav.ceka = 'paragraf';
      continue;
    }
    if (!text || /^(Virtual|Prefix)/i.test(typ)) continue;
    if (stav.p) { stav.p.t += (stav.p.t ? '\n' : '') + text; stav.ceka = null; }
  }
  return hotove;
}

async function ulozCasti(env, klic, obsah) {
  const p = [env.DB.prepare('DELETE FROM leg_data WHERE id = ?').bind(klic)];
  for (let i = 0, n = 0; i < obsah.length; i += CAST, n++) p.push(env.DB.prepare('INSERT INTO leg_data (id, i, data) VALUES (?, ?, ?)').bind(klic, n, obsah.slice(i, i + CAST)));
  await env.DB.batch(p);
}
async function nactiCasti(env, klic) {
  const { results } = await env.DB.prepare('SELECT data FROM leg_data WHERE id = ? ORDER BY i').bind(klic).all();
  return results.length ? results.map((r) => r.data).join('') : null;
}

// Jeden krok aktualizace: ověření verze nebo stažení jedné stránky. Vrací false, když není co dělat.
export async function krokAktualizace(env, vynutit = false) {
  await schema(env);
  const { results } = await env.DB.prepare('SELECT * FROM leg_predpisy').all();
  const stavy = Object.fromEntries(results.map((r) => [r.id, r]));
  const ted = Date.now();

  // 1) rozpracované stahování
  for (const id of Object.keys(PREDPISY)) {
    const s = stavy[id];
    if (s?.novy && s.stranka < s.stranek) return await stahniStranku(env, id, s);
  }
  // 2) ověření, zda nevyšlo nové znění
  for (const [id, p] of Object.entries(PREDPISY)) {
    const s = stavy[id];
    if (s && !vynutit && ted - s.overeno < KONTROLA_PO) continue;
    try {
      const { data, zdroj } = await esbirka(env, `/dokumenty-sbirky/${enc(p.stale)}`);
      const zneni = data.staleUrl || p.stale;
      const citace = data.uplnaCitace || p.nazev;
      const ucinnost = data.datumUcinnostiZneniOd || data.datumUcinnostiOd || '';
      if (s && s.zneni === zneni && !vynutit) {
        await env.DB.prepare('UPDATE leg_predpisy SET overeno = ?, chyba = NULL, zdroj = ? WHERE id = ?').bind(ted, zdroj, id).run();
      } else {
        await env.DB.prepare(`INSERT INTO leg_predpisy (id, overeno, novy, stranka, stranek, citace, ucinnost, zdroj) VALUES (?1, ?2, ?3, 0, 1, ?4, ?5, ?6)
          ON CONFLICT(id) DO UPDATE SET overeno = ?2, novy = ?3, stranka = 0, stranek = 1, chyba = NULL, zdroj = ?6`)
          .bind(id, ted, JSON.stringify({ zneni, citace, ucinnost }), citace, ucinnost, zdroj).run();
        await env.DB.prepare('DELETE FROM leg_data WHERE id LIKE ?').bind(id + '#novy%').run();
      }
    } catch (e) {
      await env.DB.prepare(`INSERT INTO leg_predpisy (id, overeno, chyba) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET overeno = ?2, chyba = ?3`)
        .bind(id, ted, String(e.message || e).slice(0, 300)).run();
    }
    return true;
  }
  return false;
}

async function stahniStranku(env, id, s) {
  const novy = JSON.parse(s.novy);
  try {
    const { data } = await esbirka(env, `/dokumenty-sbirky/${enc(novy.zneni)}/fragmenty?cisloStranky=${s.stranka}`);
    const stav = s.stranka ? JSON.parse((await nactiCasti(env, id + '#novy-stav')) || '{}') : {};
    const hotove = zpracujFragmenty(data.seznam, stav);
    const stranek = Math.max(1, Number(data.pocetStranek) || 1);
    const posledni = s.stranka + 1 >= stranek;
    if (posledni && stav.p) { hotove.push(stav.p); stav.p = null; }
    const dosud = s.stranka ? JSON.parse((await nactiCasti(env, id + '#novy')) || '[]') : [];
    const vse = dosud.concat(hotove);
    if (posledni) {
      await ulozCasti(env, id, JSON.stringify(vse));
      await env.DB.batch([
        env.DB.prepare('DELETE FROM leg_data WHERE id = ? OR id = ?').bind(id + '#novy', id + '#novy-stav'),
        env.DB.prepare('UPDATE leg_predpisy SET zneni = ?, citace = ?, ucinnost = ?, stazeno = ?, novy = NULL, stranka = ?, stranek = ?, chyba = NULL WHERE id = ?')
          .bind(novy.zneni, novy.citace, novy.ucinnost, Date.now(), stranek, stranek, id),
      ]);
      cache.delete(id);
    } else {
      await ulozCasti(env, id + '#novy', JSON.stringify(vse));
      await ulozCasti(env, id + '#novy-stav', JSON.stringify(stav));
      await env.DB.prepare('UPDATE leg_predpisy SET stranka = ?, stranek = ?, chyba = NULL WHERE id = ?').bind(s.stranka + 1, stranek, id).run();
    }
  } catch (e) {
    await env.DB.prepare('UPDATE leg_predpisy SET chyba = ? WHERE id = ?').bind(String(e.message || e).slice(0, 300), id).run();
  }
  return true;
}

// Cron: kroky, dokud je čas (každá stránka je uložená samostatně, takže přerušení nevadí)
// Zámek v D1 zajistí, že stahování neběží dvakrát současně (cron + dotaz uživatele)
export async function aktualizuj(env, limitMs = 25000) {
  if (!env.DB) return;
  await schema(env);
  const start = Date.now();
  const z = await env.DB.prepare("UPDATE leg_zamek SET do = ? WHERE id = 'z' AND do < ?").bind(start + limitMs + 30000, start).run();
  if (!z.meta?.changes) return;
  try {
    let n = 0;
    while (Date.now() - start < limitMs && n < 60) { n++; if (!(await krokAktualizace(env))) break; }
  } finally {
    await env.DB.prepare("UPDATE leg_zamek SET do = 0 WHERE id = 'z'").run();
  }
}

// ───────── výběr ustanovení do dotazu ─────────
const cache = new Map(); // id → { zneni, paragrafy }
async function paragrafy(env, id) {
  const s = await env.DB.prepare('SELECT zneni, citace, ucinnost, stazeno FROM leg_predpisy WHERE id = ?').bind(id).first();
  if (!s?.stazeno) return null;
  const c = cache.get(id);
  if (c && c.zneni === s.zneni) return c;
  const data = await nactiCasti(env, id);
  if (!data) return null;
  const v = { ...s, paragrafy: JSON.parse(data) };
  cache.set(id, v);
  return v;
}
// ───────── předpisy pro nástroje agenta (hledání a čtení ustanovení na vyžádání) ─────────
export { paragrafy, bezDiakritiky };

// Libovolný předpis Sbírky („183/2006“, „/sb/2006/183“): z katalogu, nebo jednorázově stažený z e-Sbírky a uložený do D1
export async function predpisPodleOznaceni(env, oznaceni) {
  await schema(env);
  const o = String(oznaceni || '').trim().toLowerCase();
  if (PREDPISY[o]) return { id: o, ...(await paragrafy(env, o)) };
  const m = o.match(/(\d{1,4})\s*\/\s*(\d{4})/) || o.match(/sb\/(\d{4})\/(\d{1,4})/);
  if (!m) return null;
  const [cislo, rok] = o.includes('sb/') ? [m[2], m[1]] : [m[1], m[2]];
  const stale = `/sb/${rok}/${cislo}`;
  const zKatalogu = Object.entries(PREDPISY).find(([, p]) => p.stale === stale);
  if (zKatalogu) { const v = await paragrafy(env, zKatalogu[0]); if (v) return { id: zKatalogu[0], ...v }; }
  const id = 'x' + stale;
  const s = await env.DB.prepare('SELECT stazeno, overeno FROM leg_predpisy WHERE id = ?').bind(id).first();
  if (s?.stazeno && Date.now() - s.overeno < 7 * 24 * 3600 * 1000) return { id, ...(await paragrafy(env, id)) };
  // stažení: aktuální znění + nejvýš 6 stránek fragmentů (běžná vyhláška má 1–2)
  const { data, zdroj } = await esbirka(env, `/dokumenty-sbirky/${enc(stale)}`);
  const zneni = data.staleUrl || stale;
  const stav = {}; let vse = [];
  for (let st = 0, stranek = 1; st < Math.min(stranek, 6); st++) {
    const { data: f } = await esbirka(env, `/dokumenty-sbirky/${enc(zneni)}/fragmenty?cisloStranky=${st}`);
    stranek = Math.max(1, Number(f.pocetStranek) || 1);
    vse = vse.concat(zpracujFragmenty(f.seznam, stav));
  }
  if (stav.p) vse.push(stav.p);
  if (!vse.length) return null;
  await ulozCasti(env, id, JSON.stringify(vse));
  await env.DB.prepare(`INSERT INTO leg_predpisy (id, zneni, citace, ucinnost, stazeno, overeno, zdroj) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)
    ON CONFLICT(id) DO UPDATE SET zneni = ?2, citace = ?3, ucinnost = ?4, stazeno = ?5, overeno = ?5, zdroj = ?6, chyba = NULL`)
    .bind(id, zneni, data.uplnaCitace || `Předpis č. ${cislo}/${rok} Sb.`, data.datumUcinnostiZneniOd || data.datumUcinnostiOd || '', Date.now(), zdroj).run();
  cache.delete(id);
  return { id, ...(await paragrafy(env, id)) };
}

const vypis = (pp) => pp.map((p) => `${p.o}${p.n ? ' – ' + p.n : ''}\n${p.t}`).join('\n\n');
const vRozsahu = (p, od, doo) => { const n = parseInt(p.c, 10); return n >= od && n <= doo; };

function vyberZzvz(pp, vz, dotaz) {
  const d = DOKUMENTY[vz.dokument];
  const klice = [...K_VZDY, ...(d?.klice || []), ...(K_REZIM[vz.rezim] || []), ...(K_DRUH[vz.druh] || [])].map(bezDiakritiky);
  const slova = bezDiakritiky(dotaz).split(/[^a-z0-9]+/).filter((w) => w.length >= 6).slice(0, 30);
  const skore = pp.map((p, i) => {
    const nadpis = bezDiakritiky(p.n), cast = bezDiakritiky(p.u);
    let s = 0;
    for (const k of klice) { if (nadpis.includes(k)) s += 3; else if (cast.includes(k)) s += 1; }
    for (const w of slova) if (nadpis.includes(w.slice(0, 7))) s += 1;
    if (vz.rezim === 'vzmr' && bezDiakritiky(p.t).includes('maleho rozsahu')) s += 1;
    if (/^(1|2|3|4|5|6|14|16|27|31)$/.test(p.c)) s += 2; // úvodní vymezení pojmů a režimů
    return { i, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const vybrane = [];
  let delka = 0;
  for (const { i } of skore) {
    const l = pp[i].t.length + 80;
    if (delka + l > MAX_ZZVZ) continue;
    vybrane.push(i); delka += l;
  }
  return vybrane.sort((a, b) => a - b).map((i) => pp[i]);
}

// Vrací { bloky, system, chybi } pro vložení do dotazu; vz = { druh, dokument, rezim }
export async function balicekVz(env, vz, dotaz = '') {
  if (!env.DB) return { bloky: [], system: '', chybi: ['databáze'] };
  await schema(env);
  const d = DOKUMENTY[vz?.dokument];
  const druh = DRUHY[vz?.druh];
  if (!d || !druh) return null;
  const rezim = REZIMY[vz.rezim] || '';
  const bloky = [], pouzite = [], chybi = [];

  const zzvz = await paragrafy(env, 'zzvz');
  if (zzvz) {
    const vyber = vyberZzvz(zzvz.paragrafy, vz, dotaz);
    bloky.push(dokumentBlok(`${zzvz.citace || PREDPISY.zzvz.nazev} – vybraná ustanovení`, vypis(vyber), zzvz));
    pouzite.push(`${PREDPISY.zzvz.nazev} (${vyber.length} ustanovení, znění účinné od ${zzvz.ucinnost || '?'})`);
  } else chybi.push(PREDPISY.zzvz.nazev);

  const dalsi = ['nv172', ...d.dalsi.filter((x) => x !== 'v169' || vz.druh === 'stavba')];
  if (vz.rezim && vz.rezim !== 'vzmr' && ['zd', 'zprava', 'zruseni'].includes(vz.dokument) && !dalsi.includes('v345')) dalsi.push('v345');
  for (const id of dalsi) {
    const p = await paragrafy(env, id);
    if (!p) { chybi.push(PREDPISY[id].nazev); continue; }
    bloky.push(dokumentBlok(p.citace || PREDPISY[id].nazev, vypis(p.paragrafy), p));
    pouzite.push(`${PREDPISY[id].nazev} (znění účinné od ${p.ucinnost || '?'})`);
  }
  if (d.oz) {
    const oz = await paragrafy(env, 'oz');
    if (oz) {
      const [od, doo, typ] = vz.druh === 'dodavky' ? [2079, 2133, 'kupní smlouva'] : [2586, 2635, 'smlouva o dílo'];
      bloky.push(dokumentBlok(`${oz.citace || PREDPISY.oz.nazev} – ${typ} (§ ${od}–${doo})`, vypis(oz.paragrafy.filter((p) => vRozsahu(p, od, doo))), oz));
      pouzite.push(`${PREDPISY.oz.nazev} – ${typ}`);
    } else chybi.push(PREDPISY.oz.nazev);
  }

  const system = `## Veřejné zakázky (PushButtON)
Uživatel připravuje dokument: **${d.nazev}** · druh zakázky: **${druh}**${rezim ? ` · režim: **${rezim}**` : ' · režim zatím neuvedl'}.

Postupuj podle aktuálního znění předpisů, které máš v podkladech z e-Sbírky:
${pouzite.map((x) => '- ' + x).join('\n') || '- (podklady se zatím načítají)'}
${chybi.length ? `\nTyto předpisy se zatím nepodařilo načíst: ${chybi.join('; ')}. U nich vycházej z obecné znalosti a výslovně uveď, že je nutné ověřit aktuální znění na e-sbirka.cz.` : ''}

Pravidla:
1. Každý požadavek, lhůtu a povinnost opři o konkrétní ustanovení (např. „§ 37 odst. 1 ZZVZ“). Cituj jen ustanovení, která jsou v podkladech nebo která s jistotou znáš; nic si nevymýšlej.
2. Finanční limity a lhůty ber z podkladů (nařízení vlády a ZZVZ v aktuálním znění), ne z paměti.
3. Režim zakázky: když ho uživatel neuvedl a nejde odvodit z předpokládané hodnoty, zeptej se na ni dřív, než začneš psát. U VZMR rozliš, zda jde o zakázku mimo zadávací řízení (§ 31 ZZVZ, platí zásady § 6) nebo o dobrovolné zadávací řízení.
4. Technické normy (ČSN, ČSN EN, ISO): uváděj jen číslo a název normy, kterou s jistotou znáš, a vždy s doložkou „nebo rovnocenné“ (odkazy na normy v ZZVZ). Text norem nemáš k dispozici – u norem připiš „ověřit platnost v ČSN online“. Neznáš-li přesné číslo normy, popiš požadavek funkčně a do poznámky pod čarou uveď, kterou oblast norem je třeba ověřit.
5. Nediskriminuj: žádné značky, obchodní názvy ani parametry šité na jednoho výrobce, kvalifikace přiměřená předmětu a hodnotě zakázky.
6. Údaje, které neznáš (zadavatel, hodnota, termíny, místo plnění), nevynechávej a nepiš místo nich [doplnit]: navrhni obvyklou hodnotu (např. lhůtu podle zákona, běžnou dobu plnění) a označ ji poznámkou pod čarou s vysvětlením, z čeho vychází. Bez předmětu a předpokládané hodnoty se zeptej, vždy se 2–3 návrhy.
7. Doporučená osnova dokumentu: ${d.osnova}${d.jenTabulka ? '\n8. Položky piš jako Markdown tabulku se sloupci: Č. | Kód | Popis položky | MJ | Množství | Jedn. cena | Celkem.' : ''}
Na konci dokumentu (nebo odpovědi) uveď krátce, z jakých předpisů a znění vycházíš. Upozorni jednou větou, že za soulad zadávací dokumentace se zákonem odpovídá zadavatel.`;

  return { bloky, system, chybi };
}

function dokumentBlok(titul, text, p) {
  return { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text || '(prázdné)' }, title: titul.slice(0, 250), context: `Úplné znění z e-Sbírky, účinné od ${p.ucinnost || '?'} (${p.zneni || ''}).` };
}

// ───────── API pro administraci: stav a ruční obnovení ─────────
export async function obsluzLegislativu(req, env, { jeSpravce }) {
  const url = new URL(req.url);
  if (url.pathname !== '/api/admin/legislativa') return null;
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (!(await jeSpravce())) return json({ chyba: 'Nesprávné heslo.' }, 401);
  if (!env.DB) return json({ chyba: 'Chybí databáze D1 (binding DB).' }, 500);
  await schema(env);
  if (req.method === 'POST') {
    // ruční obnovení: ověří verze všech předpisů a stáhne, co je nové; {vse:true} stáhne vše znovu
    let v = {}; try { v = await req.json(); } catch {}
    await env.DB.prepare(v.vse ? 'UPDATE leg_predpisy SET overeno = 0, zneni = NULL' : 'UPDATE leg_predpisy SET overeno = 0').run();
    await aktualizuj(env, 25000);
  }
  const { results } = await env.DB.prepare('SELECT id, zneni, citace, ucinnost, stazeno, overeno, novy, stranka, stranek, chyba, zdroj FROM leg_predpisy').all();
  return json({
    klic: !!env.ESBIRKA_KLIC,
    predpisy: Object.entries(PREDPISY).map(([id, p]) => {
      const s = results.find((r) => r.id === id) || {};
      return { id, nazev: p.nazev, zneni: s.zneni || null, ucinnost: s.ucinnost || null, stazeno: s.stazeno || 0, overeno: s.overeno || 0, stahuje: s.novy ? `${s.stranka}/${s.stranek}` : null, chyba: s.chyba || null, zdroj: s.zdroj || null };
    }),
  });
}
