// PushButtON — serverová část (Cloudflare Worker)
// Drží API klíč v tajnosti a přeposílá dotazy z prohlížeče do Claude API.
// Statické soubory (stránka) obsluhuje Cloudflare z ./public.

import { obsluzUcty, ucetZTokenu, odectiKredit, vratKredit, jeNeomezeny } from './ucty.js';
import { obsluzAgenty, podkladyAgenta } from './agenti.js';
import { obsluzPlatby } from './platby.js';
import { obsluzLegislativu, balicekVz, aktualizuj, KREDITY_VZ } from './legislativa.js';
import { obsluzMcp, nastrojeProDotaz, MCP_BETA } from './nastroje.js';
import { agentniStream } from './stream.js';

const MODELY = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];
const VYCHOZI_MODEL = 'claude-sonnet-5-5';
const MAX_TOKENU = 32000; // odpovědi se streamují, takže delší limit nevadí
const MAX_VELIKOST = 30 * 1024 * 1024; // 30 MB – Claude API přijme nejvýš 32 MB

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function hash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return new Uint8Array(buf);
}

// Porovnání hesla v konstantním čase (přes otisky stejné délky)
async function hesloSedi(zadane, env) {
  if (!env.APP_HESLO) return false;
  const a = await hash(zadane || '');
  const b = await hash(env.APP_HESLO);
  let rozdil = 0;
  for (let i = 0; i < a.length; i++) rozdil |= a[i] ^ b[i];
  return rozdil === 0;
}

async function overHeslo(req, env) {
  const ok = await hesloSedi(req.headers.get('x-heslo'), env);
  if (!ok) await new Promise((r) => setTimeout(r, 800)); // zpomalení hádání hesla
  return ok;
}

