# pushbutton.cz – AI chat s dokumenty

Čistý textový chat s vlastní AI (Claude API přes worker `ai-pushbutton-cz`). Vlevo seznam chatů, uprostřed konverzace.

- **Paměť prohlížeče:** chaty se ukládají průběžně do IndexedDB – i rozepsaný text, přiložené soubory a rozpracovaná odpověď. Po odchodu na jinou stránku a návratu se otevře poslední chat přesně tam, kde jste skončili.
- **Přílohy:** PDF, Word, Excel, fotky, text (sponkou, přetažením nebo Ctrl+V).
- **Synchronizace:** chaty se přes `/api/data` (D1) sdílejí s ai.pushbutton.cz a dalšími zařízeními.
- **Export:** u odpovědi „Do výstupů“ otevře chat na ai.pushbutton.cz, kde je dokument ve firemní šabloně ke stažení (Word, PDF, Excel).

## Kód

Společný kód pro obě domény je ve složce `spolecne/` (`app.js`, `app.css`, `sablona.js`, `dokumenty.js`). Po úpravě spusťte `spolecne/sestav.sh`, který ho zkopíruje do `web/public` a `ai/public`. Režim určuje `data-rezim` v `index.html` (`chat` / `prac`). Předchozí verze jsou ve složce `archiv/`.

## Nasazení

Automaticky přes GitHub Actions (`.github/workflows/cloudflare.yml`) při změně ve složkách `ai/` a `web/`.
