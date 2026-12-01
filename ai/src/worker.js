// AI pracoviště — serverová část (Cloudflare Worker)
// Drží API klíč v tajnosti a přeposílá dotazy z prohlížeče do Claude API.
// Statické soubory (stránka) obsluhuje Cloudflare z ./public.

import { obsluzUcty, ucetZTokenu, odectiKredit, vratKredit } from './ucty.js';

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

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);

    // Účty s kredity (registrace, přihlášení, schvalování, správa)
    const ucty = await obsluzUcty(req, env, ctx, { jeSpravce: () => overHeslo(req, env) });
    if (ucty) return ucty;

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
      // Pojmenování chatu je drobnost – nestojí kredit, ale je omezené na krátký vstup i výstup
      const jenNazev = vstup.ucel === 'nazev';
      if (jenNazev) {
        if (JSON.stringify(vstup.messages).length > 6000) return json({ chyba: 'Příliš dlouhé zadání pro název.' }, 400);
        model = 'claude-haiku-5-5'; vstup.max_tokens = 40; vstup.web = null; vstup.premysleni = false;
      }
      // Účty: bez modelu Opus, kratší odpovědi, méně hledání
      if (ucet && model === 'claude-opus-5-5') model = VYCHOZI_MODEL;
      const strop = ucet ? 16000 : MAX_TOKENU;
      if (ucet && vstup.web) vstup.web.max_uses = Math.min(Number(vstup.web.max_uses) || 3, 3);

      let kredity = null;
      if (ucet && !jenNazev) {
        kredity = await odectiKredit(env, ucet.id);
        if (kredity === null) return json({ chyba: 'Došly vám kredity. O dobití požádejte správce.', kredity: 0 }, 402);
      }

      const telo = {
        model,
        max_tokens: Math.min(Number(vstup.max_tokens) || 8000, strop),
        system: typeof vstup.system === 'string' ? vstup.system.slice(0, 60000) : undefined,
        messages: vstup.messages,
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

      // Volitelné hledání na webu (vyhledávací stránka pushbutton.cz)
      if (vstup.web && typeof vstup.web === 'object') {
        const domeny = (x) => (Array.isArray(x) ? x : []).map((d) => String(d).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 20);
        const nastroj = { type: model === 'claude-haiku-5-5' ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: Math.min(Math.max(Number(vstup.web.max_uses) || 3, 1), 10) };
        const povolene = domeny(vstup.web.allowed_domains), blokovane = domeny(vstup.web.blocked_domains);
        if (povolene.length) nastroj.allowed_domains = povolene;
        else if (blokovane.length) nastroj.blocked_domains = blokovane;
        // Pozn.: user_location s country „CZ“ API nepodporuje – preference Česka se řeší pokynem v system promptu.
        telo.tools = [nastroj];
      }

      // Když model žádost odmítne (stop_reason „refusal“), API ji samo zkusí na záložním modelu
      const hlavicky = { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
      if (model !== 'claude-haiku-5-5') { telo.fallbacks = 'default'; hlavicky['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }

      const odpoved = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: hlavicky,
        body: JSON.stringify(telo),
      });

      if (!odpoved.ok) {
        if (kredity !== null) await vratKredit(env, ucet.id).catch(() => {}); // chyba API kredit nestojí
        let zprava = `Claude API vrátilo chybu ${odpoved.status}.`;
        try { const e = await odpoved.json(); if (e?.error?.message) zprava += ' ' + e.error.message; } catch {}
        // 401/403 z Claude API znamená problém s API klíčem serveru, ne s přihlášením uživatele
        return json({ chyba: zprava }, [401, 403].includes(odpoved.status) ? 502 : odpoved.status);
      }

      const hl = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' };
      if (kredity !== null) hl['x-kredity'] = String(kredity);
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
};
