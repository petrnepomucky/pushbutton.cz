# ai.pushbutton.cz – výstupy a export

Vlevo chat (stejné chaty jako na pushbutton.cz, načtené z prohlížeče a synchronizované), vpravo vybraný výstup ve finální podobě – dokument ve firemní šabloně.

- **AI nejdřív rozpozná, co chcete:** dokument (zobrazí se vpravo v šabloně), e-mail (vpravo jako koncept s polem Komu/Kopie/Předmět – tlačítko „Otevřít v poště“ ho otevře ve výchozím poštovním programu, „Stáhnout pro Outlook“ uloží .eml, který se otevře jako koncept), obyčejnou odpověď (jen v chatu) nebo doplňující otázku, když zadání není jasné. Druh lze i vynutit volbou ve spodní liště (Automaticky, E-mail, Technická zpráva…).
- Každý dokument je celý dokument. Karta „Výstup N“ v chatu ho zobrazí vpravo, šipky přepínají verze.
- Nad dokumentem: šablona (Pražské služby / Neutrální / vlastní .docx), druh, název, lokalita, podpisový blok.
- Export: **Word**, **PDF** (tisk), **Excel** (rozpočet se vzorci, slepý rozpočet, tabulky jako CSV), **Kopírovat** (formátovaně do Wordu/Outlooku), **Upravit** (ruční úprava textu).
- „Poznámky pro zpracovatele“ na konci odpovědi se zobrazí žlutě nad dokumentem a do exportu nejdou.
- Druh výstupu (Technická zpráva, Rozpočet, Shrnutí, Kontrola smlouvy, Dopis, Poptávka) se volí ve spodní liště chatu.

Kód je společný s pushbutton.cz – viz `web/NAVOD.md`.

---

Původní návod k nasazení:

# AI pracoviště – ai.pushbutton.cz

Webová stránka s vlastní AI (Claude API). Umí nahrávat soubory a vkládat odpovědi do firemní šablony ve Wordu.

- `public/` je stránka: `index.html`, `app.js` a `sablona.js` (náhled a export do .docx).
- `src/worker.js` je server na Cloudflaru. Drží API klíč a heslo a přeposílá dotazy do Claude API.
- `wrangler.jsonc` je konfigurace workeru `ai-pushbutton-cz` s doménou `ai.pushbutton.cz`.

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

## Vlastní šablona Word

V Nastavení (⚙) nahrajte .docx se záhlavím a zápatím firmy. Na místo, kam se má vložit text, napište `{{OBSAH}}`.

Další značky, které fungují i v záhlaví a zápatí: `{{NAZEV}}`, `{{DRUH}}`, `{{LOKALITA}}`, `{{DATUM}}`, `{{MESIC}}`, `{{ZPRACOVAL}}`, `{{FUNKCE}}`, `{{FIRMA}}`.

Vestavěné šablony jsou dvě: **Pražské služby a.s.** (zelená a oranžová podle firemního vzoru technické zprávy) a **Neutrální**.

## Modely

| Přepínač | Model | Kdy použít |
|---|---|---|
| Rychlý | claude-haiku-5-5 | krátké dotazy, opravy textu |
| Standard | claude-sonnet-5-5 | běžná práce, výchozí |
| Přesný | claude-opus-5-5 | složité zprávy, rozpočty, kontrola smluv |

Seznam povolených modelů je v `src/worker.js` (`MODELY`).
