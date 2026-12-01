# pushbutton.cz – AI chat s dokumenty

Čistý textový chat s vlastní AI (Claude API přes worker `ai-pushbutton-cz`). Vlevo seznam chatů, uprostřed konverzace.

- **Paměť prohlížeče:** chaty se ukládají průběžně do IndexedDB – i rozepsaný text, přiložené soubory a rozpracovaná odpověď. Po odchodu na jinou stránku a návratu se otevře poslední chat přesně tam, kde jste skončili.
- **Přílohy:** PDF, Word, Excel, fotky, text (sponkou, přetažením nebo Ctrl+V).
- **Synchronizace:** chaty se přes `/api/data` (D1) sdílejí s ai.pushbutton.cz a dalšími zařízeními.
- **Hledání na webu** (přepínač „Web“ u pole zprávy): odpověď s aktuálními údaji, nahoře vidět hledané dotazy, pod odpovědí seznam zdrojů.
- **Rozšířené přemýšlení** (přepínač „Přemýšlení“): delší úvaha před odpovědí, shrnutí úvahy v rozbalovacím bloku „Přemýšlení X s“.
- **Verze odpovědí:** „Znovu“ i úprava vlastní zprávy (tužka u bubliny) vytvoří novou verzi; mezi verzemi se přepíná šipkami ‹ 1 / 2 ›.
- **Osobní pokyny** v Nastavení platí pro všechny chaty. Chaty lze označit hvězdičkou (skupina Oblíbené). Bloky kódu mají tlačítko Kopírovat.
- **Účty s kredity:** kdo nemá heslo, založí si v přihlašovacím okně účet. Po schválení správcem (e-mail nebo Nastavení → Účty) má 5 kreditů, 1 kredit = 1 dotaz. Zbývající kredity jsou vidět u pole zprávy. Podrobnosti v `ai/NAVOD.md`.
- **Odpovědi bez vymyšlených jmen:** když AI nezná jméno kolegy nebo adresáta, píše obecně („kolega z provozu“, „Dobrý den,“) místo zástupných značek.
- **Zkratky:** Ctrl/⌘+Shift+O nový chat, Ctrl/⌘+K hledat v chatech.
- **Export:** u odpovědi „Do výstupů“ otevře chat na ai.pushbutton.cz, kde je dokument ve firemní šabloně ke stažení (Word, PDF, Excel).

## Kód

Společný kód pro obě domény je ve složce `spolecne/` (`app.js`, `app.css`, `sablona.js`, `dokumenty.js`). Po úpravě spusťte `spolecne/sestav.sh`, který ho zkopíruje do `web/public` a `ai/public`. Režim určuje `data-rezim` v `index.html` (`chat` / `prac`). Předchozí verze jsou ve složce `archiv/`.

## Nasazení

Automaticky přes GitHub Actions (`.github/workflows/cloudflare.yml`) při změně ve složkách `ai/` a `web/`.