// Podklady agenta se vloží před obsah první zprávy uživatele (stejná předpona = levnější díky cachování)
// Vlastní API klíč z těla požadavku (ne z hlavičky, aby se nedostal do logů). Kontroluje jen tvar, platnost ověří Anthropic.
function vlastniKlic(k) {
  k = String(k || '').trim();
  return /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(k) ? k : null;
}
function sPodklady(zpravy, bloky) {
  const out = zpravy.slice();
  const i = out.findIndex((z) => z && z.role === 'user');
  if (i < 0) return out;
  const obsah = Array.isArray(out[i].content) ? out[i].content : [{ type: 'text', text: String(out[i].content ?? '') }];
  out[i] = { role: 'user', content: [...bloky, ...obsah] };
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);

    // MCP server s nástroji agentů – volá ho Claude API (MCP connector), ne prohlížeč
    if (url.pathname.startsWith('/mcp/')) { const m = await obsluzMcp(req, env); if (m) return m; }

    // Ověření vlastního API klíče Anthropic (klíč zůstává v prohlížeči uživatele, server ho neukládá)
    if (url.pathname === '/api/ucet/klic-test' && req.method === 'POST') {
      const u = await ucetZTokenu(req, env);
      if (!u || u.stav !== 'aktivni') return json({ chyba: 'Přihlaste se.' }, 401);
      let v = {}; try { v = await req.json(); } catch {}
      const klic = vlastniKlic(v.klic);
      if (!klic) return json({ chyba: 'Klíč nemá správný tvar (začíná „sk-ant-“).' }, 400);
      const r = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/models?limit=1', { headers: { 'x-api-key': klic, 'anthropic-version': '2023-06-01' } });
      return r.ok ? json({ ok: true }) : json({ chyba: r.status === 401 ? 'Anthropic klíč nepřijal – zkontrolujte, že je celý a platný.' : `Anthropic vrátil chybu ${r.status}.` }, 400);
    }

    // Dokoupení kreditů QR platbou (musí být před obsluzUcty, které obsluhuje zbytek /api/ucet*)
    const platby = await obsluzPlatby(req, env, ctx, { jeSpravce: () => overHeslo(req, env), ucetZTokenu });
    if (platby) return platby;

    // Účty s kredity (registrace, přihlášení, schvalování, správa)
    const ucty = await obsluzUcty(req, env, ctx, { jeSpravce: () => overHeslo(req, env) });
    if (ucty) return ucty;

    // Agenti, zdroje informací a vzorové dokumenty (správa na /admin)
    const agenti = await obsluzAgenty(req, env, { jeSpravce: () => overHeslo(req, env), ucetZTokenu });
    if (agenti) return agenti;

    // Legislativa k veřejným zakázkám z e-Sbírky – stav a ruční obnovení (správce)
    const leg = await obsluzLegislativu(req, env, { jeSpravce: () => overHeslo(req, env) });
    if (leg) return leg;

    if (url.pathname === '/api/prihlaseni' && req.method === 'POST') {
      if (!env.APP_HESLO || !env.ANTHROPIC_API_KEY) {
        return json({ chyba: 'Server není nastavený: chybí ANTHROPIC_API_KEY nebo APP_HESLO.' }, 500);
      }
      return (await overHeslo(req, env)) ? json({ ok: true }) : json({ chyba: 'Nesprávné heslo.' }, 401);
    }

    if (url.pathname === '/api/zprava' && req.method === 'POST') {
      // Přístup: správce heslem, nebo účet s kredity (x-token)
      let ucet = null;
      if (req.headers.get('x-token')) {
        ucet = await ucetZTokenu(req, env);
        if (!ucet) return json({ chyba: 'Přihlášení vypršelo. Přihlaste se znovu.' }, 401);
        if (ucet.stav === 'ceka') return json({ chyba: 'Účet ještě čeká na schválení.' }, 403);
        if (ucet.stav !== 'aktivni') return json({ chyba: 'Tento účet není povolený.' }, 403);
      } else if (!(await overHeslo(req, env))) return json({ chyba: 'Nesprávné heslo.' }, 401);
      if (!env.ANTHROPIC_API_KEY) return json({ chyba: 'Na serveru chybí ANTHROPIC_API_KEY.' }, 500);

      const delka = Number(req.headers.get('content-length') || 0);
      if (delka > MAX_VELIKOST) return json({ chyba: 'Přílohy jsou dohromady větší než 30 MB.' }, 413);

      let vstup;
      try { vstup = await req.json(); } catch { return json({ chyba: 'Neplatný požadavek.' }, 400); }
      if (!Array.isArray(vstup.messages) || !vstup.messages.length) return json({ chyba: 'Chybí zpráva.' }, 400);

      let model = MODELY.includes(vstup.model) ? vstup.model : VYCHOZI_MODEL;

      // Agent: vlastní pokyny + podklady (zdroje a vzory) vložené serverem na začátek konverzace
      let agent = null;
      if (vstup.agent && vstup.ucel !== 'nazev') {
        agent = await podkladyAgenta(env, vstup.agent, !ucet);
        if (agent?.chyba) return json({ chyba: agent.chyba }, 404);
        if (agent) {
          if (agent.agent.model) model = agent.agent.model;
          if (agent.agent.web === 'zapnuto' && !vstup.web) vstup.web = { max_uses: 5 };
          if (agent.agent.web === 'vypnuto') vstup.web = null;
        }
      }
      // Veřejné zakázky: aktuální znění předpisů z e-Sbírky podle druhu zakázky a typu dokumentu
      let vz = null;
      if (vstup.vz && typeof vstup.vz === 'object' && vstup.ucel !== 'nazev') {
        const prvni = vstup.messages.find((m) => m && m.role === 'user');
        const dotaz = typeof prvni?.content === 'string' ? prvni.content : (prvni?.content || []).filter((b) => b?.type === 'text').map((b) => b.text).join(' ');
        vz = await balicekVz(env, { druh: String(vstup.vz.druh || ''), dokument: String(vstup.vz.dokument || ''), rezim: String(vstup.vz.rezim || '') }, dotaz.slice(0, 4000));
        // první použití: legislativa se ještě nestáhla – stáhne se na pozadí
        if (vz?.chybi?.length) ctx.waitUntil(aktualizuj(env, 25000).catch(() => {}));
      }
      // Pojmenování chatu je drobnost – nestojí kredit, ale je omezené na krátký vstup i výstup
      const jenNazev = vstup.ucel === 'nazev';
      if (jenNazev) {
        if (JSON.stringify(vstup.messages).length > 6000) return json({ chyba: 'Příliš dlouhé zadání pro název.' }, 400);
        model = 'claude-haiku-5-5'; vstup.max_tokens = 40; vstup.web = null; vstup.premysleni = false;
      }
      // Vlastní API klíč uživatele: platí si dotazy sám u Anthropicu, kredity se neodečítají a omezení účtu neplatí
      const klicUzivatele = ucet ? vlastniKlic(vstup.vlastniKlic) : null;
      const spatnyKlic = ucet && vstup.vlastniKlic && !klicUzivatele;
      delete vstup.vlastniKlic;
      if (spatnyKlic) return json({ chyba: 'Vlastní API klíč nemá správný tvar. Opravte ho v Nastavení.' }, 400);
      // Účty z NEOMEZENE_UCTY (např. vedoucí) se chovají jako vlastní klíč: bez kreditů a bez omezení
      const omezit = ucet && !klicUzivatele && !jeNeomezeny(env, ucet);
      // Účty bez vlastního klíče: bez modelu Opus, kratší odpovědi, méně hledání
      if (omezit && model === 'claude-opus-5-5') model = VYCHOZI_MODEL;
      const strop = omezit ? 16000 : MAX_TOKENU;
      if (omezit && vstup.web) vstup.web.max_uses = Math.min(Number(vstup.web.max_uses) || 3, 3);

      let kredity = null, cena = 1;
      if (omezit && !jenNazev) {
        cena = Math.max(agent?.agent?.kredity || 1, vz?.bloky?.length ? KREDITY_VZ : 1);
        kredity = await odectiKredit(env, ucet.id, cena);
        if (kredity === null) return json({ chyba: cena > 1 ? `Na dotaz tomuto agentovi potřebujete ${cena} kredity. Dokoupíte je v Nastavení.` : 'Došly vám kredity. Dokoupíte je v Nastavení, nebo tam zadejte vlastní API klíč.', kredity: ucet.kredity }, 402);
      }

      const podklady = [...(vz?.bloky || []), ...(agent?.bloky || [])];
      if (vz?.bloky?.length && !agent?.bloky?.length) podklady.push({ type: 'text', text: '— Konec podkladů (předpisy z e-Sbírky). Níže následuje zpráva uživatele. —' });
      const telo = {
        model,
        max_tokens: Math.min(Number(vstup.max_tokens) || 8000, strop),
        system: [typeof vstup.system === 'string' ? vstup.system.slice(0, 60000) : '', agent?.system || '', vz?.system || ''].filter(Boolean).join('\n\n') || undefined,
        messages: podklady.length ? sPodklady(vstup.messages, podklady) : vstup.messages,
        stream: true,
        // Automatické cachování předpony konverzace (přílohy se v dalších zprávách neplatí znovu v plné ceně)
        cache_control: { type: 'ephemeral' },
      };

      // Rozšířené přemýšlení: shrnutí úvah se streamuje do prohlížeče (blok „Přemýšlení“)
      if (vstup.premysleni) {
        telo.thinking = { type: 'adaptive', display: 'summarized' };
        telo.output_config = { effort: 'high' };
      } else {
        telo.output_config = { effort: model === 'claude-haiku-5-5' ? 'low' : 'medium' };
      }

      // Volitelné hledání na webu (přepínač „Web“)
      if (vstup.web && typeof vstup.web === 'object') {
        const domeny = (x) => (Array.isArray(x) ? x : []).map((d) => String(d).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 20);
        const nastroj = { type: model === 'claude-haiku-5-5' ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: Math.min(Math.max(Number(vstup.web.max_uses) || 3, 1), 10) };
        const povolene = domeny(vstup.web.allowed_domains), blokovane = domeny(vstup.web.blocked_domains);
        if (povolene.length) nastroj.allowed_domains = povolene;
        else if (blokovane.length) nastroj.blocked_domains = blokovane;
        // Pozn.: user_location s country „CZ“ API nepodporuje – preference Česka se řeší pokynem v system promptu.
        telo.tools = [nastroj];
      }

      // Agent s nástroji: archiv, předpisy, registry, Hlídač státu, web a výpočty – pracuje ve smyčce na straně Claude API
      let nastroje = null;
      if (agent?.agent?.nastroje?.zapnuto && !jenNazev) {
        nastroje = await nastrojeProDotaz(env, agent.agent, { zaklad: env.ZAKLAD_URL || url.origin, omezit });
        if (nastroje) {
          if (model === 'claude-haiku-5-5') model = telo.model = VYCHOZI_MODEL; // nástroje s dynamickým filtrováním Haiku neumí
          telo.tools = nastroje.tools;
          if (nastroje.mcp_servers.length) telo.mcp_servers = nastroje.mcp_servers;
          telo.system = [telo.system, nastroje.system].filter(Boolean).join('\n\n');
          telo.max_tokens = Math.max(telo.max_tokens, Math.min(32000, strop));
          if (!vstup.premysleni) telo.output_config = { effort: 'high' };
        }
      }

      // Když model žádost odmítne (stop_reason „refusal“), API ji samo zkusí na záložním modelu
      const hlavicky = { 'x-api-key': klicUzivatele || env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
      const bety = [];
      if (model !== 'claude-haiku-5-5' && !nastroje) { telo.fallbacks = 'default'; bety.push('server-side-fallback-2026-07-01'); }
      if (telo.mcp_servers) bety.push(MCP_BETA);
      if (bety.length) hlavicky['anthropic-beta'] = bety.join(',');

      const odpoved = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/messages', { // ANTHROPIC_URL jen pro lokální testy
        method: 'POST',
        headers: hlavicky,
        body: JSON.stringify(telo),
      });

      if (!odpoved.ok) {
        if (kredity !== null) await vratKredit(env, ucet.id, cena).catch(() => {}); // chyba API kredit nestojí
        let zprava = `Claude API vrátilo chybu ${odpoved.status}.`;
        try { const e = await odpoved.json(); if (e?.error?.message) zprava += ' ' + e.error.message; } catch {}
        if (klicUzivatele) {
          if (odpoved.status === 401) zprava = 'Váš API klíč Anthropic nebyl přijat. Zkontrolujte ho v Nastavení.';
          else if (/credit balance/i.test(zprava)) zprava = 'Na vašem účtu u Anthropicu došel kredit. Dobijete ho na platform.claude.com (Billing).';
          return json({ chyba: zprava, vlastniKlic: true }, [401, 403].includes(odpoved.status) ? 400 : odpoved.status);
        }
        // 401/403 z Claude API znamená problém s API klíčem serveru, ne s přihlášením uživatele
        return json({ chyba: zprava }, [401, 403].includes(odpoved.status) ? 502 : odpoved.status);
      }

      const hl = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' };
      if (kredity !== null) hl['x-kredity'] = String(kredity);
      // Agent: dlouhou práci API přeruší (pause_turn) – server ji sám navazuje, prohlížeč dostane jeden souvislý stream
      if (nastroje) return new Response(agentniStream(odpoved, telo, hlavicky, env, ctx, nastroje.kroku), { headers: hl });
      return new Response(odpoved.body, { headers: hl });
    }

    // Společná paměť (úlohy, soubory, nastavení) v databázi D1 – sdílená mezi zařízeními
    if (url.pathname === '/api/data') {
      if (!(await overHeslo(req, env))) return json({ chyba: 'Nesprávné heslo.' }, 401);
      if (!env.DB) return json({ chyba: 'Chybí databáze D1 (binding DB).' }, 500);
      const TYPY = ['ulohy', 'soubory', 'nastaveni'];
      if (req.method === 'GET') {
        const od = Number(url.searchParams.get('od')) || 0;
        const { results } = await env.DB.prepare('SELECT typ, id, data, upraveno, smazano FROM zaznamy WHERE upraveno > ? ORDER BY upraveno').bind(od).all();
        return json({ ted: Date.now(), zaznamy: results });
      }
      if (req.method === 'POST') {
        let vstup; try { vstup = await req.json(); } catch { return json({ chyba: 'Neplatná data.' }, 400); }
        const zaznamy = (Array.isArray(vstup.zaznamy) ? vstup.zaznamy : []).filter((z) => TYPY.includes(z.typ) && typeof z.id === 'string' && z.id.length < 100);
        const prikazy = [];
        for (const z of zaznamy) {
          const data = z.smazano ? null : String(z.data ?? '');
          if (data && data.length > 1900000) return json({ chyba: `Záznam ${z.id} je příliš velký.` }, 413);
          prikazy.push(env.DB.prepare('INSERT INTO zaznamy (typ, id, data, upraveno, smazano) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(typ, id) DO UPDATE SET data = excluded.data, upraveno = excluded.upraveno, smazano = excluded.smazano WHERE excluded.upraveno >= zaznamy.upraveno')
            .bind(z.typ, z.id, data, Number(z.upraveno) || Date.now(), z.smazano ? 1 : 0));
        }
        if (prikazy.length) await env.DB.batch(prikazy);
        return json({ ok: true, ulozeno: prikazy.length, ted: Date.now() });
      }
      return json({ chyba: 'Nepodporovaná metoda.' }, 405);
    }

    if (url.pathname.startsWith('/api/')) return json({ chyba: 'Neznámá adresa.' }, 404);
    return env.ASSETS.fetch(req);
  },

  // Cron (wrangler.jsonc → triggers): ověření nových znění předpisů v e-Sbírce a jejich postupné stažení
  async scheduled(event, env, ctx) {
    ctx.waitUntil(aktualizuj(env, 25000));
  },
};
