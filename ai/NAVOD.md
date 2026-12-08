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

## Veřejné zakázky (legislativa z e-Sbírky)

Na úvodní obrazovce chatu je panel **Veřejné zakázky**: druh zakázky (stavební práce / dodávky / služby), režim (malého rozsahu / podlimitní / nadlimitní / zatím nevím), vyhledávání a dlaždice s typem dokumentu (zadávací dokumentace, výzva, technická specifikace, soupis prací, předpokládaná hodnota, kvalifikace, hodnoticí kritéria, návrh smlouvy, zpráva o hodnocení, vysvětlení ZD, zrušení řízení, rozhodnutí o námitkách). Výběr platí pro nový chat a zobrazí se v liště nahoře.

- Server (`src/legislativa.js`) k dotazu přidá **aktuální znění** předpisů z e-Sbírky: vybraná ustanovení zákona č. 134/2016 Sb. podle typu dokumentu a režimu, nařízení vlády č. 172/2016 Sb. (limity), u staveb vyhlášku č. 169/2016 Sb., podle dokumentu vyhlášky č. 345/2023 Sb. a 260/2016 Sb., u smluv příslušnou část občanského zákoníku. K tomu pokyny a osnovu dokumentu.
- Předpisy se ukládají do D1 (tabulky `leg_predpisy`, `leg_data`, `leg_zamek` – vytvoří se samy). **Cron každých 30 minut** (`triggers` ve `wrangler.jsonc`) jednou za ~20 hodin ověří, zda nevyšlo nové znění, a stáhne ho po stránkách.
- **Bez API klíče** se čte veřejná cache portálu e-Sbírky. **Až MV pošle klíč**, přidejte ho v Cloudflare → `ai-pushbutton-cz` → Settings → Variables and Secrets jako Secret **`ESBIRKA_KLIC`**. Nic dalšího se neupravuje; při výpadku API se automaticky použije cache.
- Stav a ruční obnovení: `GET /api/admin/legislativa` (hlavička `x-heslo`), `POST` totéž = ověřit a stáhnout nová znění, `POST {"vse":true}` = stáhnout vše znovu.
- Dotaz s legislativou stojí účty s kredity **2 kredity** (`KREDITY_VZ` v `src/legislativa.js`), protože vkládá desítky tisíc tokenů předpisů. Díky cachování se v dalších zprávách téhož chatu platí podstatně méně.
- **Normy ČSN** nejsou volně k dispozici: AI je cituje jen číslem s doložkou „nebo rovnocenné“ a upozorní na ověření. Normy, na které máte licenci, můžete přidat jako zdroj agenta v /admin.
- Doplnění dalšího předpisu nebo dokumentu: katalog `PREDPISY` a `DOKUMENTY` v `src/legislativa.js`, dlaždice v `VZ.dokumenty` v `public/app.js` (stejné klíče).

## Agentní režim – agent s nástroji (technické zprávy pro VZ)

Agent se zapnutým **agentním režimem** (v /admin → editor agenta → panel *Agentní režim*) si v jednom dotazu sám obstará podklady a teprve pak píše. Celá smyčka běží na straně Claude API (server tools + MCP connector), prohlížeč dostává jeden stream a v chatu se ukazují jednotlivé kroky („Archiv: …“, „Předpis zzvz § 89“, „Katastr a RÚIAN: …“, „Počítám“). Po dokončení se kroky sbalí.

Hotovou předlohu vytvoří tlačítko **Agent pro technické zprávy** v sekci Agenti (pokyny pro TZ, technickou specifikaci a slepý rozpočet, model Opus, 5 kreditů/dotaz). Po načtení vyberte zdroje do archivu a vzor zprávy a uložte.

