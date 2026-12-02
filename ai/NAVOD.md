# PushButtON – ai.pushbutton.cz

**PushButtON** je AI asistent, kterého vytvořil **PushButton**. Celá aplikace je na jednom místě: **ai.pushbutton.cz**. Vlevo seznam chatů, uprostřed konverzace s AI (Claude API).
Promo stránka PushButton s odkazy na aplikace je na pushbutton.cz (složka `web/`).

Psaní názvů: aplikace/agent **PushButtON**, tvůrce a značka **PushButton**. Domény zůstávají malými písmeny.

## Funkce

- **Paměť prohlížeče:** chaty se ukládají průběžně do IndexedDB, i rozepsaný text, přiložené soubory a rozpracovaná odpověď. Po návratu se otevře poslední chat tam, kde jste skončili.
- **Synchronizace (správce):** po přihlášení heslem se chaty přes `/api/data` (D1) sdílejí mezi zařízeními.
- **Přílohy:** PDF, Word, Excel, fotky, text (sponkou, přetažením nebo Ctrl+V).
- **Hledání na webu** (přepínač „Web“): odpověď s aktuálními údaji, hledané dotazy nahoře, zdroje pod odpovědí.
- **Rozšířené přemýšlení** (přepínač „Přemýšlení“): delší úvaha před odpovědí, shrnutí v rozbalovacím bloku.
- **Verze odpovědí:** „Znovu“ i úprava vlastní zprávy (tužka u bubliny) vytvoří novou verzi, přepíná se šipkami ‹ 1 / 2 ›.
- **Osobní pokyny** v Nastavení platí pro všechny chaty. Chaty jde označit hvězdičkou (Oblíbené). Bloky kódu mají tlačítko Kopírovat.
- **Odpovědi bez vymyšlených jmen:** když AI nezná jméno kolegy nebo adresáta, píše obecně („kolega z provozu“, „Dobrý den,“).
- **Zkratky:** Ctrl/⌘+Shift+O nový chat, Ctrl/⌘+K hledat v chatech.

## Administrace: agenti, zdroje a vzory dokumentů

Na **ai.pushbutton.cz/admin** (jen správce, přihlášení heslem aplikace; odkaz je i v Nastavení → Agenti a dokumenty).

- **Agenti** – název, ikona, barva, krátký popis, **pokyny** (jak má agent pracovat), návrhy dotazů na úvodní obrazovce, model, hledání na webu (podle uživatele / vždy / nikdy), cena za dotaz v kreditech, dostupnost (jen správce / všichni přihlášení), zapnutí. Tlačítko **Vyzkoušet** otevře nový chat s agentem (`/#agent=ID`).
- **Zdroje informací** – nahrání PDF, Word, Excel, text, CSV a obrázků (do 16 MB), vložený text nebo webová stránka (server ji načte a uloží; „Načíst znovu“ ji aktualizuje). Zdroje vkládá do dotazu **server**, uživatelé s účtem je nevidí ani nestáhnou. Odhad tokenů na dotaz ukazuje editor agenta.
- **Vzory dokumentů** – nahrání `.docx` (i `.dotx`). Agent dostane text vzoru jako ukázku struktury a v chatu napíše dokument se značkou `[[DOKUMENT: název vzoru]]`. Uživatel ho stáhne tlačítkem **Stáhnout Word** – soubor vznikne v prohlížeči přímo ze vzoru (záhlaví, zápatí, okraje, písma, styly nadpisů, vzhled první tabulky). Značky ve vzoru: `{{OBSAH}}` (místo pro text; jinak se nahradí celé tělo), `{{NAZEV}}`, `{{DATUM}}`, `{{AUTOR}}`, `{{FUNKCE}}`, `{{FIRMA}}` (z Nastavení uživatele). **Zkušební export** stáhne vzor s ukázkovým textem.
- **Účty** – stejná správa účtů jako v Nastavení.

V chatu je vedle modelu výběr agenta. Agent je pro chat pevně daný (pro jiného agenta nový chat). U odpovědí agenta se vzory je i tlačítko **Word** (stažení libovolné odpovědi ve vzoru).

Data jsou v D1 (tabulky `agenti`, `zdroje`, `zdroje_data` – worker si je vytvoří sám). Kód: `src/agenti.js` (server), `public/admin.*` (administrace), `public/dokumenty.js` (čtení Office souborů a export do Wordu podle vzoru).

## Kód

- `public/index.html`, `public/app.js`, `public/app.css` – aplikace v prohlížeči; `public/markdown.js` – převod Markdownu na HTML a čtení příloh Word.
- `src/worker.js` – server na Cloudflaru: drží API klíč a heslo, přeposílá dotazy do Claude API.
- `src/ucty.js` – účty s kredity a schvalování.
- `wrangler.jsonc` – konfigurace workeru `ai-pushbutton-cz` s doménou `ai.pushbutton.cz`.

Soubory se upravují přímo tady, nic se nikam nekopíruje. Předchozí verze jsou ve složce `archiv/`.

