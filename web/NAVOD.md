# pushbutton.cz – vyhledávání s vlastní AI

Čistá vyhledávací stránka:

- nahoře je lišta s odkazy na stránky v doméně,
- uprostřed je pole na dotaz pro AI,
- odpověď se zobrazí jako výsledky vyhledávání: AI přehled, karty po sekcích a související hledání.

Každé tvrzení z webu má číslovaný odkaz na zdroj. AI vrací jen text a tabulky a tabulky jde stáhnout jako CSV.

- `public/` je stránka (`index.html`, `app.js`, `sablona.js` = kopie z `ai/public` kvůli vykreslení Markdownu).
- `src/worker.js` předává `/api/*` do workeru **ai-pushbutton-cz** přes service binding. API klíč a heslo jsou jen tam.
- `wrangler.jsonc` je worker `pushbutton-web` s doménami `pushbutton.cz` a `www.pushbutton.cz` (www přesměruje na pushbutton.cz).

## Nasazení (jednorázově)

1. **Workers & Pages → Create → Import a repository** a vyberte `petrnepomucky/pushbutton.cz`.
   - Project name: **`pushbutton-web`** (musí se shodovat s `wrangler.jsonc`)
   - **Root directory: `web`**
   - Build command nechte prázdné, Deploy command: `npx wrangler deploy`
2. Žádné secrets tu nejsou potřeba, heslo i klíč bere worker `ai-pushbutton-cz`.
3. Pokud nasazení hlásí, že doména `pushbutton.cz` už je používaná, odpojte ji ve starém workeru `pushbutton-cz` (Settings → Domains & Routes) a nasazení spusťte znovu.

## Hledání na webu

Odpovědi se zdroji vyžadují, aby bylo hledání na webu povolené v Claude Console (Settings → Privacy, „Web search“). Každé hledání se platí zvlášť, limit na jeden dotaz se nastavuje ve stránce (Nastavení → Vyhledávání).

## Nastavení ve stránce (⚙)

- **Vyhledávání:** model, hledání na webu, limit hledání, preference Česka, povolené a blokované weby, délka, jazyk, tabulky jako text nebo CSV.
- **Agent:** jméno, role a pokyny, tón, kontext o vás, předvolby (obecný, technik správy nemovitostí, rešeršér, copywriter značky).
- **Branding:** název, podtitul, logo, akcentní barva, popis značky a soubory k brandingu (PDF, obrázky, Word, text). Soubory označené „Posílat AI“ jdou s každým dotazem.
- **Horní lišta:** odkazy.
- **Účet a záloha:** odhlášení, export a import nastavení včetně souborů.

Nastavení se ukládá v prohlížeči (soubory v IndexedDB). Na jiné zařízení ho přenesete zálohou.
