# PushButton – promo stránka (pushbutton.cz)

Jednoduchá stránka značky **PushButton** s představením a odkazy na aplikace. AI asistent **PushButtON** je na **ai.pushbutton.cz** (složka `ai/`, návod v `ai/NAVOD.md`).

- `public/index.html` – celá stránka (HTML + CSS v jednom souboru, bez závislostí).
- `src/worker.js` – přesměruje `www.` na holou doménu, staré odkazy na chaty (`pushbutton.cz/#u=…`) a staré adresy `/api/…` vede na ai.pushbutton.cz.

## Přidání další aplikace

V `public/index.html` v sekci `#aplikace` zkopírujte blok `<a class="app" …>…</a>` (je u něj komentář) a upravte ikonu, název, adresu, popis a body v seznamu. Kartu „Další aplikace“ můžete nechat na konci nebo ji smazat.

## Nasazení

Automaticky přes GitHub Actions (`.github/workflows/cloudflare.yml`) při změně ve složkách `ai/` a `web/`.
Workery v Cloudflare: **`pushbutton-cz`** (tato stránka, domény pushbutton.cz a www.pushbutton.cz) a **`ai-pushbutton-cz`** (aplikace, ai.pushbutton.cz).
Nasazuje jen GitHub Action – napojení „Workers Builds“ (Settings → Build) v Cloudflare má být u obou workerů odpojené, jinak se kód nasazuje dvakrát.
