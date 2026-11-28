# pushbutton.cz – AI chat s pamětí

Chat s vlastní AI (Claude API přes worker `ai-pushbutton-cz`). Nahoře je úzká lišta s odkazy, vlevo seznam úloh a uprostřed konverzace.

- **Úlohy** (konverzace) se ukládají v prohlížeči (IndexedDB) a po obnovení stránky zůstanou.
- **Paměť:** po každé odpovědi model Haiku úlohu krátce shrne (zadání, řešení, klíčová data, rozhodnutí). U nového dotazu se v paměti najdou související úlohy (fulltext bez diakritiky) a jejich shrnutí dostane AI jako podklad. Odpověď ukáže, ze kterých úloh čerpala.
- **Trvalé poznámky** v Nastavení → Paměť jdou s každým dotazem.
- **Odpovědi:** jen text a tabulky (vypínatelné). Tabulky jako tabulka nebo CSV, ke stažení CSV. Tlačítko „⬇ Word“ uloží odpověď do šablony PS nebo do neutrální šablony.
- **Přílohy:** PDF, Word, Excel, fotky, text (přetažením, sponkou nebo Ctrl+V).
- **Nastavení:** paměť, odpovědi, agent, branding (logo, barva, soubory ke značce), horní lišta, účet a záloha (export a import všech úloh).

## Nasazení

Automaticky přes GitHub Actions (`.github/workflows/cloudflare.yml`) při změně ve složce `web/`. Workflow potřebuje secret `CLOUDFLARE_API_TOKEN`. Worker `pushbutton-web` předává `/api/*` přes service binding do workeru `ai-pushbutton-cz`, kde jsou API klíč a heslo.

## Upozornění

Data jsou jen v prohlížeči. Smazáním dat prohlížeče se smažou i úlohy, proto občas stáhněte zálohu (Nastavení → Účet a záloha).