| Nástroj | Odkud | Co agent dělá |
|---|---|---|
| Archiv podkladů (`hledej_v_podkladech`, `cti_podklad`) | zdroje a vzory agenta, fulltext v D1 (FTS5, bez diakritiky, české tvary) | najde podobné akce, skladby, položky a ceny z dřívějších zpráv a rozpočtů |
| Předpisy (`predpis_hledej`, `predpis_ustanoveni`) | e-Sbírka – katalog v `src/legislativa.js` (ZZVZ, 169/2016, stavební zákon, 146/2024, 131/2024, BOZP, NV 591/2006, 362/2005, zákoník práce, VTZ 250/2021 + NV 190–194/2022, 22/1997, odpady, metrologie, požární ochrana) + **jakýkoli další předpis** podle čísla/roku (stáhne se a uloží na 7 dní) | ověří každý citovaný paragraf v aktuálním znění |
| ARES (`subjekt_ares`) | ares.gov.cz | ověří zadavatele / dodavatele |
| RÚIAN a katastr (`misto_ruian`) | ČÚZK (ags.cuzk.gov.cz) | oficiální adresa, k. ú., parcela a stavební objekt místa plnění |
| Hlídač státu | MCP mcp.api.hlidacstatu.cz | srovnatelné veřejné zakázky a smlouvy – rozsah a skutečné ceny (pro předpokládanou hodnotu) |
| Web (`web_search`, `web_fetch`) | Anthropic | katalogové listy, názvy a platnost norem, TP/TKP, ceny |
| Výpočty (`code_execution`) | Anthropic (s webovými nástroji zdarma) | výměry, tonáže, kontrola součtů výkazu |

**Archiv místo vkládání:** v režimu „Archiv“ se zdroje do dotazu nevkládají celé – agent v nich hledá. Agent tak může mít stovky zpráv a rozpočtů bez limitu 24 MB. Vzory dokumentů se dál vkládají celé (určují strukturu). Nové PDF dostanou při nahrání textovou vrstvu (pdf.js v prohlížeči); u starších PDF je v seznamu zdrojů odkaz **Připravit pro hledání**. Naskenované PDF bez textu je třeba nejdřív převést OCR. Index se aktualizuje sám po každém uložení zdroje.

**Nastavení (Cloudflare → `ai-pushbutton-cz` → Settings → Variables and Secrets):**
- nic nového není povinné – nástroje se autorizují tokenem odvozeným z `APP_HESLO` (HMAC na agenta). Kdo chce mít tajemství MCP oddělené od hesla, přidá Secret **`MCP_TAJNY`**.
- **`HLIDAC_TOKEN`** (Secret) – API klíč z hlidacstatu.cz/api; bez něj se Hlídač státu jen nenabízí. Dotazy na zakázky čerpají kvótu tarifu Hlídače. Pokud by server token odmítal, lze adresu změnit proměnnou `HLIDAC_URL`.
- MCP adresa `https://ai.pushbutton.cz/mcp/<id agenta>` musí být dosažitelná z Anthropicu – v Cloudflare **nezapínat** pro ni Bot Fight Mode / Under Attack (případně přidat výjimku pro cestu `/mcp/*`).

Dlouhou práci API přeruší (`pause_turn`) – worker ji sám naváže (`src/stream.js`), nejvýš tolikrát, kolik je „Nejvýš kol práce“ u agenta. Agent v režimu s nástroji běží vždy na Sonnetu nebo Opusu (Haiku se přepne na Sonnet).

Kód: `src/nastroje.js` (MCP server, nástroje, sestavení dotazu), `src/stream.js` (souvislý stream přes víc požadavků), `public/predlohy.js` (předloha agenta TZ).

## Slepý rozpočet do Excelu

U každé odpovědi, která obsahuje tabulku položek se sloupci **MJ** a **Množství**, je tlačítko **Excel** (u dokumentu „Rozpočet Excel“). Stáhne `.xlsx` podle šablony slepého rozpočtu: list „List1“, skryté okrajové sloupce A a J, hlavička, identifikace (název akce a místo plnění se převezmou z textu, zpracovatel a datum z Nastavení), pokyn pro uchazeče, oddíly, **žluté buňky pro jednotkové ceny** (jediné odemčené – list je zamčený bez hesla), `Cena celkem = IFERROR(Množství × Jedn. cena; 0)`, rekapitulace bez DPH / DPH 21 % / vč. DPH, podpisový blok a **Podmínky nabídky** (6 standardních + podmínky navíc z odpovědi, např. BOZP). Pracovníci Pražských služeb dostanou barvy a zadavatele PS, ostatní neutrální vzhled s názvem firmy z Nastavení. Řádky oddílů se poznají podle tučného textu nebo písmene (A., B.); řádky „Celkem“ z tabulky se vynechají. Kód: `public/rozpocet.js`.

