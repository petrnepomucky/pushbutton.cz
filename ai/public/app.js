// pushbutton — společný kód pro pushbutton.cz (režim „chat“) a ai.pushbutton.cz (režim „prac“ = výstupy)
// Zdroj je ve složce spolecne/, do ai/public a web/public se kopíruje skriptem spolecne/sestav.sh.
// Chaty se ukládají v prohlížeči (IndexedDB) průběžně – i rozepsaný text, přílohy a rozpracovaná odpověď.
// Mezi pushbutton.cz, ai.pushbutton.cz a dalšími zařízeními se synchronizují přes /api/data (Cloudflare D1).
(function () {
  'use strict';
  const S = window.Sablona;
  const Dk = window.Dokumenty;
  const esc = S.esc;
  const REZIM = document.body.dataset.rezim === 'prac' ? 'prac' : 'chat';
  const PRAC = REZIM === 'prac';
  const AI_URL = 'https://ai.pushbutton.cz';
  const CHAT_URL = 'https://pushbutton.cz';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ───────── úložiště ─────────
  const pam = (st) => ({
    get(k, d) { try { const v = st().getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { st().setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { st().removeItem(k); } catch {} },
  });
  const LS = pam(() => localStorage), SS = pam(() => sessionStorage);
  const DB = (() => {
    let db;
    const otevri = () => db || (db = new Promise((ok, ko) => {
      const r = indexedDB.open('pushbutton', 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['soubory', 'ulohy', 'stav']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (store, rezim, fn) => { const d = await otevri(); return new Promise((ok, ko) => { const t = d.transaction(store, rezim); const v = fn(t.objectStore(store)); t.oncomplete = () => ok(v && v.result); t.onerror = () => ko(t.error); }); };
    return {
      vse: (s) => tx(s, 'readonly', (o) => o.getAll()).catch(() => []),
      get: (s, id) => tx(s, 'readonly', (o) => o.get(id)).catch(() => null),
      uloz: (s, x) => tx(s, 'readwrite', (o) => o.put(x)).catch(() => {}),
      smaz: (s, id) => tx(s, 'readwrite', (o) => o.delete(id)).catch(() => {}),
    };
  })();

  // ───────── nastavení ─────────
  const MODELY = { 'claude-haiku-5-5': 'Rychlý', 'claude-sonnet-5-5': 'Standard', 'claude-opus-5-5': 'Přesný' };
  const PRESETY = {
    auto: { nazev: 'Automaticky', druh: 'Dokument', pokyn: '' },
    email: { nazev: 'E-mail', druh: 'E-mail', pokyn: 'Uživatel chce napsat e-mail – odpověz značkou [[EMAIL]] (pokud zadání není jasné, [[DOTAZ]]).' },
    tz: { nazev: 'Technická zpráva', druh: 'Technická zpráva', podpis: true, pokyn: 'Vypracuj technickou zprávu. Struktura: „# Název akce“, hned pod ním jeden řádek kurzívou s účelem (např. *Podklad pro výběrové řízení*), pak číslované sekce „## 1.  Identifikační údaje“ (tabulka Údaj | Hodnota: Název akce, Zadavatel, Zpracoval, Datum), „## 2.  Účel dokumentu“, popis stávajícího stavu, požadovaný rozsah plnění s podsekcemi „### 4.1  …“, dokumentace a reporting, cenové a platební podmínky, záruky, BOZP, přílohy – podle povahy akce. Piš věcně a konkrétně (počty, lhůty, normy ČSN), výčty jako odrážky, přehledy jako tabulky.' },
    rozpocet: { nazev: 'Rozpočet / výkaz', druh: 'Rozpočet', pokyn: 'Sestav položkový rozpočet nebo výkaz výměr: # Název akce, pak oddíly „### A) Název oddílu“ a pod každým tabulka P.č. | Popis položky | MJ | Množství | Jedn. cena bez DPH (Kč) | Cena celkem bez DPH (Kč). Na konci rekapitulace: Celkem bez DPH, DPH 21 %, Celkem s DPH. Výpočty dvakrát zkontroluj. U slepého rozpočtu nech ceny prázdné.' },
    shrnuti: { nazev: 'Shrnutí podkladů', druh: 'Shrnutí', pokyn: 'Shrň přiložené podklady: # Shrnutí – název podkladu, ## 1. Hlavní body, ## 2. Termíny, částky a smluvní strany (tabulka), ## 3. Povinnosti a rizika, ## 4. Doporučené další kroky.' },
    posudek: { nazev: 'Kontrola smlouvy / nabídky', druh: 'Posouzení', pokyn: 'Posuď přiložený dokument: # Posouzení – název dokumentu, ## 1. Předmět a strany, ## 2. Zjištění (tabulka: Článek | Zjištění | Závažnost | Návrh úpravy), ## 3. Doporučení. U právně sporných bodů doporuč ověření právníkem.' },
    dopis: { nazev: 'Dopis (tištěný)', druh: 'Dopis', pokyn: 'Napiš formální dopis k tisku na hlavičkovém papíře: # Předmět sdělení, pak oslovení, věcný text v odstavcích a zdvořilé zakončení s podpisem (jméno, funkce, firma).' },
    poptavka: { nazev: 'Poptávka', druh: 'Poptávka', pokyn: 'Připrav poptávku pro dodavatele: # Poptávka – předmět, ## 1. Předmět plnění, ## 2. Technická specifikace (tabulka položek s MJ a množstvím), ## 3. Termín a místo plnění, ## 4. Požadavky na nabídku, ## 5. Kontakt.' },
  };
  const VYCHOZI = { model: 'claude-sonnet-5-5', typ: 'auto', sablona: 'ps', jmeno: 'Petr Nepomucký', funkce: 'Technik správy nemovitostí', firma: 'Pražské služby a.s.', lokalita: '', web: false, premysleni: false, pokyny: '' };
  const N = Object.assign({}, VYCHOZI, LS.get('pb_nast', {}));
  if (!PRESETY[N.typ]) N.typ = 'auto';
  const ulozN = () => LS.set('pb_nast', N);

  let heslo = SS.get('pb_heslo', null) || LS.get('pb_heslo', null) || LS.get('pb_ai_heslo', null);
  if (typeof heslo !== 'string') heslo = null;
  // účet s kredity (pro ostatní uživatele; správce používá heslo)
  let token = LS.get('pb_token', null); if (typeof token !== 'string') token = null;
  let ucet = token ? LS.get('pb_ucet', null) : null;
  const prihlasen = () => !!heslo || (!!token && ucet?.stav === 'aktivni');
  const authHl = () => (heslo ? { 'x-heslo': heslo } : token ? { 'x-token': token } : {});
  let ulohy = [];
  let aktivni = null;
  let prilohy = [];        // čekající přílohy (uložené i v IndexedDB, aby přežily přechod jinam)
  let bezi = null;         // { u, odp, ctrl }
  let vlastniSablona = null; // { nazev, data: ArrayBuffer }
  let vyber = -1;          // index vybraného výstupu (prac)
  let upravuji = false;

  // ───────── ikony ─────────
  const I = (d, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IK = {
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    clip: I('<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>'),
    send: I('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    stop: I('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>'),
    menu: I('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    x: I('<path d="M18 6 6 18M6 6l12 12"/>'),
    copy: I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', 16),
    ext: I('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 16),
    edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 16),
    trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 16),
    left: I('<path d="m15 18-6-6 6-6"/>', 16),
    right: I('<path d="m9 18 6-6-6-6"/>', 16),
    down: I('<path d="m6 9 6 6 6-6"/>', 14),
    gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    doc: I('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>', 16),
    redo: I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 16),
    mail: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>', 16),
    search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16),
    globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 16),
    bulb: I('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>', 16),
    star: I('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', 16),
    starPlna: I('<path fill="currentColor" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', 16),
    check: I('<path d="m5 12 5 5 9-10"/>', 16),
    chev: I('<path d="m9 6 6 6-6 6"/>', 14),
  };
  const znak = (pod) => `<span class="znak-tl" aria-hidden="true"></span><span class="znak-txt">pushbutton${pod ? `<small>${pod}</small>` : ''}</span>`;

  // ───────── kostra stránky ─────────
  const skladatel = () => `
    <form class="skladatel" id="skladatel" autocomplete="off">
      <div class="karty" id="karty"></div>
      <textarea id="dotaz" rows="1" placeholder="${PRAC ? 'Co mám připravit? Např. „Technická zpráva na opravu střechy podle přiložených fotek“' : 'Napište zprávu…'}"></textarea>
      <div class="sklad-lista">
        <button type="button" class="ikona" id="btnPriloha" title="Přidat dokumenty (PDF, Word, Excel, fotky, text)">${IK.clip}</button>
        <button type="button" class="prepinac" id="btnWeb" title="Hledání na webu – odpověď s aktuálními zdroji">${IK.globe}<span>Web</span></button>
        <button type="button" class="prepinac" id="btnPremysleni" title="Rozšířené přemýšlení – delší úvaha před odpovědí, vhodné na složitější úlohy">${IK.bulb}<span>Přemýšlení</span></button>
        ${PRAC ? `<select id="typ" class="mini" title="Druh výstupu">${Object.entries(PRESETY).map(([k, p]) => `<option value="${k}">${p.nazev}</option>`).join('')}</select>` : ''}
        <select id="model" class="mini" title="Model">${Object.entries(MODELY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <span class="kredity skryt" id="kredity" title="1 kredit = 1 dotaz"></span>
        <span class="rozpis" id="rozpis"></span>
        <button type="submit" class="odeslat" id="btnOdeslat" title="Odeslat (Enter)">${IK.send}</button>
      </div>
      <input type="file" id="soubor" multiple hidden accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.json,.xml,.html,.htm,.eml,image/*">
    </form>`;
  const seznamPanel = () => `
    <div class="hledani">${IK.search}<input id="hledat" type="search" placeholder="Hledat v chatech"></div>
    <nav class="seznam" id="seznam" aria-label="Chaty"></nav>`;

  function postavKostru() {
    const ucet = `<button class="ucet" id="btnUcet" title="Nastavení a účet">${IK.gear}<span>Nastavení</span></button>`;
    if (!PRAC) {
      document.body.innerHTML = `
      <div class="app rezim-chat">
        <aside class="bok" id="bok">
          <div class="bok-hlava"><a class="znak" href="/">${znak()}</a><button class="ikona jen-mobil" id="btnZavritBok" title="Zavřít">${IK.x}</button></div>
          <button class="novy" id="btnNovy">${IK.plus}<span>Nový chat</span></button>
          ${seznamPanel()}
          <div class="bok-pata">
            <a class="odkaz-vystupy" id="odkazVystupy" href="${AI_URL}">${IK.doc}<span>Výstupy a export</span>${IK.ext}</a>
            ${ucet}
          </div>
        </aside>
        <div class="zaves" id="zaves"></div>
        <main class="hlavni" id="hlavni">
          <header class="lista">
            <button class="ikona jen-mobil" id="btnBok" title="Chaty">${IK.menu}</button>
            <h1 id="titul">Nový chat</h1>
            <span class="stav" id="stavSync"></span>
          </header>
          <div class="zpravy" id="zpravy"><div class="sloupec" id="sloupec"></div></div>
          <div class="dole"><div class="sloupec">${skladatel()}<p class="drobne">Chaty se ukládají v tomto prohlížeči průběžně. Formátované výstupy exportujete na <a href="${AI_URL}" id="odkazDrobne">ai.pushbutton.cz</a>.</p></div></div>
        </main>
      </div>`;
    } else {
      document.body.innerHTML = `
      <div class="app rezim-prac zobraz-chat" id="app">
        <section class="levy" id="levy">
          <header class="lista">
            <a class="znak" href="${CHAT_URL}" title="Zpět na chat pushbutton.cz">${znak('výstupy')}</a>
            <span class="stav" id="stavSync"></span>
            ${ucet.replace('<span>Nastavení</span>', '')}
          </header>
          <div class="vyber-chat">
            <button class="vyber-tl" id="btnVyberChat" aria-haspopup="true"><span id="titul">Nový chat</span>${IK.down}</button>
            <button class="ikona" id="btnNovy" title="Nový chat">${IK.plus}</button>
            <div class="rozbal skryt" id="panelChaty">${seznamPanel()}</div>
          </div>
          <div class="zpravy" id="zpravy"><div class="sloupec" id="sloupec"></div></div>
          <div class="dole">${skladatel()}</div>
        </section>
        <section class="pravy" id="pravy">
          <header class="lista nastroje">
            <div class="verze"><button class="ikona" id="btnPred" title="Předchozí výstup">${IK.left}</button><span id="verze">Žádný výstup</span><button class="ikona" id="btnDalsi" title="Další výstup">${IK.right}</button></div>
            <div class="mezera"></div>
            <button class="tl jen-dok" id="btnUpravit" disabled>${IK.edit}<span>Upravit</span></button>
            <button class="tl" id="btnKopirovat" disabled>${IK.copy}<span>Kopírovat</span></button>
            <div class="obal-menu jen-dok"><button class="tl" id="btnExcel" disabled><span>Excel</span>${IK.down}</button><div class="menu skryt" id="menuExcel"></div></div>
            <button class="tl jen-dok" id="btnPdf" disabled><span>PDF</span></button>
            <button class="tl hlavni-tl jen-dok" id="btnWord" disabled><span>Word</span></button>
            <button class="tl jen-email skryt" id="btnEml" title="Soubor .eml se v Outlooku otevře jako koncept k odeslání"><span>Stáhnout pro Outlook</span></button>
            <button class="tl hlavni-tl jen-email skryt" id="btnPosta">${IK.mail}<span>Otevřít v poště</span></button>
          </header>
          <div class="pole-dok" id="poleDok">
            <label>Šablona<select id="vSablona"><option value="ps">Pražské služby</option><option value="neutral">Neutrální</option><option value="vlastni">Vlastní (.docx)</option></select></label>
            <label>Druh<input id="vDruh" placeholder="Technická zpráva"></label>
            <label class="siroke">Název<input id="vNazev"></label>
            <label>Lokalita<input id="vLokalita" placeholder="např. Sběrný dvůr Zakrytá"></label>
            <label class="zatrz"><input type="checkbox" id="vPodpis"> Podpis</label>
          </div>
          <div class="platno" id="platno"></div>
        </section>
        <nav class="prepinac-mobil"><button id="tabChat" class="akt">Chat</button><button id="tabVystup">Výstup<i id="tecka"></i></button></nav>
      </div>`;
    }
    document.body.insertAdjacentHTML('beforeend', `
      <div class="clona skryt" id="clonaHeslo"><div class="okno male" id="oknoPrihl">
        <div class="znak velky">${znak()}</div>
        <form class="prihl-pohled" data-pohled="ucet" id="formUcet">
          <p>Přihlaste se ke svému účtu.</p>
          <input type="email" id="uEmail" autocomplete="username" placeholder="E-mail" required>
          <input type="password" id="uHeslo" autocomplete="current-password" placeholder="Heslo" required>
          <div class="hlaseni"></div>
          <button class="tl hlavni-tl plne" type="submit">Přihlásit</button>
          <p class="drobne">Nemáte účet? <button type="button" class="odkaz" data-na="registrace">Založit účet</button><br>Po schválení dostanete 5 kreditů na vyzkoušení.</p>
          <p class="drobne"><button type="button" class="odkaz" data-na="heslo">Přihlášení správce</button></p>
        </form>
        <form class="prihl-pohled skryt" data-pohled="registrace" id="formRegistrace">
          <p>Nový účet. Po schválení dostanete 5 kreditů – 1 kredit = 1 dotaz.</p>
          <input id="rJmeno" autocomplete="name" placeholder="Jméno a příjmení" required>
          <input type="email" id="rEmail" autocomplete="email" placeholder="E-mail" required>
          <input type="password" id="rHeslo" autocomplete="new-password" placeholder="Heslo (aspoň 8 znaků)" minlength="8" required>
          <textarea id="rPoznamka" rows="2" maxlength="500" placeholder="K čemu ho chcete použít? (nepovinné)"></textarea>
          <div class="hlaseni"></div>
          <button class="tl hlavni-tl plne" type="submit">Založit účet</button>
          <p class="drobne"><button type="button" class="odkaz" data-na="ucet">Zpět na přihlášení</button></p>
        </form>
        <div class="prihl-pohled skryt" data-pohled="ceka">
          <p><b>Účet čeká na schválení.</b></p>
          <p>Jakmile ho správce schválí, můžete hned začít. Stránka to pozná sama, nemusíte nic obnovovat.</p>
          <div class="premyslim"><i class="bezi-tecka"></i> Čekám na schválení…</div>
          <p class="drobne"><button type="button" class="odkaz" id="btnCekaOdhlasit">Odhlásit</button></p>
        </div>
        <form class="prihl-pohled skryt" data-pohled="heslo" id="formHeslo">
          <p>Přihlášení správce heslem.</p>
          <input type="password" id="heslo" autocomplete="current-password" placeholder="Heslo">
          <label class="zatrz"><input type="checkbox" id="pamatovat" checked> Pamatovat na tomto zařízení</label>
          <div class="hlaseni" id="hlaseniHeslo"></div>
          <button class="tl hlavni-tl plne" type="submit">Přihlásit</button>
          <p class="drobne"><button type="button" class="odkaz" data-na="ucet">Přihlášení účtem</button></p>
        </form>
      </div></div>
      <div class="clona skryt" id="clonaNast"><div class="okno">
        <div class="okno-hlava"><h2>Nastavení</h2><button class="ikona" id="btnZavritNast">${IK.x}</button></div>
        <div class="mrizka">
          <label>Jméno (Zpracoval)<input id="nJmeno"></label>
          <label>Funkce<input id="nFunkce"></label>
          <label>Firma<input id="nFirma"></label>
          <label>Výchozí lokalita<input id="nLokalita"></label>
        </div>
        <h3>Osobní pokyny</h3>
        <p class="drobne">Co má pushbutton vědět o vás a jak má odpovídat. Platí pro všechny chaty.</p>
        <textarea id="nPokyny" rows="4" placeholder="Např. Odpovídej stručně, výčty dávej do tabulek, u norem uváděj číslo ČSN."></textarea>
        <h3>Vlastní šablona Word</h3>
        <p class="drobne">Dokument .docx se značkou <code>{{OBSAH}}</code> v místě textu. Fungují i <code>{{NAZEV}}</code>, <code>{{DRUH}}</code>, <code>{{LOKALITA}}</code>, <code>{{DATUM}}</code>, <code>{{ZPRACOVAL}}</code>, <code>{{FUNKCE}}</code>, <code>{{FIRMA}}</code>.</p>
        <div class="radek"><button class="tl" id="btnNahrajSablonu">Nahrát .docx</button><button class="tl" id="btnSmazSablonu">Odebrat</button><span class="drobne" id="infoSablona"></span></div>
        <input type="file" id="souborSablona" accept=".docx" hidden>
        <div id="sekceUcet" class="skryt"><h3>Účet</h3><p class="drobne" id="infoUcet"></p></div>
        <div id="sekceUcty" class="skryt"><h3>Účty</h3><p class="drobne" id="infoUcty"></p><div class="ucty" id="seznamUcty"></div></div>
        <h3>Chaty a záloha</h3>
        <p class="drobne" id="stavSyncDetail"></p>
        <div class="radek"><button class="tl" id="btnZaloha">Stáhnout zálohu</button><button class="tl" id="btnObnova">Obnovit ze zálohy</button><input type="file" id="souborZaloha" accept=".json" hidden></div>
        <div class="okno-pata"><button class="tl" id="btnOdhlasit">Odhlásit</button><button class="tl hlavni-tl" id="btnUlozitNast">Uložit</button></div>
      </div></div>
      <div class="toast skryt" id="toast"></div>
      <div id="tiskObal"></div>`);
  }
  postavKostru();

  // ───────── drobnosti ─────────
  let toastCas;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('skryt'); clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 3000); }
  const noveId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const slov = (t) => (String(t || '').match(/\S+/g) || []).length;
  const tvar = (n, a, b, c) => (n === 1 ? a : n >= 2 && n <= 4 ? b : c);
  const velikost = (b) => (b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB');
  const nazevSouboru = (n, pr) => (String(n || 'pushbutton').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'pushbutton') + '.' + pr;
  function stahni(blob, jm) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = jm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  const mdHtml = (t) => S.htmlBloky(S.parseMd(t));
  // v chatu mají bloky kódu tlačítko Kopírovat
  const mdChat = (t) => mdHtml(t).replace(/<pre>/g, `<div class="kod"><button type="button" class="kod-kop" data-akce="kod">${IK.copy}<span>Kopírovat</span></button><pre>`).replace(/<\/pre>/g, '</pre></div>');
  // Druh odpovědi: AI začíná značkou [[DOKUMENT]] / [[EMAIL]] / [[ODPOVED]] / [[DOTAZ]] (jen na ai.pushbutton.cz)
  const ZNACKY = { DOKUMENT: 'dokument', EMAIL: 'email', 'E-MAIL': 'email', ODPOVED: 'odpoved', 'ODPOVĚĎ': 'odpoved', DOTAZ: 'dotaz' };
  function rozeber(z) {
    const t = z.text || '';
    const m = t.match(/^\s*\[\[\s*([A-Za-zÁ-Žá-ž-]+)\s*\]\][ \t]*\n?/);
    let r;
    if (m && ZNACKY[m[1].toUpperCase()]) r = { typ: ZNACKY[m[1].toUpperCase()], telo: t.slice(m[0].length), prefix: m[0] };
    else if (z.bezi && /^\s*(\[[^\n]*)?$/.test(t)) r = { typ: null, telo: '', prefix: '' }; // značka se teprve píše
    else r = { typ: !PRAC ? 'odpoved' : /^\s*#\s/.test(t) || slov(t) > 120 ? 'dokument' : 'odpoved', telo: t, prefix: '' };
    if (r.typ === 'email') r.email = { ...rozeberEmail(r.telo), ...(z.email || {}) };
    return r;
  }
  function rozeberEmail(t) {
    const e = { komu: '', kopie: '', predmet: '', text: '' };
    const radky = String(t).replace(/\r/g, '').split('\n'); let i = 0;
    for (; i < radky.length; i++) {
      const l = radky[i].trim();
      if (/^-{3,}$/.test(l)) { i++; break; }
      const m = l.match(/^\**\s*(Komu|Kopie|Cc|Předmět|Predmet|Subject|To)\s*\**\s*:\s*\**\s*(.*)$/i);
      if (m) { const k = m[1].toLowerCase(), v = m[2].replace(/\*+$/, '').trim(); if (/^(komu|to)$/.test(k)) e.komu = v; else if (/^(kopie|cc)$/.test(k)) e.kopie = v; else e.predmet = v; continue; }
      if (!l) continue;
      break;
    }
    e.text = bezMd(radky.slice(i).join('\n')).trim();
    for (const k of ['komu', 'kopie']) if (/doplnit|nezn|\?/i.test(e[k]) || !/@/.test(e[k])) e[k] = /@/.test(e[k]) ? e[k] : '';
    return e;
  }
  const jeVystup = (z) => z.role === 'assistant' && (z.text || z.bezi) && (!PRAC || ['dokument', 'email'].includes(rozeber(z).typ));
  const odpovedi = (u) => (u ? u.zpravy.map((z, i) => (jeVystup(z) ? i : -1)).filter((i) => i >= 0) : []);
  const bezMd = (t) => String(t || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/^#+\s*/gm, '');

  // ───────── přihlášení ─────────
  let poPrihlaseni = null;
  function prihlPohled(n) {
    $$('#oknoPrihl .prihl-pohled').forEach((el) => el.classList.toggle('skryt', el.dataset.pohled !== n));
    $$('#oknoPrihl .hlaseni').forEach((el) => { el.textContent = ''; });
    const prvni = $(`#oknoPrihl [data-pohled="${n}"] input`); if (prvni) setTimeout(() => prvni.focus(), 30);
    if (n === 'ceka') hlidejSchvaleni(); else clearInterval(cekaniCas);
  }
  function chciHeslo(pak) {
    if (pak) poPrihlaseni = pak;
    $('#clonaHeslo').classList.remove('skryt');
    prihlPohled(token && ucet?.stav === 'ceka' ? 'ceka' : LS.get('pb_spravce', false) ? 'heslo' : 'ucet');
  }
  function hotovoPrihlaseni() {
    $('#clonaHeslo').classList.add('skryt'); clearInterval(cekaniCas);
    vykresliKredity(); omezModely(); vykresliKonverzaci();
    const f = poPrihlaseni; poPrihlaseni = null; if (f) f();
  }
  $('#oknoPrihl').addEventListener('click', (e) => { const b = e.target.closest('[data-na]'); if (b) prihlPohled(b.dataset.na); });

  // ───────── účet s kredity ─────────
  async function apiUcet(cesta, telo) {
    const r = await fetch('/api/ucet' + cesta, { method: telo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: telo ? JSON.stringify(telo) : undefined });
    let d = {}; try { d = await r.json(); } catch {}
    if (!r.ok) { const e = new Error(d.chyba || `Chyba serveru (${r.status}).`); e.status = r.status; throw e; }
    return d;
  }
  function nastavUcet(t, u) {
    token = t; ucet = u; LS.set('pb_token', t); LS.set('pb_ucet', u);
    heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); LS.del('pb_ai_heslo'); LS.del('pb_spravce');
    poAktivaci(); vykresliKredity();
  }
  function poAktivaci() {
    if (ucet?.stav !== 'aktivni' || LS.get('pb_ucet_nast', '') === ucet.id) return;
    // v cizím prohlížeči nahradit výchozí údaje správce jménem z účtu a neutrální šablonou
    if (N.jmeno === VYCHOZI.jmeno) { N.jmeno = ucet.jmeno || ''; N.funkce = ''; N.firma = ''; N.sablona = 'neutral'; }
    if (N.model === 'claude-opus-5-5') N.model = 'claude-sonnet-5-5';
    ulozN(); LS.set('pb_ucet_nast', ucet.id);
  }
  function omezModely() {
    const jenUcet = !heslo && !!token, o = $('#model option[value="claude-opus-5-5"]');
    if (o) { o.disabled = jenUcet; o.textContent = MODELY['claude-opus-5-5'] + (jenUcet ? ' (jen správce)' : ''); }
    if (jenUcet && N.model === 'claude-opus-5-5') { N.model = 'claude-sonnet-5-5'; ulozN(); }
    $('#model').value = N.model;
  }
  function vykresliKredity() {
    const el = $('#kredity'); if (!el) return;
    const vid = !heslo && !!token && ucet?.stav === 'aktivni';
    el.classList.toggle('skryt', !vid);
    if (!vid) return;
    const n = Math.max(0, ucet.kredity | 0);
    el.textContent = `${n} ${tvar(n, 'kredit', 'kredity', 'kreditů')}`;
    el.classList.toggle('malo', n <= 1);
  }
  let cekaniCas = null;
  function hlidejSchvaleni() {
    clearInterval(cekaniCas);
    cekaniCas = setInterval(async () => {
      if (document.visibilityState !== 'visible' || !token) return;
      await nactiUcet();
      if (ucet?.stav === 'aktivni') { hotovoPrihlaseni(); toast(`Účet je schválený – máte ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')}`); }
    }, 5000);
  }
  async function nactiUcet() {
    try {
      const d = await apiUcet('');
      ucet = d.ucet; LS.set('pb_ucet', ucet); poAktivaci(); vykresliKredity();
      if (ucet.stav === 'zamitnuto' || ucet.stav === 'blokovano') { odhlasit(); chciHeslo(); toast('Účet není povolený.'); }
    } catch (e) { if (e.status === 401) { odhlasit(); chciHeslo(); } }
  }
  async function prihlasUcet(form, cesta, telo) {
    const h = form.querySelector('.hlaseni'); h.textContent = 'Chvilku…';
    try {
      const d = await apiUcet(cesta, telo);
      nastavUcet(d.token, d.ucet); h.textContent = ''; form.reset();
      if (d.ucet.stav === 'aktivni') { hotovoPrihlaseni(); toast(`Přihlášeno – ${d.ucet.kredity} ${tvar(d.ucet.kredity, 'kredit', 'kredity', 'kreditů')}`); }
      else prihlPohled('ceka');
    } catch (err) { h.textContent = err.message; }
  }
  $('#formUcet').addEventListener('submit', (e) => { e.preventDefault(); prihlasUcet(e.target, '/prihlaseni', { email: $('#uEmail').value, heslo: $('#uHeslo').value }); });
  $('#formRegistrace').addEventListener('submit', (e) => { e.preventDefault(); prihlasUcet(e.target, '/registrace', { jmeno: $('#rJmeno').value, email: $('#rEmail').value, heslo: $('#rHeslo').value, poznamka: $('#rPoznamka').value }); });
  $('#btnCekaOdhlasit').addEventListener('click', () => { odhlasit(); prihlPohled('ucet'); });
  $('#formHeslo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value; if (!h) return;
    $('#hlaseniHeslo').textContent = 'Ověřuji…';
    try {
      const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
      if (!r.ok) { let m = 'Přihlášení selhalo.'; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      heslo = h; SS.set('pb_heslo', h); if ($('#pamatovat').checked) LS.set('pb_heslo', h); else LS.del('pb_heslo');
      token = null; ucet = null; LS.del('pb_token'); LS.del('pb_ucet'); LS.set('pb_spravce', true);
      $('#heslo').value = ''; hotovoPrihlaseni();
      await syncStahnout(!LS.get('pb_sync_uplna', false));
    } catch (err) { $('#hlaseniHeslo').textContent = err.message; }
  });
  function odhlasit() {
    heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); LS.del('pb_ai_heslo');
    if (token) fetch('/api/ucet/odhlaseni', { method: 'POST', headers: { 'x-token': token } }).catch(() => {});
    token = null; ucet = null; LS.del('pb_token'); LS.del('pb_ucet'); clearInterval(cekaniCas);
    vykresliKredity();
  }

  // ───────── synchronizace (D1 přes /api/data) ─────────
  let fronta = new Map(), syncCas = null, syncBezi = false, syncChyba = '';
  function zaServer(u) {
    const k = JSON.parse(JSON.stringify(u));
    const vse = []; projdiZpravy(k.zpravy, (z) => vse.push(z));
    for (const z of vse) {
      delete z.bezi;
      for (const p of z.prilohy || []) {
        if (p.blok && JSON.stringify(p.blok).length > 500000) { p.blok = null; p.jenLokalne = true; }
        if (p.nahled && p.nahled.length > 120000) delete p.nahled;
        if (p.puvodni) { delete p.puvodni; }
      }
    }
    if (JSON.stringify(k).length > 1800000) for (const z of vse) for (const p of z.prilohy || []) { p.blok = null; delete p.nahled; p.jenLokalne = true; }
    return k;
  }
  function syncFronta(u, smazano) {
    fronta.set(u.id, { typ: 'ulohy', id: u.id, upraveno: u.upraveno || Date.now(), smazano: smazano ? 1 : 0, data: smazano ? null : JSON.stringify(zaServer(u)) });
    clearTimeout(syncCas); syncCas = setTimeout(syncOdeslat, 800);
  }
  async function syncOdeslat() {
    clearTimeout(syncCas);
    if (!heslo || !fronta.size) return;
    const davka = [...fronta.values()]; fronta = new Map();
    try {
      for (let i = 0; i < davka.length;) {
        const cast = []; let vel = 0;
        while (i < davka.length && (vel + (davka[i].data || '').length < 8000000 || !cast.length)) { vel += (davka[i].data || '').length; cast.push(davka[i++]); }
        const r = await fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ zaznamy: cast }) });
        if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      }
      syncChyba = ''; LS.set('pb_sync_posledni', Date.now());
    } catch (e) { syncChyba = e.message; for (const z of davka) if (!fronta.has(z.id)) fronta.set(z.id, z); syncCas = setTimeout(syncOdeslat, 30000); }
    vykresliStavSync();
  }
  async function syncStahnout(uplne) {
    if (!heslo || syncBezi) return;
    syncBezi = true; vykresliStavSync();
    try {
      const od = uplne ? 0 : LS.get('pb_sync_od', 0);
      const r = await fetch('/api/data?od=' + od, { headers: { 'x-heslo': heslo } });
      if (r.status === 401) { odhlasit(); throw new Error('Přihlášení vypršelo.'); }
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      const d = await r.json();
      const naServeru = new Set(); let zmena = false;
      for (const z of d.zaznamy) {
        if (z.typ !== 'ulohy') continue;
        naServeru.add(z.id);
        const mistni = ulohy.find((u) => u.id === z.id);
        if (bezi && bezi.u === mistni) continue;
        if (z.smazano) { if (mistni) { ulohy = ulohy.filter((u) => u !== mistni); await DB.smaz('ulohy', z.id); if (aktivni === mistni) aktivni = null; zmena = true; } continue; }
        if (mistni && (mistni.upraveno || 0) >= z.upraveno) continue;
        let u; try { u = JSON.parse(z.data); } catch { continue; }
        if (!u || !Array.isArray(u.zpravy)) continue;
        if (mistni) {
          const lok = mistni.zpravy.flatMap((x) => x.prilohy || []);
          for (const zp of u.zpravy) for (const p of zp.prilohy || []) if (p.jenLokalne) { const lp = lok.find((x) => x.nazev === p.nazev && x.blok); if (lp) Object.assign(p, { blok: lp.blok, nahled: lp.nahled, jenLokalne: false }); }
          Object.keys(mistni).forEach((k) => delete mistni[k]); Object.assign(mistni, u);
        } else ulohy.push(u);
        await DB.uloz('ulohy', mistni || u); zmena = true;
      }
      LS.set('pb_sync_od', d.ted - 5000);
      if (uplne) {
        for (const u of ulohy) if (!naServeru.has(u.id) && u.zpravy.length) syncFronta(u);
        LS.set('pb_sync_uplna', true);
      }
      syncChyba = '';
      if (zmena) {
        if (aktivni) aktivni = ulohy.find((u) => u.id === aktivni.id) || null;
        const ch = cilZHashe(); if (ch && (!aktivni || aktivni.id !== ch.id) && ulohy.some((u) => u.id === ch.id)) otevri(ch.id, ch.v);
        else { vykresliSeznam(); vykresliKonverzaci(); }
      }
    } catch (e) { syncChyba = e.message; }
    syncBezi = false; vykresliStavSync();
  }
  function vykresliStavSync() {
    const el = $('#stavSync');
    el.textContent = syncChyba ? 'Offline' : syncBezi ? 'Synchronizuji…' : '';
    el.title = syncChyba ? 'Synchronizace: ' + syncChyba + ' – chaty zůstávají uložené v prohlížeči.' : '';
    el.classList.toggle('chyba', !!syncChyba);
    const det = $('#stavSyncDetail');
    if (det) det.textContent = `Chatů v prohlížeči: ${ulohy.filter((u) => u.zpravy.length).length}. ` + (syncChyba ? 'Synchronizace: ' + syncChyba : `Synchronizováno: ${LS.get('pb_sync_posledni', 0) ? new Date(LS.get('pb_sync_posledni', 0)).toLocaleString('cs-CZ') : '—'}`) + (fronta.size ? ` · čeká ${fronta.size}` : '');
  }
  window.addEventListener('focus', () => syncStahnout(false));
  setInterval(() => { if (document.visibilityState === 'visible') syncStahnout(false); }, 45000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { ulozKoncept(); syncOdeslat(); } });

  // ───────── ukládání ─────────
  async function ulozUlohu(u, sync = true) {
    if (!u.zpravy.length) return;
    await DB.uloz('ulohy', u);
    if (sync) syncFronta(u);
  }
  const KONCEPT = 'pb_koncept';
  let pripraveno = false; // koncept se neukládá, dokud se stránka nenačte (aby se nepřepsal prázdným polem)
  function ulozKoncept() {
    if (!pripraveno) return;
    const k = LS.get(KONCEPT, {}); const t = $('#dotaz').value; const id = aktivni ? aktivni.id : 'nova';
    if (t.trim()) k[id] = t; else delete k[id];
    LS.set(KONCEPT, k);
    LS.set('pb_posledni', aktivni ? aktivni.id : null);
  }
  function nactiKoncept() { const k = LS.get(KONCEPT, {}); $('#dotaz').value = k[aktivni ? aktivni.id : 'nova'] || ''; autoVyska(); }
  const ulozPrilohy = () => DB.uloz('stav', { id: 'prilohy', seznam: prilohy.filter((p) => !p.prace) });

  // ───────── seznam chatů ─────────
  function skupina(t) {
    const d = new Date(t), dnes = new Date(); dnes.setHours(0, 0, 0, 0);
    const r = (dnes - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000;
    return r <= 0 ? 'Dnes' : r === 1 ? 'Včera' : r < 7 ? 'Posledních 7 dní' : r < 31 ? 'Posledních 30 dní' : d.toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
  }
  const bezDiakr = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function vykresliSeznam() {
    const q = bezDiakr($('#hledat').value.trim());
    const sez = ulohy.filter((u) => u.zpravy.length).sort((a, b) => (b.oblibeny ? 1 : 0) - (a.oblibeny ? 1 : 0) || b.upraveno - a.upraveno)
      .filter((u) => !q || bezDiakr(u.nazev + ' ' + u.zpravy.map((z) => z.text).join(' ')).includes(q));
    let h = '', sk = '';
    for (const u of sez) {
      const g = u.oblibeny ? 'Oblíbené' : skupina(u.upraveno);
      if (g !== sk) { h += `<div class="skupina">${esc(g)}</div>`; sk = g; }
      h += `<div class="polozka${aktivni === u ? ' akt' : ''}" data-id="${u.id}" role="button" tabindex="0"><span class="pol-nazev">${esc(u.nazev || 'Chat')}</span>${bezi && bezi.u === u ? '<i class="bezi-tecka" title="Píše odpověď"></i>' : ''}<button class="ikona mala${u.oblibeny ? ' oblibeny' : ''}" data-akce="oblibeny" title="${u.oblibeny ? 'Odebrat z oblíbených' : 'Přidat do oblíbených'}">${u.oblibeny ? IK.starPlna : IK.star}</button><button class="ikona mala" data-akce="prejmenovat" title="Přejmenovat">${IK.edit}</button><button class="ikona mala" data-akce="smazat" title="Smazat">${IK.trash}</button></div>`;
    }
    $('#seznam').innerHTML = h || `<div class="prazdne-sez">${q ? 'Nic nenalezeno.' : 'Zatím žádné chaty.'}</div>`;
  }
  $('#hledat').addEventListener('input', vykresliSeznam);
  $('#seznam').addEventListener('click', async (e) => {
    const pol = e.target.closest('.polozka'); if (!pol) return;
    const u = ulohy.find((x) => x.id === pol.dataset.id); if (!u) return;
    const akce = e.target.closest('[data-akce]')?.dataset.akce;
    if (akce === 'oblibeny') {
      u.oblibeny = !u.oblibeny; u.upraveno = Math.max(u.upraveno, Date.now() - 1); await ulozUlohu(u); vykresliSeznam();
    } else if (akce === 'prejmenovat') {
      const n = prompt('Název chatu', u.nazev); if (n == null || !n.trim()) return;
      u.nazev = n.trim().slice(0, 80); u.nazevRucne = true; u.upraveno = Date.now(); await ulozUlohu(u); vykresliSeznam(); vykresliTitul();
    } else if (akce === 'smazat') {
      if (!confirm(`Smazat chat „${u.nazev}“? Smaže se i na ostatních zařízeních.`)) return;
      if (bezi && bezi.u === u) bezi.ctrl.abort();
      ulohy = ulohy.filter((x) => x !== u); await DB.smaz('ulohy', u.id); u.upraveno = Date.now(); syncFronta(u, true);
      const k = LS.get(KONCEPT, {}); delete k[u.id]; LS.set(KONCEPT, k);
      if (aktivni === u) novy(); else vykresliSeznam();
    } else { otevri(u.id); zavriPanely(); }
  });
  $('#seznam').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('polozka')) e.target.click(); });

  function zavriPanely() {
    $('#bok')?.classList.remove('otevreny'); $('#zaves')?.classList.remove('vid');
    $('#panelChaty')?.classList.add('skryt');
  }
  function nastavHash() {
    const h = aktivni ? `#u=${aktivni.id}${PRAC && vyber >= 0 ? '&v=' + vyber : ''}` : '';
    history.replaceState(null, '', location.pathname + h);
  }
  function cilZHashe() {
    const m = location.hash.match(/u=([\w-]+)/); if (!m) return null;
    const v = location.hash.match(/v=(\d+)/);
    return { id: m[1], v: v ? +v[1] : -1 };
  }
  function otevri(id, v = -1) {
    ulozKoncept();
    aktivni = ulohy.find((u) => u.id === id) || null;
    vyber = v; upravuji = false; upravujiZpravu = -1;
    nastavHash(); nactiKoncept();
    vykresliSeznam(); vykresliKonverzaci(true);
    LS.set('pb_posledni', aktivni ? aktivni.id : null);
  }
  function novy() {
    ulozKoncept();
    aktivni = null; vyber = -1; upravuji = false; upravujiZpravu = -1;
    nastavHash(); nactiKoncept(); vykresliSeznam(); vykresliKonverzaci();
    LS.set('pb_posledni', null);
    zavriPanely(); $('#dotaz').focus();
  }
  $('#btnNovy').addEventListener('click', novy);
  function vykresliTitul() {
    $('#titul').textContent = aktivni ? aktivni.nazev || 'Chat' : 'Nový chat';
    document.title = (aktivni ? aktivni.nazev + ' – ' : '') + (PRAC ? 'pushbutton výstupy' : 'pushbutton');
  }

  // ───────── konverzace ─────────
  function prilohyHtml(z) {
    if (!z.prilohy?.length) return '';
    return `<div class="zp-prilohy">${z.prilohy.map((p) => `<span class="cip" title="${esc(p.nazev)}${p.jenLokalne && !p.blok ? ' – obsah je jen na zařízení, kde byl nahrán' : ''}">${p.nahled ? `<img src="${p.nahled}" alt="">` : `<b>${esc(p.druh || '')}</b>`}${esc(p.nazev)}</span>`).join('')}</div>`;
  }
  function vystupKarta(u, z, i) {
    const r = rozeber(z);
    if (r.typ === 'email') {
      const e = r.email, poradi = odpovedi(u).indexOf(i) + 1;
      return `<button class="vystup-karta email${i === aktualniVyber() ? ' akt' : ''}" data-i="${i}">
      <span class="vk-ikona">${IK.mail}</span>
      <span class="vk-telo"><span class="vk-hlava">Výstup ${poradi} · E-mail</span>
      <b>${esc(e.predmet || 'E-mail')}</b><span class="vk-ukazka">${e.komu ? 'Komu: ' + esc(e.komu) : esc(bezMd(e.text).slice(0, 140))}</span>
      <span class="vk-meta">${z.bezi ? '<i class="bezi-tecka"></i> Píšu…' : 'Otevřít v poště →'}</span></span>
    </button>`;
    }
    const d = S.dokument(r.telo || '');
    const poradi = odpovedi(u).indexOf(i) + 1;
    const nazev = d.nazev || (r.telo || '').replace(/[#*_|`>-]/g, ' ').trim().split(/\s+/).slice(0, 8).join(' ') || 'Výstup';
    const prvni = d.bloky.find((b) => b.t === 'p');
    const ukazka = prvni ? S.prostyText(prvni.text).slice(0, 140) : '';
    return `<button class="vystup-karta${i === aktualniVyber() ? ' akt' : ''}" data-i="${i}">
      <span class="vk-ikona">${IK.doc}</span>
      <span class="vk-telo"><span class="vk-hlava">Výstup ${poradi}${z.typ && PRESETY[z.typ] && !['auto', 'volna', 'email'].includes(z.typ) ? ' · ' + esc(PRESETY[z.typ].nazev) : ''}</span>
      <b>${esc(nazev)}</b>${ukazka ? `<span class="vk-ukazka">${esc(ukazka)}</span>` : ''}
      <span class="vk-meta">${z.bezi ? '<i class="bezi-tecka"></i> Píšu… ' : ''}${slov(r.telo)} ${tvar(slov(r.telo), 'slovo', 'slova', 'slov')}${z.upravenoRucne ? ' · upraveno' : ''}</span></span>
    </button>`;
  }
  function premysleniHtml(z) {
    let h = '';
    if (z.premysleni) {
      const s = z.premysleniOd && z.premysleniDo ? Math.max(1, Math.round((z.premysleniDo - z.premysleniOd) / 1000)) : 0;
      const nadpis = z.bezi && !z.premysleniDo ? 'Přemýšlím…' : s ? `Přemýšlení ${s} s` : 'Přemýšlení';
      h += `<details class="premysleni"${z.bezi && !z.premysleniDo ? ' open' : ''}><summary>${IK.bulb}<span>${nadpis}</span>${IK.chev}</summary><div class="md">${mdHtml(z.premysleni)}</div></details>`;
    }
    for (const x of z.hledani || []) h += `<div class="hledani-krok">${IK.globe}<span>${x.dotaz ? `Hledám: „${esc(x.dotaz)}“` : 'Hledám na webu…'}</span>${x.pocet ? `<small>${x.pocet} ${tvar(x.pocet, 'výsledek', 'výsledky', 'výsledků')}</small>` : ''}</div>`;
    return h;
  }
  function zdrojeHtml(z) {
    if (!z.zdroje?.length || z.bezi) return '';
    const dom = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
    return `<details class="zdroje"><summary>${IK.globe}<span>Zdroje (${z.zdroje.length})</span>${IK.chev}</summary><ol>${z.zdroje.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a><small>${esc(dom(x.url))}</small></li>`).join('')}</ol></details>`;
  }
  function zpravaHtml(u, z, i) {
    if (z.role === 'user') {
      if (upravujiZpravu === i) return `<div class="zp uziv" data-i="${i}">${prilohyHtml(z)}<form class="uprava" data-i="${i}"><textarea rows="3">${esc(z.text || '')}</textarea><div class="uprava-tl"><button type="button" class="tl" data-akce="zrusit-upravu" data-i="${i}">Zrušit</button><button type="submit" class="tl hlavni-tl">Odeslat</button></div></form></div>`;
      return `<div class="zp uziv" data-i="${i}">${prilohyHtml(z)}${z.text ? `<div class="bublina">${esc(z.text).replace(/\n/g, '<br>')}</div>` : ''}<div class="zp-akce uziv-akce">${verzeHtml(z, i)}${z.text ? `<button class="odkaz" data-akce="kopirovat" data-i="${i}" title="Kopírovat">${IK.copy}</button>` : ''}<button class="odkaz" data-akce="upravit" data-i="${i}" title="Upravit zprávu">${IK.edit}</button></div></div>`;
    }
    const chyba = z.chyba ? `<div class="zp-chyba">${esc(z.chyba)} <button class="odkaz" data-akce="znovu" data-i="${i}">${IK.redo} Zkusit znovu</button></div>` : '';
    const r = rozeber(z);
    if (PRAC && (r.typ === 'dokument' || r.typ === 'email')) return `<div class="zp ai" data-i="${i}">${premysleniHtml(z)}${vystupKarta(u, z, i)}${chyba}${verzeHtml(z, i) ? `<div class="zp-akce">${verzeHtml(z, i)}</div>` : ''}</div>`;
    if (z.bezi && !r.telo) return `<div class="zp ai" data-i="${i}">${premysleniHtml(z)}${z.premysleni || z.hledani ? '' : '<div class="premyslim"><i class="bezi-tecka"></i> Přemýšlím…</div>'}</div>`;
    const akce = z.text && !z.bezi ? `<div class="zp-akce">
        ${verzeHtml(z, i)}
        <button class="odkaz" data-akce="kopirovat" data-i="${i}">${IK.copy} Kopírovat</button>
        ${!PRAC ? `<button class="odkaz" data-akce="vystupy" data-i="${i}">${IK.doc} Do výstupů ${IK.ext}</button>` : ''}
        ${i === u.zpravy.length - 1 ? `<button class="odkaz" data-akce="znovu" data-i="${i}">${IK.redo} Znovu</button>` : ''}
        <span class="model">${esc(MODELY[z.model] || '')}</span></div>` : '';
    return `<div class="zp ai${r.typ === 'dotaz' ? ' dotaz' : ''}" data-i="${i}">${premysleniHtml(z)}<div class="md">${mdChat(r.telo || '')}${z.bezi ? '<span class="kurzor"></span>' : ''}</div>${zdrojeHtml(z)}${chyba}${akce}</div>`;
  }
  function uvodHtml() {
    if (PRAC) return `<div class="uvod"><h2>Co připravíme?</h2><p>Napište, co potřebujete. Dokument se zobrazí vpravo ve firemní šabloně (Word, PDF, Excel), e-mail jako koncept do pošty, na otázku dostanete odpověď tady v chatu.</p>
      <div class="navrhy">${['Technická zpráva na servis mostových vah', 'Napiš e-mail dodavateli, ať pošle nabídku do pátku', 'Slepý rozpočet na výměnu oken'].map((t) => `<button class="navrh" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
    return `<div class="uvod"><h2>Dobrý den${N.jmeno && prihlasen() ? ', ' + esc(N.jmeno.split(' ')[0]) : ''}.</h2><p>Na co se chcete zeptat? Můžete přiložit PDF, Word, Excel i fotky.</p>
      <div class="navrhy">${['Shrň mi přiložený dokument', 'Pomoz mi napsat e-mail dodavateli', 'Vysvětli rozdíl mezi revizí a kontrolou'].map((t) => `<button class="navrh" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  }
  function vykresliKonverzaci(dolu) {
    vykresliTitul();
    const el = $('#sloupec'), obal = $('#zpravy');
    const blizkoDna = obal.scrollHeight - obal.scrollTop - obal.clientHeight < 80;
    el.innerHTML = aktivni && aktivni.zpravy.length ? aktivni.zpravy.map((z, i) => zpravaHtml(aktivni, z, i)).join('') : uvodHtml();
    if (dolu || blizkoDna) obal.scrollTop = obal.scrollHeight;
    nastavOdesilani();
    if (PRAC) vykresliVystup();
  }
  let ramec = 0;
  function obnovPosledni(u) {
    if (aktivni !== u || ramec) return;
    ramec = requestAnimationFrame(() => {
      ramec = 0;
      const i = u.zpravy.length - 1, uzel = $(`#sloupec .zp[data-i="${i}"]`);
      if (!uzel) return vykresliKonverzaci(true);
      const obal = $('#zpravy'); const blizkoDna = obal.scrollHeight - obal.scrollTop - obal.clientHeight < 120;
      uzel.outerHTML = zpravaHtml(u, u.zpravy[i], i);
      if (blizkoDna) obal.scrollTop = obal.scrollHeight;
      if (PRAC && aktualniVyber() === i) vykresliVystupZpozdene();
    });
  }
  $('#sloupec').addEventListener('click', async (e) => {
    const n = e.target.closest('.navrh'); if (n) { $('#dotaz').value = n.dataset.text; autoVyska(); $('#dotaz').focus(); return; }
    const k = e.target.closest('.vystup-karta'); if (k) { vyber = +k.dataset.i; upravuji = false; nastavHash(); $$('.vystup-karta').forEach((x) => x.classList.toggle('akt', x === k)); vykresliVystup(); prepniMobil('vystup'); return; }
    const b = e.target.closest('[data-akce]'); if (!b || !aktivni) return;
    if (b.dataset.akce === 'kod') { const t = b.parentElement.querySelector('pre')?.textContent || ''; return kopirujText(t); }
    const i = +b.dataset.i, z = aktivni.zpravy[i];
    if (b.dataset.akce === 'vetev') return prepniVetev(aktivni, i, +b.dataset.k);
    if (b.dataset.akce === 'upravit') {
      if (bezi) return toast('Počkejte na dokončení odpovědi');
      upravujiZpravu = i; vykresliKonverzaci();
      const ta = $(`.uprava[data-i="${i}"] textarea`); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.style.height = Math.min(ta.scrollHeight + 2, 320) + 'px'; }
      return;
    }
    if (b.dataset.akce === 'zrusit-upravu') { upravujiZpravu = -1; return vykresliKonverzaci(); }
    if (b.dataset.akce === 'kopirovat' && z.role === 'user') return kopirujText(z.text || '');
    if (b.dataset.akce === 'kopirovat') { const t = rozeber(z).telo; kopirujText(t, mdHtml(t)); }
    else if (b.dataset.akce === 'znovu') znovu(aktivni);
    else if (b.dataset.akce === 'vystupy') {
      const u = aktivni; u.upraveno = Math.max(u.upraveno, Date.now() - 1); await ulozUlohu(u); await syncOdeslat();
      window.open(`${AI_URL}/#u=${u.id}&v=${i}`, '_blank', 'noopener');
    }
  });
  $('#sloupec').addEventListener('submit', (e) => {
    const f = e.target.closest('.uprava'); if (!f || !aktivni) return;
    e.preventDefault(); odeslatUpravu(aktivni, +f.dataset.i, f.querySelector('textarea').value);
  });
  $('#sloupec').addEventListener('keydown', (e) => {
    const f = e.target.closest?.('.uprava'); if (!f) return;
    if (e.key === 'Escape') { upravujiZpravu = -1; vykresliKonverzaci(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); f.requestSubmit(); }
  });
  async function kopirujText(text, html) {
    try {
      if (html && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
      else await navigator.clipboard.writeText(text);
      toast('Zkopírováno');
    } catch { try { await navigator.clipboard.writeText(text); toast('Zkopírováno'); } catch { toast('Kopírování se nepodařilo'); } }
  }

  // ───────── volání API ─────────
  async function zavolej(telo, signal, priTextu) {
    const r = await fetch('/api/zprava', { method: 'POST', signal, headers: { 'content-type': 'application/json', ...authHl() }, body: JSON.stringify(telo) });
    if (!r.ok) {
      let m = `Chyba serveru (${r.status}).`; try { m = (await r.json()).chyba || m; } catch {}
      if (r.status === 402 && ucet) { ucet.kredity = 0; LS.set('pb_ucet', ucet); vykresliKredity(); }
      if (r.status === 403 && token) nactiUcet();
      const e = new Error(m); e.status = r.status; throw e;
    }
    const kr = r.headers.get('x-kredity');
    if (kr != null && ucet) { ucet.kredity = +kr; LS.set('pb_ucet', ucet); vykresliKredity(); }
    const ctec = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', stop = null; const usage = { vstup: 0, vystup: 0 };
    const st = { premysleni: '', hledani: [], zdroje: [] }; const json = {}; // json: rozepsané vstupy nástrojů podle indexu bloku
    const zdroj = (url, title) => { if (url && !st.zdroje.some((x) => x.url === url)) st.zdroje.push({ url, title: title || url }); };
    for (;;) {
      const { done, value } = await ctec.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const ud = buf.slice(0, k); buf = buf.slice(k + 2);
        for (const l of ud.split('\n')) {
          if (!l.startsWith('data:')) continue;
          let d; try { d = JSON.parse(l.slice(5)); } catch { continue; }
          if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') { text += d.delta.text; if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_delta' && d.delta?.type === 'thinking_delta') { st.premysleni += d.delta.thinking || ''; if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_delta' && d.delta?.type === 'input_json_delta') json[d.index] = (json[d.index] || '') + (d.delta.partial_json || '');
          else if (d.type === 'content_block_delta' && d.delta?.type === 'citations_delta') { zdroj(d.delta.citation?.url, d.delta.citation?.title); if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_start' && d.content_block?.type === 'server_tool_use') { json[d.index] = ''; st.hledani.push({ dotaz: '', i: d.index }); if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_start' && d.content_block?.type === 'web_search_tool_result') { const c = d.content_block.content; if (Array.isArray(c)) { const h = st.hledani[st.hledani.length - 1]; if (h) h.pocet = c.length; } if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_stop' && json[d.index] != null) { const h = st.hledani.find((x) => x.i === d.index); if (h) { try { h.dotaz = JSON.parse(json[d.index] || '{}').query || ''; } catch {} } delete json[d.index]; if (priTextu) priTextu(text, st); }
          else if (d.type === 'message_start') usage.vstup = d.message?.usage?.input_tokens || 0;
          else if (d.type === 'message_delta') { usage.vystup = d.usage?.output_tokens || 0; stop = d.delta?.stop_reason; }
          else if (d.type === 'error') throw new Error(d.error?.message || 'Chyba při generování odpovědi.');
        }
      }
    }
    return { text, usage, stop, ...st };
  }

  function systemovyPokyn(typ) {
    const kdo = N.jmeno ? `Uživatel: ${N.jmeno}${N.funkce ? ', ' + N.funkce : ''}${N.firma ? ', ' + N.firma : ''}.` : '';
    const zaklad = [`Jsi pushbutton, pracovní AI asistent. Dnes je ${S.datumCz()}.`, kdo, 'Odpovídej česky, pokud uživatel nepíše jinak. Věcně, přesně, bez úvodních frází typu „Jistě“. Údaje si nevymýšlej.',
      'Když neznáš jméno konkrétní osoby (kolegy, adresáta, dodavatele, vedoucího), nevymýšlej ho a nevkládej místo něj zástupnou značku – piš obecně bez jména (např. „kolega z provozu“, „odpovědný pracovník“, „vedení střediska“, oslovení „Dobrý den,“). Text tak bude rovnou použitelný a uživatel si ho případně upraví. Značku [doplnit] použij jen u věcných údajů, bez kterých výstup nedává smysl (částky, data, čísla smluv, rozměry).',
      N.web ? 'Máš k dispozici hledání na webu. Použij ho, když otázka vyžaduje aktuální nebo ověřitelné údaje (ceny, předpisy, kontakty, novinky); české zdroje upřednostni. Fakta z webu opírej o citace.' : '',
      N.pokyny ? `Osobní pokyny uživatele (dodržuj je, pokud neodporují zadání):\n${N.pokyny}` : ''];
    if (!PRAC) return [...zaklad, 'Formátuj Markdownem: krátké odstavce, nadpisy ##, odrážky, tučné zvýraznění a tabulky. Nepiš HTML. Programový kód jen když o něj uživatel výslovně žádá.'].filter(Boolean).join('\n\n');
    const p = PRESETY[typ] || PRESETY.auto;
    return [...zaklad,
      `Pracuješ na stránce výstupů. Než odpovíš, pochop, co uživatel OPRAVDU chce – podle smyslu zadání, ne podle jednotlivých slov. První řádek odpovědi je VŽDY přesně jedna značka, podle které stránka s odpovědí naloží:

[[DOKUMENT]] – chce dokument k uložení, tisku nebo odevzdání: technická zpráva, rozpočet, výkaz, posudek, poptávka jako příloha, zápis, formální dopis na hlavičkovém papíře. Zobrazí se ve firemní šabloně a exportuje do Wordu/PDF/Excelu. Napiš CELÝ dokument v Markdownu: „# Název“, sekce ##, podsekce ###, odrážky, tabulky. Žádné věty mimo dokument. Když chce úpravu dříve vytvořeného dokumentu, vrať celý upravený dokument.

[[EMAIL]] – chce napsat, odpovědět nebo přeposlat e-mail, poslat někomu zprávu, „napiš mu/jí“, „odpověz na to“. E-mail se NEDÁVÁ do dokumentu – stránka ho otevře jako koncept v poštovním programu. Formát přesně:
Komu: e-mailová adresa (jen když ji znáš ze zadání nebo podkladů, jinak nech prázdné)
Kopie: (volitelné)
Předmět: krátký věcný předmět
---
text e-mailu: oslovení, krátké odstavce, zdvořilé zakončení a podpis (jméno, funkce, firma, telefon jen když je známý). Prostý text bez Markdownu (žádné **, #, tabulky); výčty jako jednoduché odrážky „- “ jen když je to opravdu potřeba.

[[ODPOVED]] – ptá se na informaci, radu, postup, vysvětlení nebo názor, chce něco spočítat či zkontrolovat, případně jen komentuje nebo děkuje. Odpověz normálně a stručně v Markdownu, bez dokumentu.

[[DOTAZ]] – zadání je nejasné tak, že by výsledek byl pravděpodobně špatně (nevíš, zda chce e-mail nebo dokument, komu to je, nebo chybí zásadní údaje). Polož 1–3 krátké konkrétní otázky a nic dalšího nepiš. Neptej se zbytečně: co lze rozumně odhadnout, odhadni.

Značky nikdy nekombinuj a nepiš nic před značkou.`,
      'U dokumentu: pokud potřebuješ zpracovateli něco vzkázat (nejasnosti, předpoklady, co doplnit), dej to úplně na konec pod nadpis „## Poznámky pro zpracovatele“ – tato část se do dokumentu nevkládá.',
      typ && typ !== 'auto' ? `Uživatel v nabídce zvolil druh výstupu: ${p.nazev}. ${p.pokyn} Drž se toho, pokud z dotazu zjevně nevyplývá, že chce něco jiného (např. se jen na něco ptá – pak [[ODPOVED]]).` : 'Druh výstupu urči sám podle zadání.',
      N.jmeno ? `Zpracovatel dokumentu je ${N.jmeno}${N.funkce ? ', ' + N.funkce : ''}.` : '',
    ].filter(Boolean).join('\n\n');
  }

  function zpravyProApi(zpravy) {
    const out = [];
    for (const z of zpravy) {
      if (z.role === 'user') {
        const obsah = [];
        for (const p of z.prilohy || []) {
          if (p.blok) obsah.push(p.blok);
          else obsah.push({ type: 'text', text: `[Příloha „${p.nazev}“ není na tomto zařízení k dispozici.]` });
        }
        obsah.push({ type: 'text', text: z.text || 'Zpracuj přiložené podklady.' });
        const pred = out[out.length - 1];
        if (pred && pred.role === 'user') pred.content.push(...obsah); else out.push({ role: 'user', content: obsah });
      } else if (z.text && !z.chyba?.startsWith('Odpověď se nedokončila')) {
        const pred = out[out.length - 1];
        if (pred && pred.role === 'assistant') pred.content += '\n\n' + z.text; else out.push({ role: 'assistant', content: z.text });
      }
    }
    while (out.length && out[out.length - 1].role === 'assistant') out.pop();
    return out;
  }

  // ───────── odeslání ─────────
  async function odeslat() {
    if (bezi) { bezi.ctrl.abort(); return; }
    const text = $('#dotaz').value.trim();
    if (!text && !prilohy.length) { $('#dotaz').focus(); return; }
    if (prilohy.some((p) => p.prace)) return toast('Počkejte, soubory se ještě zpracovávají');
    if (!prihlasen()) return chciHeslo(odeslat);
    if (!aktivni) {
      const k = LS.get(KONCEPT, {}); delete k.nova; LS.set(KONCEPT, k);
      aktivni = { id: noveId(), nazev: (text || prilohy[0]?.nazev || 'Nový chat').replace(/\s+/g, ' ').slice(0, 60), vytvoreno: Date.now(), upraveno: Date.now(), zpravy: [] };
      ulohy.push(aktivni);
    } else { const k = LS.get(KONCEPT, {}); delete k[aktivni.id]; LS.set(KONCEPT, k); }
    const u = aktivni;
    u.zpravy.push({ role: 'user', text, prilohy: prilohy.map(({ nazev, druh, blok, nahled, velikost: v }) => ({ nazev, druh, blok, nahled, velikost: v })), cas: Date.now() });
    prilohy = []; ulozPrilohy(); vykresliKarty(); $('#dotaz').value = ''; autoVyska();
    await generuj(u);
  }
  async function generuj(u, vetevNa = -1) {
    const typ = PRAC ? N.typ : undefined;
    const odp = { role: 'assistant', text: '', model: N.model, cas: Date.now(), bezi: true, typ };
    if (vetevNa >= 0) novaVetev(u, vetevNa, odp); else u.zpravy.push(odp);
    u.upraveno = Date.now();
    if (PRAC) vyber = -1;
    nastavHash(); vykresliKonverzaci(true); vykresliSeznam();
    await ulozUlohu(u, false);
    const telo = { model: N.model, system: systemovyPokyn(typ), messages: zpravyProApi(u.zpravy.slice(0, -1)), max_tokens: N.premysleni ? 32000 : PRAC ? 16000 : 8000, premysleni: !!N.premysleni };
    if (N.web) telo.web = { max_uses: 5 };
    if (JSON.stringify(telo).length > 28 * 1048576) {
      u.zpravy.pop(); odp.bezi = false;
      toast('Přílohy v tomto chatu jsou dohromady větší než 28 MB – založte nový chat'); vykresliKonverzaci(); return;
    }
    const ctrl = new AbortController(); bezi = { u, odp, ctrl }; nastavOdesilani();
    let posledniUlozeni = Date.now();
    try {
      const v = await zavolej(telo, ctrl.signal, (t, st) => {
        if (st.premysleni && !odp.premysleniOd) odp.premysleniOd = Date.now();
        if (t && odp.premysleniOd && !odp.premysleniDo) odp.premysleniDo = Date.now();
        odp.text = t; odp.premysleni = st.premysleni || undefined;
        odp.hledani = st.hledani.length ? st.hledani.map(({ dotaz, pocet }) => ({ dotaz, pocet })) : undefined;
        odp.zdroje = st.zdroje.length ? st.zdroje.slice(0, 30) : undefined;
        obnovPosledni(u);
        if (Date.now() - posledniUlozeni > 1500) { posledniUlozeni = Date.now(); DB.uloz('ulohy', u); }
      });
      odp.usage = v.usage;
      if (v.stop === 'max_tokens') odp.chyba = 'Odpověď je zkrácená – dosáhla maximální délky. Napište „pokračuj“.';
      else if (v.stop === 'refusal') odp.chyba = 'Na tuto žádost pushbutton neodpoví. Zkuste ji formulovat jinak.';
      else if (v.stop === 'pause_turn') odp.chyba = 'Hledání trvalo příliš dlouho a bylo přerušeno. Napište „pokračuj“.';
      if (odp.premysleniOd && !odp.premysleniDo) odp.premysleniDo = Date.now();
    } catch (e) {
      if (e.status === 401) { odhlasit(); }
      if (e.status === 402) toast('Došly vám kredity');
      odp.chyba = e.name === 'AbortError' ? (odp.text ? 'Zastaveno.' : 'Zastaveno před odpovědí.') : e.message;
    }
    odp.bezi = false; bezi = null; u.upraveno = Date.now();
    if (!odp.text && !odp.chyba) odp.chyba = 'Prázdná odpověď.';
    await ulozUlohu(u);
    vykresliSeznam();
    if (aktivni === u) { vykresliKonverzaci(); if (PRAC && odp.text && !odp.chyba && jeVystup(odp)) oznacNovyVystup(); }
    nastavOdesilani();
    if (!prihlasen()) chciHeslo();
    if (odp.text && !u.nazevRucne && !u.pojmenovano) pojmenuj(u);
  }
  async function znovu(u) {
    if (bezi) return;
    if (!prihlasen()) return chciHeslo(() => znovu(u));
    const posl = u.zpravy[u.zpravy.length - 1];
    // Hotová odpověď se nezahodí – nová vznikne jako další verze (přepínač ‹ 2 / 2 ›)
    if (posl && posl.role === 'assistant' && posl.text && u.zpravy.length >= 2) return generuj(u, u.zpravy.length - 1);
    while (u.zpravy.length && u.zpravy[u.zpravy.length - 1].role === 'assistant') u.zpravy.pop();
    if (!u.zpravy.length) return;
    await generuj(u);
  }

  // ───────── verze (větve) konverzace ─────────
  // Zpráva v místě větvení drží vetve = [ocas0, ocas1, …] (každý ocas = zprávy od tohoto místa do konce) a vetev = index aktuální.
  const projdiZpravy = (zs, f) => { for (const z of zs || []) { if (!z) continue; f(z); for (const t of z.vetve || []) projdiZpravy(t, f); } };
  function ulozVetev(u, b) {
    const z = u.zpravy[b];
    z.vetve[z.vetev] = u.zpravy.slice(b).map((x, j) => (j ? x : { ...x, vetve: undefined, vetev: undefined }));
    return z.vetve;
  }
  function novaVetev(u, b, nova) {
    const z = u.zpravy[b];
    if (!z.vetve) { z.vetve = []; z.vetev = 0; }
    const V = ulozVetev(u, b);
    Object.assign(nova, { vetve: V, vetev: V.length }); V.push(null);
    u.zpravy = u.zpravy.slice(0, b).concat([nova]);
  }
  async function prepniVetev(u, b, k) {
    if (bezi) return toast('Počkejte na dokončení odpovědi');
    const z = u.zpravy[b]; if (!z?.vetve) return;
    const V = ulozVetev(u, b), t = V[k]; if (!t) return;
    u.zpravy = u.zpravy.slice(0, b).concat([Object.assign({}, t[0], { vetve: V, vetev: k })], t.slice(1));
    if (PRAC) vyber = -1;
    u.upraveno = Date.now(); await ulozUlohu(u); vykresliKonverzaci();
  }
  const verzeHtml = (z, i) => (z.vetve && z.vetve.length > 1 ? `<span class="verze-nav"><button class="ikona mala" data-akce="vetev" data-k="${z.vetev - 1}" data-i="${i}" ${z.vetev ? '' : 'disabled'} title="Předchozí verze">${IK.left}</button><span>${z.vetev + 1} / ${z.vetve.length}</span><button class="ikona mala" data-akce="vetev" data-k="${z.vetev + 1}" data-i="${i}" ${z.vetev < z.vetve.length - 1 ? '' : 'disabled'} title="Další verze">${IK.right}</button></span>` : '');
  let upravujiZpravu = -1;
  async function odeslatUpravu(u, i, text) {
    if (bezi) return;
    if (!prihlasen()) return chciHeslo(() => odeslatUpravu(u, i, text));
    const puv = u.zpravy[i];
    upravujiZpravu = -1;
    if (!text.trim() && !puv.prilohy?.length) return vykresliKonverzaci();
    novaVetev(u, i, { role: 'user', text: text.trim(), prilohy: puv.prilohy, cas: Date.now() });
    await generuj(u);
  }
  async function pojmenuj(u) {
    u.pojmenovano = true;
    const prvni = u.zpravy.find((z) => z.role === 'user'), odp = u.zpravy.find((z) => z.role === 'assistant' && z.text);
    try {
      const v = await zavolej({ ucel: 'nazev', model: 'claude-haiku-5-5', max_tokens: 40, system: 'Vymysli krátký český název chatu (2–6 slov) podle zadání. Odpověz jen názvem, bez uvozovek a tečky.', messages: [{ role: 'user', content: `Zadání: ${(prvni?.text || prvni?.prilohy?.map((p) => p.nazev).join(', ') || '').slice(0, 1500)}\n\nZačátek odpovědi: ${(odp ? rozeber(odp).telo : '').slice(0, 600)}` }] });
      const n = v.text.trim().replace(/^["„]|["“.]$/g, '').slice(0, 70);
      if (n && !u.nazevRucne) { u.nazev = n; await ulozUlohu(u); vykresliSeznam(); if (aktivni === u) vykresliTitul(); }
    } catch { /* název je jen bonus */ }
  }

  // ───────── skladatel zprávy ─────────
  const dotaz = $('#dotaz');
  function autoVyska() { dotaz.style.height = 'auto'; dotaz.style.height = Math.min(dotaz.scrollHeight, 240) + 'px'; }
  let konceptCas;
  dotaz.addEventListener('input', () => { autoVyska(); clearTimeout(konceptCas); konceptCas = setTimeout(ulozKoncept, 300); nastavOdesilani(); });
  dotaz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (e.ctrlKey || e.metaKey || !matchMedia('(pointer:coarse)').matches)) { e.preventDefault(); odeslat(); }
  });
  $('#skladatel').addEventListener('submit', (e) => { e.preventDefault(); odeslat(); });
  function nastavOdesilani() {
    const b = $('#btnOdeslat');
    b.innerHTML = bezi ? IK.stop : IK.send;
    b.title = bezi ? 'Zastavit' : 'Odeslat (Enter)';
    b.classList.toggle('zastavit', !!bezi);
    b.disabled = !bezi && !dotaz.value.trim() && !prilohy.length;
    const r = $('#rozpis');
    const n = prilohy.length; r.textContent = n ? `${n} ${tvar(n, 'příloha', 'přílohy', 'příloh')}` : '';
  }
  function vykresliPrepinace() {
    for (const [id, k] of [['#btnWeb', 'web'], ['#btnPremysleni', 'premysleni']]) { const b = $(id); b.classList.toggle('zapnuto', !!N[k]); b.setAttribute('aria-pressed', N[k] ? 'true' : 'false'); }
  }
  $('#btnWeb').addEventListener('click', () => { N.web = !N.web; ulozN(); vykresliPrepinace(); toast(N.web ? 'Hledání na webu zapnuto' : 'Hledání na webu vypnuto'); });
  $('#btnPremysleni').addEventListener('click', () => { N.premysleni = !N.premysleni; ulozN(); vykresliPrepinace(); toast(N.premysleni ? 'Rozšířené přemýšlení zapnuto' : 'Rozšířené přemýšlení vypnuto'); });
  vykresliPrepinace();
  $('#model').value = N.model;
  $('#model').addEventListener('change', (e) => { N.model = e.target.value; ulozN(); });
  if (PRAC) { $('#typ').value = N.typ; $('#typ').addEventListener('change', (e) => { N.typ = e.target.value; ulozN(); }); }

  // přílohy
  $('#btnPriloha').addEventListener('click', () => $('#soubor').click());
  $('#soubor').addEventListener('change', (e) => { pridejPrilohy([...e.target.files]); e.target.value = ''; });
  dotaz.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); pridejPrilohy(f); } });
  const cilPretazeni = PRAC ? $('#levy') : $('#hlavni');
  let pretah = null;
  cilPretazeni.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); if (!pretah) { pretah = document.createElement('div'); pretah.className = 'pretahni'; pretah.innerHTML = '<div>Pusťte soubory sem</div>'; cilPretazeni.appendChild(pretah); } });
  cilPretazeni.addEventListener('dragleave', (e) => { if (!cilPretazeni.contains(e.relatedTarget) && pretah) { pretah.remove(); pretah = null; } });
  cilPretazeni.addEventListener('drop', (e) => { if (pretah) { pretah.remove(); pretah = null; } if (e.dataTransfer?.files?.length) { e.preventDefault(); pridejPrilohy([...e.dataTransfer.files]); } });

  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const dataUrl = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Soubor nelze přečíst.')); r.readAsDataURL(f); });
  async function zmensiObrazek(f, max = 2000) {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Obrázek nelze otevřít (HEIC uložte jako JPG).')); i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } finally { URL.revokeObjectURL(url); }
  }
  async function nahled(dataU) { // malý náhled do karty
    const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = dataU; });
    const k = 96 / Math.max(img.naturalWidth, img.naturalHeight); const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  async function docxText(buf) {
    const zip = await S.rozbalZip(buf); const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('Soubor není dokument Word.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml'); const out = [];
    const pt = (p) => [...p.getElementsByTagNameNS(W, '*')].map((el) => (el.localName === 't' ? el.textContent : el.localName === 'tab' ? '\t' : el.localName === 'br' ? '\n' : '')).join('');
    const projdi = (el) => { for (const c of el.children) { if (c.localName === 'p') out.push(pt(c)); else if (c.localName === 'tbl') { for (const tr of c.children) if (tr.localName === 'tr') out.push('| ' + [...tr.children].filter((x) => x.localName === 'tc').map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(pt).join(' ').trim()).join(' | ') + ' |'); out.push(''); } else projdi(c); } };
    projdi(doc.getElementsByTagNameNS(W, 'body')[0] || doc.documentElement);
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function xlsxText(buf) {
    const zip = await S.rozbalZip(buf); const P = new DOMParser();
    const sd = []; const ss = await zip.text('xl/sharedStrings.xml');
    if (ss) for (const si of P.parseFromString(ss, 'application/xml').getElementsByTagName('si')) sd.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    const wb = await zip.text('xl/workbook.xml');
    const jm = wb ? [...P.parseFromString(wb, 'application/xml').getElementsByTagName('sheet')].map((s) => s.getAttribute('name')) : [];
    const listy = zip.poradi.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const sl = (r) => { const m = (r || '').match(/^[A-Z]+/); let n = 0; if (m) for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    const out = [];
    for (let i = 0; i < listy.length; i++) {
      const d = P.parseFromString(await zip.text(listy[i]), 'application/xml'); out.push(`### List: ${jm[i] || 'List ' + (i + 1)}`);
      let c = 0;
      for (const row of d.getElementsByTagName('row')) {
        if (++c > 3000) { out.push('… (další řádky vynechány)'); break; }
        const h = [];
        for (const cel of row.getElementsByTagName('c')) { const t = cel.getAttribute('t'), v = cel.getElementsByTagName('v')[0]?.textContent ?? ''; const x = t === 's' ? sd[+v] ?? '' : t === 'inlineStr' ? [...cel.getElementsByTagName('t')].map((q) => q.textContent).join('') : v; const ix = sl(cel.getAttribute('r')); h[ix >= 0 ? ix : h.length] = String(x).replace(/[\r\n;]+/g, ' '); }
        if (h.some((x) => x)) out.push(Array.from(h, (x) => x ?? '').join(';'));
      }
      out.push('');
    }
    return out.join('\n');
  }
  async function zpracujSoubor(f) {
    const p = pripona(f.name || ''), typ = f.type || '';
    if (p === 'pdf' || typ === 'application/pdf') {
      if (f.size > 25 * 1048576) throw new Error('PDF je větší než 25 MB.');
      const d = await dataUrl(f); return { druh: 'PDF', blok: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.split(',')[1] }, title: f.name } };
    }
    if (typ.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'].includes(p)) {
      const d = await zmensiObrazek(f); return { druh: 'FOTO', nahled: await nahled(d), velikost: Math.round(d.length * 0.75), blok: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } } };
    }
    let text;
    if (p === 'docx') text = await docxText(await f.arrayBuffer());
    else if (p === 'xlsx') text = await xlsxText(await f.arrayBuffer());
    else if (['txt', 'csv', 'md', 'json', 'xml', 'html', 'htm', 'eml', 'log', 'tsv'].includes(p) || typ.startsWith('text/')) text = await f.text();
    else if (p === 'doc' || p === 'xls') throw new Error(`starý formát .${p} – uložte ho jako .${p}x.`);
    else throw new Error(`typ .${p || '?'} zatím neumím.`);
    if (!text.trim()) throw new Error('soubor neobsahuje text.');
    return { druh: p.toUpperCase().slice(0, 4), blok: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text.slice(0, 600000) }, title: f.name } };
  }
  async function pridejPrilohy(seznam) {
    for (const f of seznam) {
      const pol = { id: noveId(), nazev: f.name || 'obrázek.png', velikost: f.size, druh: pripona(f.name || '').toUpperCase() || '…', prace: true };
      prilohy.push(pol); vykresliKarty();
      try { Object.assign(pol, await zpracujSoubor(f)); }
      catch (e) { prilohy = prilohy.filter((x) => x !== pol); toast(`${pol.nazev}: ${e.message}`); }
      pol.prace = false; vykresliKarty(); ulozPrilohy();
    }
  }
  function vykresliKarty() {
    $('#karty').innerHTML = prilohy.map((p) => `<div class="karta${p.prace ? ' prace' : ''}" data-id="${p.id}"><span class="k-ik">${p.nahled ? `<img src="${p.nahled}" alt="">` : esc(p.druh)}</span><span class="k-txt"><b title="${esc(p.nazev)}">${esc(p.nazev)}</b><small>${p.prace ? 'zpracovávám…' : velikost(p.velikost || 0)}</small></span><button type="button" class="ikona mala" aria-label="Odebrat">${IK.x}</button></div>`).join('');
    $$('#karty .karta button').forEach((b) => { b.onclick = () => { prilohy = prilohy.filter((x) => x.id !== b.parentElement.dataset.id); vykresliKarty(); ulozPrilohy(); }; });
    nastavOdesilani();
  }

  // ───────── výstupy (ai.pushbutton.cz) ─────────
  function aktualniVyber() {
    const o = odpovedi(aktivni);
    if (!o.length) return -1;
    return o.includes(vyber) ? vyber : o[o.length - 1];
  }
  function vystupData(z) {
    const d = S.dokument(rozeber(z).telo || '');
    const m = z.vystup || {};
    const p = PRESETY[z.typ] || PRESETY.auto;
    return {
      d,
      sablona: m.sablona || N.sablona,
      druh: m.druh ?? p.druh,
      nazev: m.nazev ?? (d.nazev || aktivni?.nazev || ''),
      lokalita: m.lokalita ?? N.lokalita,
      podpis: m.podpis ?? !!p.podpis,
    };
  }
  let vystupCas = 0;
  function vykresliVystupZpozdene() { if (vystupCas) return; vystupCas = setTimeout(() => { vystupCas = 0; vykresliVystup(); }, 350); }
  function vykresliVystup() {
    if (!PRAC) return;
    const o = odpovedi(aktivni), i = aktualniVyber(), z = i >= 0 ? aktivni.zpravy[i] : null;
    const poradi = o.indexOf(i);
    $('#verze').textContent = z ? `Výstup ${poradi + 1} z ${o.length}` : 'Žádný výstup';
    $('#btnPred').disabled = poradi <= 0; $('#btnDalsi').disabled = poradi < 0 || poradi >= o.length - 1;
    const hotovo = !!(z && z.text && !z.bezi);
    const r = z ? rozeber(z) : null, email = r?.typ === 'email';
    ['#btnUpravit', '#btnKopirovat', '#btnPdf', '#btnWord', '#btnEml', '#btnPosta'].forEach((s) => { $(s).disabled = !hotovo; });
    $('#btnExcel').disabled = !hotovo || email || !Dk.tabulkyZMd(r.telo).length;
    $$('.jen-dok').forEach((el) => el.classList.toggle('skryt', email));
    $$('.jen-email').forEach((el) => el.classList.toggle('skryt', !email));
    $('#poleDok').classList.toggle('skryt', email);
    $('#poleDok').classList.toggle('neaktivni', !z);
    const platno = $('#platno');
    if (!email) delete platno.dataset.email;
    if (email) return vykresliEmail(z, i, r.email);
    if (!z) {
      platno.innerHTML = `<div class="papir-prazdny"><div class="pp-ikona">${IK.doc}</div><b>Výstup se zobrazí zde</b><span>Zadejte úkol vlevo nebo otevřete chat z pushbutton.cz.<br>Dokument stáhnete jako Word, PDF nebo Excel, e-mail otevřete rovnou v poště.</span></div>`;
      return;
    }
    const v = vystupData(z);
    if (document.activeElement?.closest?.('#poleDok') == null) {
      $('#vSablona').value = v.sablona === 'vlastni' && !vlastniSablona ? 'ps' : v.sablona;
      $('#vDruh').value = v.druh; $('#vNazev').value = v.nazev; $('#vLokalita').value = v.lokalita; $('#vPodpis').checked = v.podpis;
    }
    $('#btnUpravit').classList.toggle('zapnuto', upravuji);
    $('#btnUpravit').querySelector('span').textContent = upravuji ? 'Hotovo' : 'Upravit';
    if (upravuji) {
      if (!$('#editor')) { platno.innerHTML = `<div class="editor-obal"><p class="drobne">Úpravy textu (Markdown). Změny se ukládají průběžně a promítnou se do exportu.</p><textarea id="editor" spellcheck="true"></textarea></div>`; $('#editor').value = r.telo; $('#editor').addEventListener('input', (e) => { z.text = r.prefix + e.target.value; z.upravenoRucne = true; aktivni.upraveno = Date.now(); clearTimeout(editCas); editCas = setTimeout(() => ulozUlohu(aktivni), 600); }); }
      return;
    }
    const sabl = v.sablona === 'neutral' ? 'neutral' : 'ps';
    const poz = v.d.poznamky.length ? `<div class="poznamky"><b>Poznámky pro zpracovatele</b><div class="md">${S.htmlBloky(v.d.poznamky)}</div><small>Do dokumentu se nevkládají.</small></div>` : '';
    const vlastni = v.sablona === 'vlastni' ? `<div class="poznamky info">Export do Wordu použije vaši šablonu ${vlastniSablona ? '„' + esc(vlastniSablona.nazev) + '“' : '(zatím nenahraná – nahrajte ji v Nastavení)'}. Náhled ukazuje neutrální vzhled.</div>` : '';
    const scroll = platno.scrollTop;
    platno.innerHTML = `${vlastni}${poz}${S.nahledHtml({ sablona: v.sablona === 'vlastni' ? 'neutral' : sabl, druh: v.druh, nazev: v.nazev, lokalita: v.lokalita, jmeno: N.jmeno, funkce: N.funkce, firma: N.firma, podpis: v.podpis, bloky: v.d.bloky })}${z.bezi ? '<div class="pise">Píšu…</div>' : ''}`;
    platno.scrollTop = scroll;
  }
  function vykresliEmail(z, i, e) {
    const platno = $('#platno');
    const klic = aktivni.id + ':' + i;
    if (!z.bezi && platno.dataset.email === klic && $('#eText')) return; // nepřekreslovat během úprav
    platno.dataset.email = z.bezi ? '' : klic;
    platno.innerHTML = `<div class="posta">
      <div class="posta-hlava"><span class="posta-ikona">${IK.mail}</span><b>Nový e-mail</b>${z.bezi ? '<span class="drobne">Píšu…</span>' : '<span class="drobne">Upravte a otevřete v poště</span>'}</div>
      <label class="posta-radek"><span>Komu</span><input id="eKomu" type="email" multiple placeholder="adresa@firma.cz"></label>
      <label class="posta-radek"><span>Kopie</span><input id="eKopie" placeholder=""></label>
      <label class="posta-radek"><span>Předmět</span><input id="ePredmet"></label>
      <textarea id="eText" spellcheck="true"></textarea>
    </div>
    <p class="drobne posta-info"><b>Otevřít v poště</b> vytvoří koncept ve výchozím poštovním programu (Outlook, Pošta, Gmail…). Delší e-mail raději přes <b>Stáhnout pro Outlook</b> – soubor .eml se otevře jako koncept připravený k odeslání.</p>`;
    $('#eKomu').value = e.komu; $('#eKopie').value = e.kopie; $('#ePredmet').value = e.predmet; $('#eText').value = e.text;
    const ta = $('#eText'); const vyska = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight + 4, 320) + 'px'; }; vyska();
    const zmena = (k) => (ev) => {
      z.email = { ...rozeberEmail(rozeber({ text: z.text }).telo), ...(z.email || {}), [k]: ev.target.value };
      if (k === 'text') vyska();
      aktivni.upraveno = Date.now(); clearTimeout(editCas); editCas = setTimeout(() => { ulozUlohu(aktivni); const k2 = $(`.vystup-karta[data-i="${i}"]`); if (k2) k2.outerHTML = vystupKarta(aktivni, z, i); }, 600);
    };
    $('#eKomu').addEventListener('input', zmena('komu')); $('#eKopie').addEventListener('input', zmena('kopie'));
    $('#ePredmet').addEventListener('input', zmena('predmet')); $('#eText').addEventListener('input', zmena('text'));
  }
  function emailAktualni() { const z = vybranaZprava(); if (!z) return null; const r = rozeber(z); return r.typ === 'email' ? r.email : null; }
  function otevritVPoste() {
    const e = emailAktualni(); if (!e) return;
    const q = [];
    if (e.kopie) q.push('cc=' + encodeURIComponent(e.kopie));
    if (e.predmet) q.push('subject=' + encodeURIComponent(e.predmet));
    q.push('body=' + encodeURIComponent(bezMd(e.text).replace(/\r?\n/g, '\r\n')));
    const url = 'mailto:' + encodeURIComponent(e.komu || '').replace(/%40/g, '@').replace(/%2C/gi, ',') + '?' + q.join('&');
    if (url.length > 1900) toast('Dlouhý e-mail se v některých programech zkrátí – v tom případě použijte „Stáhnout pro Outlook“');
    const a = document.createElement('a'); a.href = url; document.body.appendChild(a); a.click(); a.remove();
  }
  const b64utf8 = (t) => { const b = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  const hlavicka = (t) => (/[^\x20-\x7e]/.test(t) ? '=?UTF-8?B?' + b64utf8(t) + '?=' : t);
  const adresy = (t) => String(t || '').split(/[,;]/).map((a) => a.trim()).filter(Boolean).map((a) => { const m = a.match(/^"?([^"<]*?)"?\s*<([^>]+)>$/); return m && m[1] ? hlavicka(m[1]) + ' <' + m[2] + '>' : a; }).join(', ');
  function stahniEml() {
    const e = emailAktualni(); if (!e) return;
    const hr = '----=_pushbutton_' + Date.now().toString(36);
    const zalom = (b) => b.replace(/.{1,76}/g, '$&\r\n');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${mdHtml(e.text)}</body></html>`;
    const hl = ['To: ' + adresy(e.komu), e.kopie ? 'Cc: ' + adresy(e.kopie) : '', 'Subject: ' + hlavicka(e.predmet || ''), 'X-Unsent: 1', 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${hr}"`].filter(Boolean).join('\r\n');
    const telo = `${hl}\r\n\r\n--${hr}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${zalom(b64utf8(bezMd(e.text)))}--${hr}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${zalom(b64utf8(html))}--${hr}--\r\n`;
    stahni(new Blob([telo], { type: 'message/rfc822' }), nazevSouboru(e.predmet || 'email', 'eml'));
    toast('Otevřete stažený soubor – zobrazí se jako koncept k odeslání');
  }
  let editCas;
  function vybranaZprava() { const i = aktualniVyber(); return i >= 0 ? aktivni.zpravy[i] : null; }
  function zmenMeta(k, hodnota) {
    const z = vybranaZprava(); if (!z) return;
    z.vystup = { ...(z.vystup || {}), [k]: hodnota };
    if (k === 'sablona') { N.sablona = hodnota; ulozN(); }
    aktivni.upraveno = Date.now(); clearTimeout(editCas); editCas = setTimeout(() => ulozUlohu(aktivni), 600);
    vykresliVystup();
  }
  function prepniMobil(kam) {
    if (!PRAC) return;
    $('#app').classList.toggle('zobraz-chat', kam === 'chat'); $('#app').classList.toggle('zobraz-vystup', kam === 'vystup');
    $('#tabChat').classList.toggle('akt', kam === 'chat'); $('#tabVystup').classList.toggle('akt', kam === 'vystup');
    if (kam === 'vystup') $('#tecka').classList.remove('vid');
  }
  function oznacNovyVystup() { if ($('#app').classList.contains('zobraz-chat')) $('#tecka').classList.add('vid'); }

  function exportData() {
    const z = vybranaZprava(); if (!z || !z.text) return null;
    const v = vystupData(z);
    return { z, v, telo: rozeber(z).telo, dok: { sablona: v.sablona === 'neutral' ? 'neutral' : 'ps', druh: v.druh, nazev: v.nazev, lokalita: v.lokalita, jmeno: N.jmeno, funkce: N.funkce, firma: N.firma, podpis: v.podpis, bloky: v.d.bloky } };
  }
  async function doWordu() {
    const x = exportData(); if (!x) return;
    try {
      let blob;
      if (x.v.sablona === 'vlastni') {
        if (!vlastniSablona) { toast('Vlastní šablona není nahraná – použita šablona Pražské služby'); blob = S.docxVestaveny({ ...x.dok, sablona: 'ps' }); }
        else blob = await S.docxDoSablony(x.dok, vlastniSablona.data);
      } else blob = S.docxVestaveny(x.dok);
      stahni(blob, nazevSouboru(x.v.nazev || x.v.druh, 'docx')); toast('Dokument Word stažen');
    } catch (e) { toast('Export do Wordu selhal: ' + e.message); }
  }
  function doPdf() {
    const x = exportData(); if (!x) return;
    $('#tiskObal').innerHTML = S.nahledHtml(x.dok);
    const puvodni = document.title; document.title = nazevSouboru(x.v.nazev || x.v.druh, 'pdf').replace(/\.pdf$/, '');
    const konec = () => { document.title = puvodni; $('#tiskObal').innerHTML = ''; window.removeEventListener('afterprint', konec); };
    window.addEventListener('afterprint', konec);
    setTimeout(() => window.print(), 50);
  }
  function kopirujVystup() {
    const e = emailAktualni(); if (e) return kopirujText(bezMd(e.text), mdHtml(e.text));
    const x = exportData(); if (!x) return;
    const html = `${x.v.nazev ? `<h1>${esc(x.v.nazev)}</h1>` : ''}${S.htmlBloky(x.v.d.bloky)}`;
    const text = x.telo.split(/\n##\s*Pozn[aá]mky pro zpracovatele/i)[0].trim();
    kopirujText(text, html);
  }
  const cistaBunka = (t) => S.prostyText(String(t ?? '')).trim();
  function naCsv(tabulky) {
    return '﻿' + tabulky.map((t) => {
      const n = Math.max(...t.rows.map((r) => r.length));
      const radky = t.rows.map((r) => Array.from({ length: n }, (_, i) => { const c = cistaBunka(r[i]); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';'));
      return (t.nadpis ? cistaBunka(t.nadpis) + '\r\n' : '') + radky.join('\r\n');
    }).join('\r\n\r\n');
  }
  function excelMenu() {
    const x = exportData(); if (!x) return;
    const tab = Dk.tabulkyZMd(x.telo), rozp = tab.filter((t) => Dk.jeRozpocet(t.rows));
    const m = $('#menuExcel');
    m.innerHTML = (rozp.length ? `<button data-x="vzorce">Rozpočet se vzorci (.xlsx)</button><button data-x="slepy">Slepý rozpočet (.xlsx)</button>` : '') + `<button data-x="csv">Tabulky jako CSV</button>`;
    m.classList.toggle('skryt');
  }
  $('#menuExcel')?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; $('#menuExcel').classList.add('skryt');
    const x = exportData(); if (!x) return;
    const nazev = x.v.nazev || x.v.druh;
    if (b.dataset.x === 'csv') { stahni(new Blob([naCsv(Dk.tabulkyZMd(x.telo))], { type: 'text/csv;charset=utf-8' }), nazevSouboru(nazev, 'csv')); return toast('CSV staženo'); }
    const slepy = b.dataset.x === 'slepy';
    const tab = Dk.tabulkyZMd(x.telo).filter((t) => Dk.jeRozpocet(t.rows));
    const blob = Dk.xlsxRozpocet(tab, { nazev, slepy, jmeno: N.jmeno, funkce: N.funkce, firma: (N.firma || '').toUpperCase().replace('A.S.', 'a.s.') });
    stahni(blob, (slepy ? 'Slepy_rozpocet_' : 'Rozpocet_') + nazevSouboru(nazev, 'xlsx')); toast(slepy ? 'Slepý rozpočet stažen' : 'Rozpočet se vzorci stažen');
  });

  if (PRAC) {
    $('#btnVyberChat').addEventListener('click', (e) => { e.stopPropagation(); const p = $('#panelChaty'); p.classList.toggle('skryt'); if (!p.classList.contains('skryt')) { vykresliSeznam(); $('#hledat').focus(); } });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#panelChaty') && !e.target.closest('#btnVyberChat')) $('#panelChaty').classList.add('skryt');
      if (!e.target.closest('.obal-menu')) $('#menuExcel').classList.add('skryt');
    });
    const posun = (k) => { const o = odpovedi(aktivni), p = o.indexOf(aktualniVyber()) + k; if (o[p] != null) { vyber = o[p]; upravuji = false; nastavHash(); vykresliKonverzaci(); } };
    $('#btnPred').addEventListener('click', () => posun(-1));
    $('#btnDalsi').addEventListener('click', () => posun(1));
    $('#btnUpravit').addEventListener('click', () => { upravuji = !upravuji; if (!upravuji) { vykresliKonverzaci(); } else vykresliVystup(); });
    $('#btnKopirovat').addEventListener('click', kopirujVystup);
    $('#btnWord').addEventListener('click', doWordu);
    $('#btnPdf').addEventListener('click', doPdf);
    $('#btnPosta').addEventListener('click', otevritVPoste);
    $('#btnEml').addEventListener('click', stahniEml);
    $('#btnExcel').addEventListener('click', (e) => { e.stopPropagation(); excelMenu(); });
    $('#vSablona').addEventListener('change', (e) => zmenMeta('sablona', e.target.value));
    $('#vDruh').addEventListener('input', (e) => zmenMeta('druh', e.target.value));
    $('#vNazev').addEventListener('input', (e) => zmenMeta('nazev', e.target.value));
    $('#vLokalita').addEventListener('input', (e) => zmenMeta('lokalita', e.target.value));
    $('#vPodpis').addEventListener('change', (e) => zmenMeta('podpis', e.target.checked));
    $('#tabChat').addEventListener('click', () => prepniMobil('chat'));
    $('#tabVystup').addEventListener('click', () => prepniMobil('vystup'));
  } else {
    $('#btnBok').addEventListener('click', () => { $('#bok').classList.add('otevreny'); $('#zaves').classList.add('vid'); });
    $('#btnZavritBok').addEventListener('click', zavriPanely);
    $('#zaves').addEventListener('click', zavriPanely);
    const doVystupu = async (e) => { // předat aktuální chat
      if (!aktivni) return;
      e.preventDefault(); await ulozUlohu(aktivni); await syncOdeslat();
      window.open(`${AI_URL}/#u=${aktivni.id}`, '_blank', 'noopener');
    };
    $('#odkazVystupy').addEventListener('click', doVystupu);
    $('#odkazDrobne').addEventListener('click', doVystupu);
  }

  // ───────── nastavení ─────────
  function otevriNastaveni() {
    $('#nPokyny').value = N.pokyny || '';
    $('#nJmeno').value = N.jmeno; $('#nFunkce').value = N.funkce; $('#nFirma').value = N.firma; $('#nLokalita').value = N.lokalita;
    $('#infoSablona').textContent = vlastniSablona ? vlastniSablona.nazev : 'nenahraná';
    $('#btnOdhlasit').textContent = heslo || token ? 'Odhlásit' : 'Přihlásit';
    const jeUcet = !heslo && !!token && ucet;
    $('#sekceUcet').classList.toggle('skryt', !jeUcet);
    if (jeUcet) { $('#infoUcet').textContent = `${ucet.jmeno} · ${ucet.email} · ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')} (1 kredit = 1 dotaz). Chaty zůstávají jen v tomto prohlížeči.`; nactiUcet().then(() => { if (ucet) $('#infoUcet').textContent = `${ucet.jmeno} · ${ucet.email} · ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')} (1 kredit = 1 dotaz). Chaty zůstávají jen v tomto prohlížeči.`; }); }
    $('#sekceUcty').classList.toggle('skryt', !heslo);
    if (heslo) nactiUcty();
    vykresliStavSync();
    $('#clonaNast').classList.remove('skryt');
  }
  $('#btnUcet').addEventListener('click', otevriNastaveni);
  $('#btnZavritNast').addEventListener('click', () => $('#clonaNast').classList.add('skryt'));
  $('#clonaNast').addEventListener('click', (e) => { if (e.target.id === 'clonaNast') $('#clonaNast').classList.add('skryt'); });
  $('#btnUlozitNast').addEventListener('click', () => {
    N.jmeno = $('#nJmeno').value.trim(); N.funkce = $('#nFunkce').value.trim(); N.firma = $('#nFirma').value.trim(); N.lokalita = $('#nLokalita').value.trim(); N.pokyny = $('#nPokyny').value.trim().slice(0, 4000);
    ulozN(); $('#clonaNast').classList.add('skryt'); toast('Nastavení uloženo'); vykresliKonverzaci();
  });
  $('#btnOdhlasit').addEventListener('click', () => { $('#clonaNast').classList.add('skryt'); if (heslo || token) { odhlasit(); omezModely(); toast('Odhlášeno'); } chciHeslo(); });

  // ───────── správa účtů (jen správce) ─────────
  const STAV_UCTU = { ceka: 'čeká na schválení', aktivni: 'aktivní', zamitnuto: 'zamítnutý', blokovano: 'zablokovaný' };
  async function nactiUcty() {
    const el = $('#seznamUcty'); el.innerHTML = '<p class="drobne">Načítám…</p>';
    try {
      const r = await fetch('/api/admin/ucty', { headers: { 'x-heslo': heslo } });
      const d = await r.json(); if (!r.ok) throw new Error(d.chyba || `chyba ${r.status}`);
      const ceka = d.ucty.filter((u) => u.stav === 'ceka').length;
      $('#infoUcty').textContent = (d.ucty.length ? `${d.ucty.length} ${tvar(d.ucty.length, 'účet', 'účty', 'účtů')}${ceka ? `, ${ceka} čeká na schválení` : ''}. ` : 'Zatím nikdo nemá účet. ')
        + (d.posta ? 'O nových účtech vám přijde e-mail.' : 'E-mailová upozornění nejsou zapnutá (chybí Cloudflare Email Routing).');
      el.innerHTML = d.ucty.map((u) => `<div class="ucet-radek ${u.stav}">
        <div class="ucet-info"><b>${esc(u.jmeno)}</b> <span class="drobne">${esc(u.email)}</span>
          <div class="drobne">${STAV_UCTU[u.stav] || esc(u.stav)} · ${u.kredity} ${tvar(u.kredity, 'kredit', 'kredity', 'kreditů')} · použito ${u.pouzito}${u.poznamka ? ' · ' + esc(u.poznamka) : ''}</div></div>
        <div class="ucet-akce">${u.stav === 'ceka' ? `<button class="tl hlavni-tl" data-ua="schvalit" data-id="${u.id}">Schválit</button><button class="tl" data-ua="zamitnout" data-id="${u.id}">Zamítnout</button>`
          : u.stav === 'aktivni' ? `<button class="tl" data-ua="kredity" data-pocet="5" data-id="${u.id}">+5</button><button class="tl" data-ua="kredity" data-pocet="20" data-id="${u.id}">+20</button><button class="tl" data-ua="kredity" data-pocet="?" data-id="${u.id}">Jiný počet</button><button class="tl" data-ua="blokovat" data-id="${u.id}">Blokovat</button>`
          : `<button class="tl" data-ua="schvalit" data-id="${u.id}">Povolit</button><button class="tl" data-ua="smazat" data-id="${u.id}">Smazat</button>`}</div></div>`).join('');
    } catch (e) { el.innerHTML = `<p class="drobne">Účty se nepodařilo načíst: ${esc(e.message)}</p>`; }
  }
  $('#seznamUcty').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ua]'); if (!b) return;
    let pocet = b.dataset.pocet;
    if (pocet === '?') { const x = prompt('Kolik kreditů přidat? (záporné číslo ubere)', '10'); if (x == null) return; pocet = parseInt(x, 10); if (!pocet) return; }
    if (b.dataset.ua === 'smazat' && !confirm('Smazat účet natrvalo?')) return;
    b.disabled = true;
    try {
      const r = await fetch('/api/admin/ucty', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ id: b.dataset.id, akce: b.dataset.ua, pocet: +pocet || 0 }) });
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      toast({ schvalit: 'Účet schválen', zamitnout: 'Účet zamítnut', blokovat: 'Účet zablokován', kredity: 'Kredity upraveny', smazat: 'Účet smazán' }[b.dataset.ua] || 'Hotovo');
    } catch (err) { toast('Nepodařilo se: ' + err.message); }
    nactiUcty();
  });
  $('#btnNahrajSablonu').addEventListener('click', () => $('#souborSablona').click());
  $('#souborSablona').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const buf = await f.arrayBuffer(); const z = await S.rozbalZip(buf); if (!(await z.text('word/document.xml'))) throw new Error('není to dokument Word'); vlastniSablona = { nazev: f.name, data: buf }; await DB.uloz('stav', { id: 'sablona', ...vlastniSablona }); $('#infoSablona').textContent = f.name; toast('Šablona nahrána'); vykresliVystup(); }
    catch (err) { toast('Šablonu nelze použít: ' + err.message); }
  });
  $('#btnSmazSablonu').addEventListener('click', async () => { vlastniSablona = null; await DB.smaz('stav', 'sablona'); $('#infoSablona').textContent = 'nenahraná'; vykresliVystup(); });
  $('#btnZaloha').addEventListener('click', () => {
    const data = { verze: 2, vytvoreno: new Date().toISOString(), ulohy: ulohy.filter((u) => u.zpravy.length) };
    stahni(new Blob([JSON.stringify(data)], { type: 'application/json' }), `pushbutton_zaloha_${new Date().toISOString().slice(0, 10)}.json`);
  });
  $('#btnObnova').addEventListener('click', () => $('#souborZaloha').click());
  $('#souborZaloha').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); const seznam = Array.isArray(d.ulohy) ? d.ulohy : [];
      let n = 0;
      for (const u of seznam) {
        if (!u?.id || !Array.isArray(u.zpravy)) continue;
        const m = ulohy.find((x) => x.id === u.id);
        if (m && (m.upraveno || 0) >= (u.upraveno || 0)) continue;
        if (m) Object.assign(m, u); else ulohy.push(u);
        await ulozUlohu(m || u); n++;
      }
      toast(`Obnoveno ${n} ${tvar(n, 'chat', 'chaty', 'chatů')}`); vykresliSeznam(); vykresliStavSync();
    } catch { toast('Soubor zálohy nelze přečíst'); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('#clonaNast').classList.add('skryt'); zavriPanely(); $('#menuExcel')?.classList.add('skryt'); }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); novy(); }            // nový chat
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (PRAC) $('#btnVyberChat').click(); else { $('#bok').classList.add('otevreny'); $('#hledat').focus(); } } // hledat v chatech
  });

  // varování při odchodu během psaní odpovědi (rozpracovaný text se i tak uloží)
  window.addEventListener('beforeunload', (e) => {
    ulozKoncept();
    if (bezi) { DB.uloz('ulohy', bezi.u); e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', ulozKoncept);
  window.addEventListener('hashchange', () => { const c = cilZHashe(); if (c && (!aktivni || c.id !== aktivni.id || c.v !== vyber) && ulohy.some((u) => u.id === c.id)) otevri(c.id, c.v); });

  // ───────── start ─────────
  (async function start() {
    ulohy = (await DB.vse('ulohy')).filter((u) => u && Array.isArray(u.zpravy));
    // odpověď přerušená zavřením stránky
    for (const u of ulohy) {
      let zmena = false;
      const vse = []; projdiZpravy(u.zpravy, (z) => vse.push(z));
      for (const z of vse) if (z.bezi) { z.bezi = false; z.chyba = z.text ? 'Odpověď se nedokončila – stránka byla zavřena. Text výše je uložený.' : 'Odpověď se nedokončila – stránka byla zavřena.'; zmena = true; }
      if (zmena) DB.uloz('ulohy', u);
    }
    const st = await DB.get('stav', 'prilohy'); if (st?.seznam?.length) prilohy = st.seznam;
    const sb = await DB.get('stav', 'sablona'); if (sb?.data) vlastniSablona = { nazev: sb.nazev, data: sb.data };
    const c = cilZHashe(); const posledni = LS.get('pb_posledni', null);
    if (c && ulohy.some((u) => u.id === c.id)) otevri(c.id, c.v);
    else if (!c && posledni && ulohy.some((u) => u.id === posledni)) otevri(posledni);
    else { vykresliSeznam(); vykresliKonverzaci(); nactiKoncept(); }
    pripraveno = true;
    vykresliKarty();
    omezModely(); vykresliKredity();
    if (heslo) syncStahnout(!LS.get('pb_sync_uplna', false));
    else if (token) { await nactiUcet(); if (ucet?.stav === 'ceka') chciHeslo(); }
    else chciHeslo();
    if (!matchMedia('(pointer:coarse)').matches) dotaz.focus();
  })();
})();