## Účty s kredity (pro ostatní uživatele)

Kdokoli si v přihlašovacím okně může **založit účet** (jméno, e-mail, heslo, nepovinně k čemu ho chce). Účet pak čeká na schválení:

- Správci přijde **e-mail** na `skriptuje-05potreba@icloud.com` s tlačítkem „Otevřít a schválit“. Odkaz otevře stránku s údaji a tlačítky **Schválit / Zamítnout**. Samotné otevření odkazu nic nezmění, takže náhled v poště účet omylem neschválí.
- Stejné žádosti jsou i v aplikaci: **Nastavení → Účty** (vidí jen správce přihlášený heslem). Tam jde také **dobíjet kredity** (+5, +20, jiný počet), blokovat a mazat účty.
- Po schválení má účet **5 kreditů**. 1 kredit = 1 dotaz, pojmenování chatu kredit nestojí a chyba Claude API se vrací.
- Uživatel s účtem nemá model Přesný (Opus), odpověď má nejvýš 16 000 tokenů a hledání na webu nejvýš 3 dotazy. Jeho chaty zůstávají jen v jeho prohlížeči. Do synchronizovaných chatů správce (`/api/data`) přístup nemá.
- V cizím prohlížeči se místo výchozích údajů správce (jméno, funkce, firma) použije jméno z účtu.
- Tabulky `ucty` a `relace` si worker v D1 vytvoří sám při prvním použití.

### Jednorázové nastavení e-mailu (Cloudflare Email Routing)

E-maily na ověřenou adresu jsou zdarma i na bezplatném tarifu.

Email Routing se zapíná jen na poddoméně `posta.pushbutton.cz`. Hlavní doména pushbutton.cz si tak nechá své MX a SPF záznamy (pošta u Ignum) beze změny.

1. Cloudflare → **Compute → Email Service → Email Routing** → doména `pushbutton.cz`. U hlavní domény **nic nemazat ani nepřidávat**.
2. Dole v sekci **Subdomains** přidat poddoménu `posta` a nechat Cloudflare přidat její DNS záznamy (MX a SPF pro `posta.pushbutton.cz`).
3. **Destination addresses** → přidat `skriptuje-05potreba@icloud.com` a v iCloud poště potvrdit ověřovací e-mail.
4. Hotovo – binding `POSTA` je v `wrangler.jsonc`, odesílá se z `ucty@posta.pushbutton.cz` (schránka existovat nemusí).

Kdyby iCloud zprávy házel do nevyžádané pošty, označte první z nich jako „Není nevyžádaná“.
Adresu správce a odesílatele lze změnit ve `wrangler.jsonc` (`vars` a `send_email`).

Nákup kreditů (platba kartou / QR) zatím není – kredity dobíjí správce ručně.

## Nasazení (jednorázově, přes Cloudflare dashboard)

1. **Workers & Pages → Create → Import a repository** a vyberte `petrnepomucky/pushbutton.cz`.
2. Nastavte:
   - Project name: `ai-pushbutton-cz`
   - **Root directory: `ai`**
   - Build command: nechte prázdné
   - Deploy command: `npx wrangler deploy`
3. Po prvním nasazení otevřete **Settings → Variables and Secrets** a přidejte dvě hodnoty typu **Secret**:
   - `ANTHROPIC_API_KEY` – API klíč z platform.claude.com
   - `APP_HESLO` – heslo pro vstup na stránku (zvolte dlouhé)
4. Doména `ai.pushbutton.cz` se vytvoří sama podle `wrangler.jsonc`. Doména pushbutton.cz musí být ve stejném Cloudflare účtu. Kdyby se neobjevila, přidejte ji ručně v **Settings → Domains & Routes → Add → Custom domain**.

Každý další push do větve `main`, který mění složku `ai/`, se nasadí automaticky.

### Alternativa: příkazová řádka

```bash
cd ai
npx wrangler deploy
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put APP_HESLO
```

## Bezpečnost

- API klíč není ve stránce ani v repozitáři. Je jen v Cloudflare Secrets.
- Bez správného hesla server nic nepřepošle. Po špatném hesle čeká 0,8 s, aby se heslo nedalo hádat.
- Na platform.claude.com si nastavte **měsíční limit útraty** (Settings → Limits).
- Pokud chcete přihlašování e-mailem místo hesla, zapněte nad doménou **Cloudflare Access** (Zero Trust, zdarma do 50 uživatelů).
- Konverzace se nikam neukládají. Soubory jdou jen do Claude API. Anthropic data z API standardně nepoužívá k trénování.

## Modely

| Přepínač | Model | Kdy použít |
|---|---|---|
| Rychlý | claude-haiku-5-5 | krátké dotazy, opravy textu |
| Standard | claude-sonnet-5-5 | běžná práce, výchozí |
| Přesný | claude-opus-5-5 | složité zprávy, rozpočty, kontrola smluv |

Seznam povolených modelů je v `src/worker.js` (`MODELY`).