## Pracovníci Pražských služeb – Word v šabloně PS

Uživatelé s e-mailem `@psas.cz` (a správce s firmou „Pražské služby“ v nastavení) mají u každé odpovědi tlačítko **Word**, které vloží text do šablony PS (`public/sablona-ps.docx`: zelené a oranžové záhlaví, zelené nadpisy, tabulky se zelenou hlavičkou, zápatí s číslem stránky, blok „Zpracoval“). AI se u dokumentů na konci zeptá, zda je chtějí rovnou ve Wordu, a po souhlasu napíše dokument se značkou `[[DOKUMENT: Pražské služby]]`. Šablonu generuje skript `sablona-ps.py` (python-docx).

## Chybějící údaje v odpovědích

AI nepíše do textu značky typu [doplnit]. Za chybějící údaj navrhne obvyklou hodnotu, označí ji poznámkou (¹, ²…) a poznámky dá na konec pod čáru. U zásadních chybějících údajů se zeptá se 2–3 návrhy odpovědí.

## Kód

- `public/index.html`, `public/app.js`, `public/app.css` – aplikace v prohlížeči; `public/markdown.js` – převod Markdownu na HTML a čtení příloh Word.
- `src/worker.js` – server na Cloudflaru: drží API klíč a heslo, přeposílá dotazy do Claude API.
- `src/ucty.js` – účty s kredity a schvalování.
- `src/legislativa.js` – předpisy k veřejným zakázkám z e-Sbírky (stahování, výběr ustanovení, pokyny).
- `src/nastroje.js`, `src/stream.js` – agentní režim: nástroje (MCP server `/mcp/<agent>`), Hlídač státu, web, výpočty a navazování streamu.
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

### Dokoupení kreditů (QR platba)

Uživatel s účtem si v **Nastavení → Účet → Dokoupit kredity** vybere balíček (25, 50, 100 nebo 250 kreditů). Zobrazí se QR platba s vlastním variabilním symbolem na účet `PLATBA_UCET`. Po zaplacení klikne **Zaplatil(a) jsem** a správci přijde e-mail s tlačítkem **Platba přišla – připsat** (stejné tlačítko je v Nastavení → Účty nahoře). Kredity se připíšou jen jednou. Neoznámenou objednávku může uživatel zrušit, nejvýš 3 nezaplacené objednávky na účet.

- Cena: `CENA_KREDITU` ve `wrangler.jsonc` (zatím 2 Kč, jen náklady na Claude API). Balíčky: `BALICKY` v `src/platby.js`.
- Před připsáním vždy zkontrolujte v bankovnictví, že platba s daným VS opravdu dorazila – připsání je ruční.
- Data v D1 (tabulka `objednavky`, vytvoří se sama). QR kód kreslí `public/qrcode.js` (qrcode-generator, MIT).

### Vlastní API klíč Anthropic

Uživatel s účtem může v **Nastavení → Účet → Vlastní API klíč Anthropic** vložit svůj klíč z platform.claude.com. Aplikace ho ověří (`/api/ucet/klic-test`) a uloží **jen v prohlížeči**. Posílá se v těle každého dotazu, server ho nikam neukládá ani neloguje a po odhlášení se z prohlížeče smaže. S vlastním klíčem se kredity neodečítají a neplatí omezení účtu (model Přesný, delší odpovědi). Platí si to uživatel sám u Anthropicu.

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

Nasazení teď zajišťuje **Cloudflare Workers Builds** přímo u workeru `ai-pushbutton-cz` (Settings → Builds: repozitář `petrnepomucky/pushbutton.cz`, větev `main`, Path `ai/`, Deploy command `npx wrangler deploy`). GitHub Actions workflow `cloudflare.yml` zůstává jako záloha. Když proběhne obojí, nevadí to, nasadí se stejná verze.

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
