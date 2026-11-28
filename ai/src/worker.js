// AI pracoviště — serverová část (Cloudflare Worker)
// Drží API klíč v tajnosti a přeposílá dotazy z prohlížeče do Claude API.
// Statické soubory (stránka) obsluhuje Cloudflare z ./public.

const MODELY = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];
const VYCHOZI_MODEL = 'claude-sonnet-5-5';
const MAX_TOKENU = 16000;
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
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === '/api/prihlaseni' && req.method === 'POST') {
      if (!env.APP_HESLO || !env.ANTHROPIC_API_KEY) {
        return json({ chyba: 'Server není nastavený: chybí ANTHROPIC_API_KEY nebo APP_HESLO.' }, 500);
      }
      return (await overHeslo(req, env)) ? json({ ok: true }) : json({ chyba: 'Nesprávné heslo.' }, 401);
    }

    if (url.pathname === '/api/zprava' && req.method === 'POST') {
      if (!(await overHeslo(req, env))) return json({ chyba: 'Nesprávné heslo.' }, 401);
      if (!env.ANTHROPIC_API_KEY) return json({ chyba: 'Na serveru chybí ANTHROPIC_API_KEY.' }, 500);

      const delka = Number(req.headers.get('content-length') || 0);
      if (delka > MAX_VELIKOST) return json({ chyba: 'Přílohy jsou dohromady větší než 30 MB.' }, 413);

      let vstup;
      try { vstup = await req.json(); } catch { return json({ chyba: 'Neplatný požadavek.' }, 400); }
      if (!Array.isArray(vstup.messages) || !vstup.messages.length) return json({ chyba: 'Chybí zpráva.' }, 400);

      const telo = {
        model: MODELY.includes(vstup.model) ? vstup.model : VYCHOZI_MODEL,
        max_tokens: Math.min(Number(vstup.max_tokens) || 8000, MAX_TOKENU),
        system: typeof vstup.system === 'string' ? vstup.system.slice(0, 60000) : undefined,
        messages: vstup.messages,
        stream: true,
      };

      // Volitelné hledání na webu (vyhledávací stránka pushbutton.cz)
      if (vstup.web && typeof vstup.web === 'object') {
        const domeny = (x) => (Array.isArray(x) ? x : []).map((d) => String(d).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 20);
        const nastroj = { type: 'web_search_20250305', name: 'web_search', max_uses: Math.min(Math.max(Number(vstup.web.max_uses) || 3, 1), 10) };
        const povolene = domeny(vstup.web.allowed_domains), blokovane = domeny(vstup.web.blocked_domains);
        if (povolene.length) nastroj.allowed_domains = povolene;
        else if (blokovane.length) nastroj.blocked_domains = blokovane;
        if (vstup.web.cz) nastroj.user_location = { type: 'approximate', country: 'CZ', city: 'Prague', region: 'Prague', timezone: 'Europe/Prague' };
        telo.tools = [nastroj];
      }

      const odpoved = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify(telo),
      });

      if (!odpoved.ok) {
        let zprava = `Claude API vrátilo chybu ${odpoved.status}.`;
        try { const e = await odpoved.json(); if (e?.error?.message) zprava += ' ' + e.error.message; } catch {}
        return json({ chyba: zprava }, odpoved.status);
      }

      return new Response(odpoved.body, {
        headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    if (url.pathname.startsWith('/api/')) return json({ chyba: 'Neznámá adresa.' }, 404);
    return env.ASSETS.fetch(req);
  },
};
