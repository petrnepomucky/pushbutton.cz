// PushButtON — administrace na ai.pushbutton.cz/admin (jen správce s heslem)
// Agenti (pokyny, zdroje, vzory, viditelnost, kredity), zdroje informací, vzorové dokumenty pro výstup do Wordu, účty.
(function () {
  'use strict';
  const S = window.Sablona, D = window.Dokumenty;
  const esc = S.esc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
  const SS = { get(k, d) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} } };

  let heslo = SS.get('pb_heslo', null) || LS.get('pb_heslo', null);
  let agenti = [], zdroje = [];
  let sekce = (location.hash.match(/^#(agenti|zdroje|vzory|ucty)/) || [])[1] || 'agenti';
  let upravuji = null; // rozpracovaný agent v editoru

  const I = (d, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IK = {
    bot: I('<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/>'),
    kniha: I('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>'),
    doc: I('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>'),
    lide: I('<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.6M21 20a6 6 0 0 0-4-5.6"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>', 16),
    upload: I('<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>', 16),
    text: I('<path d="M4 6h16M4 12h16M4 18h10"/>', 16),
    globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 16),
    x: I('<path d="M18 6 6 18M6 6l12 12"/>'),
    edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 16),
    trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 16),
    eye: I('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 16),
    redo: I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 16),
    down: I('<path d="M12 4v12M6 12l6 6 6-6M4 20h16"/>', 16),
    play: I('<path d="M7 4v16l13-8z"/>', 16),
    copy: I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', 16),
    up: I('<path d="m6 15 6-6 6 6"/>', 16),
    dn: I('<path d="m6 9 6 6 6-6"/>', 16),
    zpet: I('<path d="m15 18-6-6 6-6"/>', 16),
    chat: I('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', 16),
  };
  const znak = () => `<span class="znak-tl" aria-hidden="true"></span><span class="znak-txt">PushButt<b>ON</b><small>Administrace</small></span>`;
  const tvar = (n, a, b, c) => (n === 1 ? a : n >= 2 && n <= 4 ? b : c);
  const velikost = (b) => (b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB');
  const tisice = (n) => Math.round(n).toLocaleString('cs-CZ');
  const MODELY = { '': 'Podle volby uživatele', 'claude-haiku-5-5': 'Rychlý (Haiku)', 'claude-sonnet-5-5': 'Standard (Sonnet)', 'claude-opus-5-5': 'Přesný (Opus) – jen správce' };
  const BARVY = ['#f2c12e', '#f59e0b', '#ef6c4a', '#e5484d', '#d6409f', '#8e4ec6', '#6e56cf', '#3e63dd', '#0090ff', '#12a594', '#30a46c', '#8d8d86'];
  const TYPY = { text: 'Text', pdf: 'PDF', obrazek: 'Obrázek', docx: 'Word' };

  // odhad tokenů na dotaz (pro představu o ceně)
  function tokeny(z) {
    if (!z) return 0;
    if (z.druh === 'vzor') return (z.textu || 0) / 3.2;
    if (z.typ === 'pdf') return (z.meta?.stran || Math.max(1, z.velikost / 60000)) * 2200;
    if (z.typ === 'obrazek') return 1600;
    return (z.znaku || 0) / 3.2;
  }

  // ───────── kostra ─────────
  document.body.innerHTML = `
    <div class="adm">
      <aside class="adm-bok">
        <a class="znak" href="/admin">${znak()}</a>
        <nav class="adm-nav" id="nav">
          <button data-sekce="agenti">${IK.bot}<span>Agenti</span><i id="pocetAgenti"></i></button>
          <button data-sekce="zdroje">${IK.kniha}<span>Zdroje informací</span><i id="pocetZdroje"></i></button>
          <button data-sekce="vzory">${IK.doc}<span>Vzory dokumentů</span><i id="pocetVzory"></i></button>
          <button data-sekce="ucty">${IK.lide}<span>Účty</span><i id="pocetUcty"></i></button>
        </nav>
        <div class="adm-bok-pata">
          <a class="tl" href="/">${IK.chat}<span>Otevřít chat</span></a>
          <button class="odkaz" id="btnOdhlasit">Odhlásit</button>
        </div>
      </aside>
      <main class="adm-hlavni" id="hlavni"></main>
    </div>
    <div class="clona skryt" id="clonaPrihl"><form class="okno male" id="formPrihl">
      <div class="znak velky">${znak()}</div>
      <p>Administrace je jen pro správce. Přihlaste se heslem aplikace.</p>
      <input type="password" id="heslo" autocomplete="current-password" placeholder="Heslo správce" required>
      <label class="zatrz"><input type="checkbox" id="pamatovat" checked> Pamatovat na tomto zařízení</label>
      <div class="hlaseni" id="hlaseniPrihl"></div>
      <button class="tl hlavni-tl plne" type="submit">Přihlásit</button>
      <p class="drobne"><a href="/">Zpět do chatu</a></p>
    </form></div>
    <div class="clona skryt" id="clonaDialog"><div class="okno" id="dialog"></div></div>
    <input type="file" id="souborZdroj" multiple hidden accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.json,.xml,.html,.htm,image/*">
    <input type="file" id="souborVzor" hidden accept=".docx,.dotx">
    <div class="toast skryt" id="toast"></div>`;

  let toastCas;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('skryt'); clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 3200); }
  function stahni(blob, jm) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = jm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

  // ───────── API ─────────
  async function api(cesta, { metoda = 'GET', telo } = {}) {
    const r = await fetch(cesta, { method: metoda, headers: { 'x-heslo': heslo || '', ...(telo ? { 'content-type': 'application/json' } : {}) }, body: telo ? JSON.stringify(telo) : undefined });
    let d = {}; try { d = await r.json(); } catch {}
    if (r.status === 401) { prihlaseni(); throw new Error('Přihlaste se znovu.'); }
    if (!r.ok) throw new Error(d.chyba || `Chyba serveru (${r.status}).`);
    return d;
  }
  async function nacti() {
    const d = await api('/api/admin/agenti');
    agenti = d.agenti; zdroje = d.zdroje;
    vykresliPocty();
  }

  // ───────── přihlášení ─────────
  function prihlaseni() { $('#clonaPrihl').classList.remove('skryt'); setTimeout(() => $('#heslo').focus(), 30); }
  $('#formPrihl').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value; $('#hlaseniPrihl').textContent = 'Ověřuji…';
    try {
      const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
      if (!r.ok) { let m = 'Přihlášení selhalo.'; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      heslo = h; SS.set('pb_heslo', h); if ($('#pamatovat').checked) LS.set('pb_heslo', h);
      LS.set('pb_spravce', true);
      $('#clonaPrihl').classList.add('skryt'); $('#heslo').value = ''; $('#hlaseniPrihl').textContent = '';
      await start();
    } catch (err) { $('#hlaseniPrihl').textContent = err.message; }
  });
  $('#btnOdhlasit').addEventListener('click', () => { heslo = null; try { sessionStorage.removeItem('pb_heslo'); } catch {} LS.del('pb_heslo'); $('#hlavni').innerHTML = ''; prihlaseni(); });

  // ───────── navigace ─────────
  $('#nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sekce]'); if (!b) return;
    if (upravuji && sekce === 'agenti' && !confirm('Zahodit neuložené změny agenta?')) return;
    upravuji = null; sekce = b.dataset.sekce; vykresli();
  });
  function vykresliPocty() {
    const zd = zdroje.filter((z) => z.druh === 'zdroj').length, vz = zdroje.filter((z) => z.druh === 'vzor').length;
    $('#pocetAgenti').textContent = agenti.length || ''; $('#pocetZdroje').textContent = zd || ''; $('#pocetVzory').textContent = vz || '';
  }
  function vykresli() {
    $$('#nav [data-sekce]').forEach((b) => b.classList.toggle('akt', b.dataset.sekce === sekce));
    history.replaceState(null, '', '#' + sekce);
    if (sekce === 'agenti') return upravuji ? vykresliEditor() : vykresliAgenty();
    if (sekce === 'zdroje') return vykresliZdroje();
    if (sekce === 'vzory') return vykresliVzory();
    if (sekce === 'ucty') return vykresliUcty();
  }
  const hlava = (nadpis, popis, tlacitka = '') => `<header class="adm-hlava"><div><h1>${nadpis}</h1>${popis ? `<p>${popis}</p>` : ''}</div><div class="radek">${tlacitka}</div></header>`;
  const agentZnak = (a, cls = '') => `<span class="agent-znak ${cls}" style="--ag:${esc(a.barva || '#f2c12e')}">${esc(a.ikona || (a.nazev || '?').trim().charAt(0).toUpperCase())}</span>`;
  const pouzivaji = (id) => agenti.filter((a) => a.zdroje.includes(id) || a.vzory.includes(id));

  // ───────── AGENTI ─────────
  function vykresliAgenty() {
    const el = $('#hlavni');
    el.innerHTML = hlava('Agenti', 'Agent má vlastní pokyny, vybrané zdroje informací a vzorové dokumenty. Uživatelé si ho vyberou v chatu vedle volby modelu.', `<button class="tl" id="btnPredlohaTz" title="Agent s nástroji: archiv, předpisy, katastr, Hlídač státu, web, výpočty">${IK.bot}<span>Agent pro technické zprávy</span></button><button class="tl hlavni-tl" id="btnNovyAgent">${IK.plus}<span>Nový agent</span></button>`)
      + (agenti.length ? `<div class="agenti-mrizka">${agenti.map((a, i) => {
        const zd = a.zdroje.filter((id) => zdroje.some((z) => z.id === id)).length, vz = a.vzory.filter((id) => zdroje.some((z) => z.id === id)).length;
        return `<article class="agent-karta${a.aktivni ? '' : ' vypnuty'}" data-id="${a.id}">
          <div class="ak-hlava">${agentZnak(a, 'stredni')}<div><h3>${esc(a.nazev)}</h3><div class="stitky"><span class="stitek ${a.viditelnost === 'vsichni' ? 'zeleny' : ''}">${a.viditelnost === 'vsichni' ? 'Všichni přihlášení' : 'Jen správce'}</span>${a.aktivni ? '' : '<span class="stitek">Vypnutý</span>'}${a.kredity > 1 ? `<span class="stitek">${a.kredity} kredity/dotaz</span>` : ''}${a.nastroje?.zapnuto ? '<span class="stitek zeleny">Agentní režim</span>' : ''}</div></div></div>
          <p>${esc(a.popis || 'Bez popisu.')}</p>
          <div class="ak-info"><span>${IK.kniha}${zd} ${tvar(zd, 'zdroj', 'zdroje', 'zdrojů')}</span><span>${IK.doc}${vz} ${tvar(vz, 'vzor', 'vzory', 'vzorů')}${vz && !a.dokumenty ? ' (výstup vypnutý)' : ''}</span><span>${esc(MODELY[a.model] || '').replace(/ \(.*\)| –.*/, '') || ''}</span></div>
          <div class="ak-akce"><button class="tl" data-a="upravit">${IK.edit}<span>Upravit</span></button><a class="tl" href="/#agent=${a.id}" target="_blank" rel="noopener">${IK.play}<span>Vyzkoušet</span></a>
            <span class="mezera"></span><button class="ikona mala" data-a="nahoru" title="Posunout výš" ${i ? '' : 'disabled'}>${IK.up}</button><button class="ikona mala" data-a="dolu" title="Posunout níž" ${i < agenti.length - 1 ? '' : 'disabled'}>${IK.dn}</button></div>
        </article>`;
      }).join('')}</div>` : `<div class="prazdne-velke">${IK.bot}<h3>Zatím žádný agent</h3><p>Vytvořte prvního – například „Technické zprávy“ s vaším vzorem zprávy a podklady k zařízení.</p><button class="tl hlavni-tl" data-a="novy">${IK.plus}<span>Vytvořit agenta</span></button></div>`);
    $('#btnNovyAgent').onclick = () => novyAgent();
    $('#btnPredlohaTz').onclick = () => {
      const p = window.PredlohyAgentu?.tz; if (!p) return;
      novyAgent(); Object.assign(upravuji, JSON.parse(JSON.stringify(p)), { zdroje: zdroje.filter((z) => z.druh === 'zdroj').map((z) => z.id), vzory: [] });
      vykresli(); toast('Předloha načtena – vyberte zdroje do archivu a vzor zprávy, pak uložte');
    };
    el.onclick = async (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'novy') return novyAgent();
      const id = b.closest('[data-id]')?.dataset.id, i = agenti.findIndex((a) => a.id === id);
      if (b.dataset.a === 'upravit') { upravuji = JSON.parse(JSON.stringify(agenti[i])); return vykresli(); }
      if (b.dataset.a === 'nahoru' || b.dataset.a === 'dolu') {
        const j = b.dataset.a === 'nahoru' ? i - 1 : i + 1; [agenti[i], agenti[j]] = [agenti[j], agenti[i]];
        vykresliAgenty();
        try { await api('/api/admin/agenti', { metoda: 'POST', telo: { poradi: agenti.map((a) => a.id) } }); } catch (err) { toast(err.message); }
      }
    };
  }
  function novyAgent() {
    upravuji = { id: '', nazev: '', popis: '', ikona: '', barva: BARVY[agenti.length % BARVY.length], pokyny: '', navrhy: [], model: '', web: '', zdroje: [], vzory: [], dokumenty: true, viditelnost: 'spravce', aktivni: true, kredity: 1, nastroje: { zapnuto: false } };
    vykresli();
  }

  function vykresliEditor() {
    const a = upravuji, el = $('#hlavni');
    const n = a.nastroje || { zapnuto: false };
    const zd = zdroje.filter((z) => z.druh === 'zdroj'), vz = zdroje.filter((z) => z.druh === 'vzor');
    const vyber = (seznam, vybrane, jmeno, prazdne) => seznam.length ? `<div class="vyber-seznam">${seznam.map((z) => `<label class="vyber-polozka"><input type="checkbox" name="${jmeno}" value="${z.id}" ${vybrane.includes(z.id) ? 'checked' : ''}><span><b>${esc(z.nazev)}</b><small>${TYPY[z.typ] || z.typ} · ${velikost(z.velikost)}${z.url ? ' · web' : ''}${z.popis ? ' · ' + esc(z.popis) : ''}</small></span><em>≈ ${tisice(tokeny(z))} tok.</em></label>`).join('')}</div>` : `<p class="drobne">${prazdne}</p>`;
    el.innerHTML = `
      <header class="adm-hlava"><div><button class="odkaz zpet" id="btnZpet">${IK.zpet} Agenti</button><h1>${a.id ? esc(a.nazev) : 'Nový agent'}</h1></div>
        <div class="radek">${a.id ? `<button class="tl" id="btnDuplikovat">${IK.copy}<span>Duplikovat</span></button><button class="tl nebezpecne" id="btnSmazatAgenta">${IK.trash}<span>Smazat</span></button>` : ''}<button class="tl hlavni-tl" id="btnUlozitAgenta">Uložit</button></div></header>
      <form class="editor" id="editor" autocomplete="off">
        <div class="editor-hlavni">
          <section class="panel">
            <h2>Základ</h2>
            <div class="mrizka-ed">
              <label class="siroky">Název agenta<input name="nazev" maxlength="60" required placeholder="Např. Technické zprávy" value="${esc(a.nazev)}"></label>
              <label>Ikona<input name="ikona" maxlength="2" placeholder="TZ" value="${esc(a.ikona)}"></label>
            </div>
            <label>Krátký popis <small>(uvidí ho uživatelé při výběru agenta)</small><input name="popis" maxlength="300" placeholder="Píše technické zprávy podle vzoru a podkladů z revizí." value="${esc(a.popis)}"></label>
            <div class="barvy" role="radiogroup" aria-label="Barva">${BARVY.map((b) => `<label class="barva" style="--b:${b}"><input type="radio" name="barva" value="${b}" ${a.barva === b ? 'checked' : ''}><span></span></label>`).join('')}</div>
          </section>
          <section class="panel">
            <h2>Pokyny</h2>
            <p class="drobne">Co agent dělá, pro koho, jakým stylem a co nesmí. Platí pro každý chat s agentem (navíc k obecným pravidlům PushButtON).</p>
            <textarea name="pokyny" rows="12" maxlength="30000" placeholder="Jsi asistent pro psaní technických zpráv o servisu zařízení.&#10;&#10;– Piš věcně, v trpném rodě, bez zbytečných přívlastků.&#10;– Vždy uveď: předmět, rozsah prací, zjištěný stav, doporučení.&#10;– Čísla norem uváděj ve tvaru ČSN EN …&#10;– Když chybí údaj (datum, výrobní číslo), označ ho [doplnit].">${esc(a.pokyny)}</textarea>
            <label>Návrhy dotazů na úvodní obrazovce <small>(každý na nový řádek, nejvýš 6)</small><textarea name="navrhy" rows="3" placeholder="Napiš technickou zprávu podle přiložených fotek&#10;Shrň mi poslední revizi">${esc(a.navrhy.join('\n'))}</textarea></label>
          </section>
          <section class="panel">
            <div class="panel-hlava"><h2>Zdroje informací</h2><button type="button" class="odkaz" data-jdi="zdroje">${IK.plus} Přidat zdroje</button></div>
            <p class="drobne">Podklady, ze kterých agent odpovídá (ceníky, normy, manuály, interní postupy…). Server je vkládá do každého dotazu – uživatelé je nevidí ani nestáhnou.</p>
            ${vyber(zd, a.zdroje, 'zdroje', 'Zatím nemáte žádné zdroje. Přidejte je v sekci Zdroje informací.')}
          </section>
          <section class="panel">
            <div class="panel-hlava"><h2>Vzorové dokumenty</h2><button type="button" class="odkaz" data-jdi="vzory">${IK.plus} Nahrát vzor</button></div>
            <label class="zatrz prepinac-radek"><input type="checkbox" name="dokumenty" ${a.dokumenty ? 'checked' : ''}> Povolit výstup dokumentů podle vzorů (stažení ve Wordu)</label>
            <p class="drobne">Agent napíše dokument ve stejné struktuře jako vzor a uživatel ho stáhne jako .docx přímo ve vzoru – se záhlavím, zápatím, písmy a styly.</p>
            ${vyber(vz, a.vzory, 'vzory', 'Zatím nemáte žádné vzory. Nahrajte je v sekci Vzory dokumentů.')}
          </section>
        </div>
        <aside class="editor-bok">
          <section class="panel">
            <h2>Chování</h2>
            <label>Model<select name="model">${Object.entries(MODELY).map(([k, v]) => `<option value="${k}" ${a.model === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            <label>Hledání na webu<select name="web"><option value="" ${!a.web ? 'selected' : ''}>Podle přepínače uživatele</option><option value="zapnuto" ${a.web === 'zapnuto' ? 'selected' : ''}>Vždy zapnuté</option><option value="vypnuto" ${a.web === 'vypnuto' ? 'selected' : ''}>Vypnuté (jen podklady)</option></select></label>
            <label>Cena za dotaz <small>(kredity u uživatelů s účtem)</small><input type="number" name="kredity" min="1" max="20" value="${a.kredity}"></label>
          </section>
          <section class="panel" id="panelNastroje">
            <h2>Agentní režim</h2>
            <label class="zatrz prepinac-radek"><input type="checkbox" name="nz_zapnuto" ${n.zapnuto ? 'checked' : ''}> Agent pracuje s nástroji</label>
            <p class="drobne">Agent si v jednom dotazu sám dohledá podklady, ověří předpisy a místo, spočítá výměry a teprve pak píše. Dotaz trvá déle (desítky sekund až minuty) a stojí víc tokenů.</p>
            <div class="nz-volby" ${n.zapnuto ? '' : 'hidden'}>
              <label>Zdroje informací<select name="nz_podklady"><option value="hledat" ${n.podklady !== 'vlozit' ? 'selected' : ''}>Archiv – agent v nich hledá (doporučeno, bez limitu velikosti)</option><option value="vlozit" ${n.podklady === 'vlozit' ? 'selected' : ''}>Vložit celé do každého dotazu</option></select></label>
              <label class="zatrz"><input type="checkbox" name="nz_legislativa" ${n.legislativa !== false ? 'checked' : ''}> Předpisy z e-Sbírky (aktuální znění)</label>
              <label class="zatrz"><input type="checkbox" name="nz_registry" ${n.registry !== false ? 'checked' : ''}> ARES a RÚIAN / katastr</label>
              <label class="zatrz"><input type="checkbox" name="nz_hlidac" ${n.hlidac !== false ? 'checked' : ''}> Hlídač státu – srovnatelné zakázky a smlouvy <small>(secret HLIDAC_TOKEN)</small></label>
              <label class="zatrz"><input type="checkbox" name="nz_web" ${n.web !== false ? 'checked' : ''}> Hledání a čtení webu</label>
              <label class="zatrz"><input type="checkbox" name="nz_vypocty" ${n.vypocty !== false ? 'checked' : ''}> Výpočty (Python) – výměry, součty</label>
              <label>Jen tyto weby <small>(nepovinné, oddělte čárkou)</small><input name="nz_domeny" placeholder="csnonline.cz, pjpk.rsd.cz" value="${esc((n.domeny || []).join(', '))}"></label>
              <label>Nejvýš kol práce <small>(jedno kolo ≈ několik nástrojů)</small><input type="number" name="nz_kroku" min="2" max="12" value="${n.kroku || 6}"></label>
            </div>
          </section>
          <section class="panel">
            <h2>Dostupnost</h2>
            <label class="zatrz"><input type="radio" name="viditelnost" value="spravce" ${a.viditelnost !== 'vsichni' ? 'checked' : ''}> Jen správce</label>
            <label class="zatrz"><input type="radio" name="viditelnost" value="vsichni" ${a.viditelnost === 'vsichni' ? 'checked' : ''}> Všichni přihlášení (i účty s kredity)</label>
            <label class="zatrz prepinac-radek"><input type="checkbox" name="aktivni" ${a.aktivni ? 'checked' : ''}> Agent je zapnutý</label>
          </section>
          <section class="panel souhrn" id="souhrn"></section>
          <section class="panel nahled-agent" id="nahledAgent"></section>
        </aside>
      </form>`;
    const f = $('#editor');
    const prectiFormular = () => {
      const fd = new FormData(f);
      Object.assign(upravuji, {
        nazev: fd.get('nazev').trim(), ikona: fd.get('ikona').trim(), popis: fd.get('popis').trim(), barva: fd.get('barva') || upravuji.barva,
        pokyny: fd.get('pokyny'), navrhy: fd.get('navrhy').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 6),
        zdroje: fd.getAll('zdroje'), vzory: fd.getAll('vzory'), dokumenty: !!fd.get('dokumenty'),
        model: fd.get('model'), web: fd.get('web'), kredity: Math.max(1, Math.min(20, +fd.get('kredity') || 1)),
        viditelnost: fd.get('viditelnost'), aktivni: !!fd.get('aktivni'),
        nastroje: { zapnuto: !!fd.get('nz_zapnuto'), podklady: fd.get('nz_podklady') || 'hledat', legislativa: !!fd.get('nz_legislativa'), registry: !!fd.get('nz_registry'),
          hlidac: !!fd.get('nz_hlidac'), web: !!fd.get('nz_web'), vypocty: !!fd.get('nz_vypocty'), domeny: String(fd.get('nz_domeny') || '').split(/[\s,]+/).filter(Boolean), kroku: +fd.get('nz_kroku') || 6 },
      });
      $('.nz-volby').hidden = !upravuji.nastroje.zapnuto;
    };
    const obnovBok = () => {
      prectiFormular();
      const archiv = a.nastroje?.zapnuto && a.nastroje.podklady !== 'vlozit';
      const vybrane = [...(archiv ? [] : a.zdroje), ...(a.dokumenty ? a.vzory : [])].map((id) => zdroje.find((z) => z.id === id)).filter(Boolean);
      const tok = vybrane.reduce((s, z) => s + tokeny(z), 0) + (a.pokyny.length / 3.2);
      const bajty = vybrane.reduce((s, z) => s + (z.druh === 'vzor' ? z.textu : z.typ === 'text' ? z.znaku : z.velikost * 1.37), 0);
      $('#souhrn').innerHTML = `<h2>Podklady v každém dotazu</h2><div class="velke-cislo">≈ ${tisice(tok)} <small>tokenů</small></div>${archiv ? `<p class="drobne">Zdroje (${a.zdroje.length}) jsou v archivu – do dotazu se načítají jen nalezené úseky.</p>` : ''}
        <p class="drobne">Opakované dotazy v jednom chatu jsou díky cachování podkladů výrazně levnější.${tok > 150000 ? ' <b class="varovani">Hodně podkladů – zvažte rozdělení na více agentů.</b>' : ''}${bajty > 22e6 ? ' <b class="varovani">Podklady přesahují limit jednoho dotazu, část se nepoužije.</b>' : ''}</p>`;
      $('#nahledAgent').innerHTML = `<h2>Jak ho uvidí uživatel</h2><div class="nahled-uvod">${agentZnak(a, 'velky')}<b>${esc(a.nazev || 'Nový agent')}</b><span>${esc(a.popis || 'Popis agenta')}</span><div class="navrhy">${(a.navrhy.length ? a.navrhy : ['Co umíš?']).slice(0, 3).map((t) => `<span class="navrh">${esc(t)}</span>`).join('')}</div></div>`;
    };
    obnovBok();
    f.addEventListener('input', obnovBok); f.addEventListener('change', obnovBok);
    f.addEventListener('submit', (e) => { e.preventDefault(); ulozAgenta(); });
    f.addEventListener('click', (e) => {
      const j = e.target.closest('[data-jdi]'); if (!j) return;
      prectiFormular(); if (!confirm('Odejít z editoru? Neuložené změny agenta se zahodí.')) return;
      upravuji = null; sekce = j.dataset.jdi; vykresli();
    });
    $('#btnZpet').onclick = () => { upravuji = null; vykresli(); };
    $('#btnUlozitAgenta').onclick = () => ulozAgenta();
    if ($('#btnSmazatAgenta')) $('#btnSmazatAgenta').onclick = async () => {
      if (!confirm(`Smazat agenta „${a.nazev}“? Zdroje a vzory zůstanou. Chaty, které ho používaly, už nepůjdou dál psát.`)) return;
      try { await api('/api/admin/agenti?id=' + encodeURIComponent(a.id), { metoda: 'DELETE' }); agenti = agenti.filter((x) => x.id !== a.id); upravuji = null; vykresliPocty(); vykresli(); toast('Agent smazán'); } catch (err) { toast(err.message); }
    };
    if ($('#btnDuplikovat')) $('#btnDuplikovat').onclick = () => { prectiFormular(); upravuji = { ...JSON.parse(JSON.stringify(a)), id: '', nazev: a.nazev + ' (kopie)', aktivni: false }; vykresli(); toast('Kopie – upravte a uložte'); };
    async function ulozAgenta() {
      prectiFormular();
      if (!a.nazev) { f.nazev.focus(); return toast('Vyplňte název agenta'); }
      const tl = $('#btnUlozitAgenta'); tl.disabled = true;
      try {
        const d = await api('/api/admin/agenti', { metoda: 'POST', telo: { agent: a } });
        const i = agenti.findIndex((x) => x.id === d.agent.id);
        if (i >= 0) agenti[i] = d.agent; else agenti.push(d.agent);
        upravuji = null; vykresliPocty(); vykresli(); toast('Agent uložen');
      } catch (err) { toast('Uložení selhalo: ' + err.message); tl.disabled = false; }
    }
  }

  // ───────── dialog ─────────
  function dialog(html, priOdeslani) {
    const c = $('#clonaDialog'), d = $('#dialog');
    d.innerHTML = html; c.classList.remove('skryt');
    const zavri = () => { c.classList.add('skryt'); d.innerHTML = ''; };
    d.querySelectorAll('[data-zavrit]').forEach((b) => { b.onclick = zavri; });
    const f = d.querySelector('form');
    if (f) f.onsubmit = async (e) => { e.preventDefault(); const tl = f.querySelector('[type=submit]'); if (tl) tl.disabled = true; try { if ((await priOdeslani(new FormData(f), f)) !== false) zavri(); } catch (err) { toast(err.message); } if (tl) tl.disabled = false; };
    setTimeout(() => d.querySelector('input, textarea')?.focus(), 30);
    return zavri;
  }
  $('#clonaDialog').addEventListener('mousedown', (e) => { if (e.target.id === 'clonaDialog') { $('#clonaDialog').classList.add('skryt'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#clonaDialog').classList.add('skryt'); });

  // ───────── ZDROJE ─────────
  function vykresliZdroje() {
    const el = $('#hlavni');
    const zd = zdroje.filter((z) => z.druh === 'zdroj');
    el.innerHTML = hlava('Zdroje informací', 'Podklady, ze kterých agenti čerpají. Jeden zdroj můžete použít u více agentů.',
      `<button class="tl" id="btnUrl">${IK.globe}<span>Webová stránka</span></button><button class="tl" id="btnText">${IK.text}<span>Vložit text</span></button><button class="tl hlavni-tl" id="btnNahrat">${IK.upload}<span>Nahrát soubory</span></button>`)
      + `<div class="dropzona" id="dropzona">${IK.upload}<span>Přetáhněte sem soubory – PDF, Word, Excel, text, CSV, obrázky (do 16 MB)</span></div>`
      + (zd.length ? `<div class="tabulka-obal"><table class="tabulka"><thead><tr><th>Název</th><th>Typ</th><th class="vpravo">Velikost</th><th class="vpravo">≈ Tokeny</th><th>Používá</th><th></th></tr></thead><tbody>${zd.map((z) => {
        const ag = pouzivaji(z.id);
        return `<tr data-id="${z.id}"><td><b>${esc(z.nazev)}</b>${z.popis ? `<small>${esc(z.popis)}</small>` : ''}${z.url ? `<small><a href="${esc(z.url)}" target="_blank" rel="noopener noreferrer">${esc(z.url)}</a></small>` : ''}</td>
          <td><span class="stitek">${TYPY[z.typ] || esc(z.typ)}${z.url ? ' · web' : ''}</span>${z.typ === 'pdf' && !z.textu ? ' <button class="odkaz" data-a="text-pdf" title="Vytáhne text z PDF, aby v něm agent mohl hledat">Připravit pro hledání</button>' : ''}</td><td class="vpravo">${velikost(z.velikost)}</td><td class="vpravo">${tisice(tokeny(z))}</td>
          <td>${ag.length ? ag.map((a) => `<span class="mini-agent">${agentZnak(a)}${esc(a.nazev)}</span>`).join('') : '<span class="drobne">—</span>'}</td>
          <td class="akce">${z.typ === 'text' ? `<button class="ikona mala" data-a="nahled" title="Zobrazit a upravit text">${IK.eye}</button>` : ''}<button class="ikona mala" data-a="upravit" title="Název a popis">${IK.edit}</button>${z.url ? `<button class="ikona mala" data-a="obnovit" title="Načíst stránku znovu">${IK.redo}</button>` : ''}<button class="ikona mala" data-a="smazat" title="Smazat">${IK.trash}</button></td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="drobne prazdne-txt">Zatím žádné zdroje.</p>')
      + `<p class="drobne pozn">Tip: do popisu zdroje napište, k čemu slouží („platný ceník 2026“, „interní postup revizí“) – agent tak pozná, kdy ho použít. Naskenované PDF bez textové vrstvy agent přečte, ale stojí víc tokenů.</p>`;
    $('#btnNahrat').onclick = () => $('#souborZdroj').click();
    $('#btnText').onclick = () => dialogText();
    $('#btnUrl').onclick = () => dialogUrl();
    pripravDropzonu($('#dropzona'), nahrajZdroje);
    el.onclick = async (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const z = zdroje.find((x) => x.id === b.closest('[data-id]')?.dataset.id); if (!z) return;
      if (b.dataset.a === 'upravit') return dialogPopis(z);
      if (b.dataset.a === 'nahled') return dialogText(z);
      if (b.dataset.a === 'smazat') return smazatZdroj(z);
      if (b.dataset.a === 'text-pdf') {
        b.disabled = true; toast('Čtu text z PDF…');
        try {
          const d = await api('/api/admin/zdroje/obsah?id=' + encodeURIComponent(z.id));
          const text = await pdfText(D.b64NaBuf(d.obsah));
          if (!text.replace(/\[strana \d+\]/g, '').trim()) { toast('PDF nemá textovou vrstvu (sken) – uložte ho jako PDF s OCR a nahrajte znovu'); b.disabled = false; return; }
          const r = await api('/api/admin/zdroje', { metoda: 'POST', telo: { id: z.id, text } }); nahradZdroj(r.zdroj); vykresli(); toast('Hotovo – agent v PDF najde text');
        } catch (err) { toast(err.message); b.disabled = false; }
        return;
      }
      if (b.dataset.a === 'obnovit') {
        b.disabled = true;
        try { const d = await api('/api/admin/zdroje', { metoda: 'POST', telo: { id: z.id, nacistZnovu: true } }); nahradZdroj(d.zdroj); vykresli(); toast('Stránka načtena znovu'); } catch (err) { toast(err.message); b.disabled = false; }
      }
    };
  }
  function nahradZdroj(z) { const i = zdroje.findIndex((x) => x.id === z.id); if (i >= 0) zdroje[i] = z; else zdroje.push(z); vykresliPocty(); }
  async function smazatZdroj(z) {
    const ag = pouzivaji(z.id);
    if (!confirm(`Smazat „${z.nazev}“?${ag.length ? `\n\nPoužívá ${ag.length === 1 ? 'ho agent' : 'ho agenti'}: ${ag.map((a) => a.nazev).join(', ')} – odebere se z nich.` : ''}`)) return;
    try {
      await api('/api/admin/zdroje?id=' + encodeURIComponent(z.id), { metoda: 'DELETE' });
      zdroje = zdroje.filter((x) => x.id !== z.id);
      for (const a of agenti) { a.zdroje = a.zdroje.filter((x) => x !== z.id); a.vzory = a.vzory.filter((x) => x !== z.id); }
      vykresliPocty(); vykresli(); toast('Smazáno');
    } catch (err) { toast(err.message); }
  }
  function pripravDropzonu(el, fn) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('nad'); });
    el.addEventListener('dragleave', () => el.classList.remove('nad'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('nad'); if (e.dataTransfer?.files?.length) fn([...e.dataTransfer.files]); });
    el.addEventListener('click', () => (fn === nahrajZdroje ? $('#souborZdroj') : $('#souborVzor')).click());
  }
  $('#souborZdroj').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; nahrajZdroje(f); });

  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const bezPripony = (n) => n.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').trim();
  const bufNaB64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  async function obrazekB64(f, max = 1600) {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('obrázek nelze otevřít (HEIC uložte jako JPG)')); i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    } finally { URL.revokeObjectURL(url); }
  }
  // Textová vrstva PDF (pdf.js) – pro hledání v archivu agenta. Naskenované PDF bez textu vrátí jen značky stran.
  let pdfjs = null;
  async function pdfText(buf) {
    if (!pdfjs) {
      pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    }
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    const strany = [];
    for (let i = 1; i <= Math.min(doc.numPages, 400); i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      let t = ''; for (const it of c.items) t += (it.str || '') + (it.hasEOL ? '\n' : ' ');
      strany.push(`[strana ${i}]\n` + t.replace(/[ \t]+/g, ' ').trim());
    }
    return strany.join('\n\n');
  }
  async function pripravZdroj(f) {
    const p = pripona(f.name), typ = f.type || '';
    const zaklad = { druh: 'zdroj', nazev: bezPripony(f.name) };
    if (p === 'pdf' || typ === 'application/pdf') {
      if (f.size > 16 * 1048576) throw new Error('PDF je větší než 16 MB');
      const buf = await f.arrayBuffer();
      const latin = new TextDecoder('latin1').decode(buf);
      const stran = (latin.match(/\/Type\s*\/Page(?![s\w])/g) || []).length || undefined;
      const text = await pdfText(buf.slice(0)).catch(() => '');
      return { ...zaklad, typ: 'pdf', mime: 'application/pdf', obsah: bufNaB64(buf), velikost: f.size, meta: { soubor: f.name, stran }, ...(text.replace(/\[strana \d+\]/g, '').trim() ? { text } : {}) };
    }
    if (typ.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(p)) return { ...zaklad, typ: 'obrazek', mime: 'image/jpeg', obsah: await obrazekB64(f), meta: { soubor: f.name } };
    let text;
    if (p === 'docx') text = await D.docxText(await f.arrayBuffer());
    else if (p === 'xlsx') text = await D.xlsxText(await f.arrayBuffer());
    else if (['txt', 'csv', 'md', 'json', 'xml', 'html', 'htm', 'tsv', 'log'].includes(p) || typ.startsWith('text/')) text = await f.text();
    else if (p === 'doc' || p === 'xls') throw new Error(`starý formát .${p} – uložte ho jako .${p}x`);
    else throw new Error(`typ .${p || '?'} zatím neumím`);
    if (!text.trim()) throw new Error('soubor neobsahuje text');
    return { ...zaklad, typ: 'text', mime: 'text/plain', obsah: text, meta: { soubor: f.name } };
  }
  async function nahrajZdroje(soubory) {
    let ok = 0;
    for (const f of soubory) {
      toast(`Nahrávám ${f.name}…`);
      try { const telo = await pripravZdroj(f); const d = await api('/api/admin/zdroje', { metoda: 'POST', telo }); nahradZdroj(d.zdroj); ok++; }
      catch (err) { toast(`${f.name}: ${err.message}`); await new Promise((r) => setTimeout(r, 1500)); }
    }
    if (ok) { vykresli(); toast(`Nahráno ${ok} ${tvar(ok, 'zdroj', 'zdroje', 'zdrojů')}`); }
  }
  function dialogPopis(z) {
    dialog(`<div class="okno-hlava"><h2>${z.druh === 'vzor' ? 'Vzor' : 'Zdroj'}</h2><button class="ikona" data-zavrit>${IK.x}</button></div>
      <form class="formular"><label>Název<input name="nazev" maxlength="120" required value="${esc(z.nazev)}"></label>
      <label>Popis <small>${z.druh === 'vzor' ? '(kdy tento vzor použít – např. „technická zpráva po servisu“)' : '(k čemu zdroj slouží – agent podle toho pozná, kdy ho použít)'}</small><textarea name="popis" rows="3" maxlength="500">${esc(z.popis || '')}</textarea></label>
      ${z.url ? `<label>Adresa stránky<input name="url" type="url" value="${esc(z.url)}"></label>` : ''}
      <div class="okno-pata"><button type="button" class="tl" data-zavrit>Zrušit</button><button class="tl hlavni-tl" type="submit">Uložit</button></div></form>`,
    async (fd) => {
      const telo = { id: z.id, nazev: fd.get('nazev'), popis: fd.get('popis') };
      if (z.url) { telo.url = fd.get('url'); if (telo.url !== z.url) telo.nacistZnovu = true; }
      const d = await api('/api/admin/zdroje', { metoda: 'POST', telo }); nahradZdroj(d.zdroj); vykresli(); toast('Uloženo');
    });
  }
  async function dialogText(z) {
    let obsah = '';
    if (z) { try { obsah = (await api('/api/admin/zdroje/obsah?id=' + encodeURIComponent(z.id))).obsah; } catch (err) { return toast(err.message); } }
    dialog(`<div class="okno-hlava"><h2>${z ? 'Text zdroje' : 'Vložit text'}</h2><button class="ikona" data-zavrit>${IK.x}</button></div>
      <form class="formular"><label>Název<input name="nazev" maxlength="120" required value="${esc(z?.nazev || '')}" placeholder="Např. Ceník služeb 2026"></label>
      <label>Popis <small>(nepovinné)</small><input name="popis" maxlength="500" value="${esc(z?.popis || '')}"></label>
      <label>Text <small id="pocetZnaku"></small><textarea name="obsah" rows="16" required placeholder="Vložte text, tabulku (třeba zkopírovanou z Excelu) nebo Markdown…">${esc(obsah)}</textarea></label>
      ${z?.url ? '<p class="drobne">Text pochází z webové stránky – při „Načíst znovu“ se přepíše.</p>' : ''}
      <div class="okno-pata"><button type="button" class="tl" data-zavrit>Zrušit</button><button class="tl hlavni-tl" type="submit">Uložit</button></div></form>`,
    async (fd) => {
      const d = await api('/api/admin/zdroje', { metoda: 'POST', telo: { id: z?.id, druh: 'zdroj', typ: 'text', mime: 'text/plain', nazev: fd.get('nazev'), popis: fd.get('popis'), obsah: fd.get('obsah') } });
      nahradZdroj(d.zdroj); vykresli(); toast('Uloženo');
    });
    const ta = $('#dialog textarea[name=obsah]'), pz = $('#pocetZnaku');
    const pocitej = () => { pz.textContent = `(${tisice(ta.value.length)} znaků ≈ ${tisice(ta.value.length / 3.2)} tokenů)`; };
    ta.addEventListener('input', pocitej); pocitej();
  }
  function dialogUrl() {
    dialog(`<div class="okno-hlava"><h2>Webová stránka</h2><button class="ikona" data-zavrit>${IK.x}</button></div>
      <form class="formular"><label>Adresa<input name="url" type="url" required placeholder="https://…"></label>
      <label>Název <small>(nepovinné – jinak podle titulku stránky)</small><input name="nazev" maxlength="120"></label>
      <label>Popis <small>(nepovinné)</small><input name="popis" maxlength="500"></label>
      <p class="drobne">Server stránku načte jednou a uloží její text (nebo PDF). Aktualizovat ji můžete tlačítkem „Načíst znovu“. Stránky za přihlášením nebo vykreslované až JavaScriptem načíst nejde – text pak vložte ručně.</p>
      <div class="okno-pata"><button type="button" class="tl" data-zavrit>Zrušit</button><button class="tl hlavni-tl" type="submit">Načíst a uložit</button></div></form>`,
    async (fd) => {
      const d = await api('/api/admin/zdroje', { metoda: 'POST', telo: { druh: 'zdroj', url: fd.get('url'), nazev: fd.get('nazev'), popis: fd.get('popis') } });
      nahradZdroj(d.zdroj); vykresli(); toast('Stránka uložena');
    });
  }

  // ───────── VZORY ─────────
  const ZKUSEBNI = `# Zkušební dokument

## 1. Úvod
Tento text vygenerovala administrace PushButtON, aby bylo vidět, jak vzor vypadá s obsahem. **Tučné**, *kurzíva* a běžný odstavec.

## 2. Zjištěný stav
- první bod výčtu
- druhý bod výčtu
  - vnořený bod

### 2.1 Přehled
| Položka | Množství | Cena bez DPH |
|---|---:|---:|
| Kontrola zařízení | 1 ks | 2 400 Kč |
| Výměna dílu | 2 ks | 1 150 Kč |

## 3. Závěr
1. První doporučení
2. Druhé doporučení`;
  function vykresliVzory() {
    const el = $('#hlavni');
    const vz = zdroje.filter((z) => z.druh === 'vzor');
    el.innerHTML = hlava('Vzory dokumentů', 'Wordové dokumenty, podle kterých agenti tvoří výstupy. Vzor určuje strukturu textu i vzhled staženého souboru.', `<button class="tl hlavni-tl" id="btnNahratVzor">${IK.upload}<span>Nahrát vzor (.docx)</span></button>`)
      + `<div class="dropzona" id="dropzonaVzor">${IK.doc}<span>Přetáhněte sem vzorový dokument Word (.docx nebo .dotx)</span></div>`
      + (vz.length ? `<div class="vzory-mrizka">${vz.map((z) => {
        const m = z.meta || {}, ag = pouzivaji(z.id);
        const vlastnosti = [m.zahlavi ? 'záhlaví' : '', m.zapati ? 'zápatí' : '', m.nadpisy ? `${m.nadpisy} ${tvar(m.nadpisy, 'styl nadpisu', 'styly nadpisů', 'stylů nadpisů')}` : 'bez stylů nadpisů', m.tabulka ? 'styl tabulky' : ''].filter(Boolean);
        return `<article class="vzor-karta" data-id="${z.id}">
          <div class="vk-hlava">${IK.doc}<div><h3>${esc(z.nazev)}</h3><small>${esc(m.soubor || '')} · ${velikost(z.velikost)}</small></div></div>
          <p>${esc(z.popis || 'Bez popisu – doplňte, kdy se má vzor použít.')}</p>
          <div class="stitky">${(m.znacky || []).map((k) => `<span class="stitek zeleny">{{${k}}}</span>`).join('')}${vlastnosti.map((v) => `<span class="stitek">${esc(v)}</span>`).join('')}</div>
          <div class="drobne vk-agenti">${ag.length ? 'Používá: ' + ag.map((a) => esc(a.nazev)).join(', ') : 'Zatím ho nepoužívá žádný agent.'}</div>
          <div class="ak-akce"><button class="tl" data-a="zkusebni">${IK.down}<span>Zkušební export</span></button><button class="tl" data-a="text">${IK.eye}<span>Text</span></button>
            <span class="mezera"></span><button class="ikona mala" data-a="upravit" title="Název a popis">${IK.edit}</button><button class="ikona mala" data-a="nahradit" title="Nahrát novou verzi souboru">${IK.upload}</button><button class="ikona mala" data-a="smazat" title="Smazat">${IK.trash}</button></div>
        </article>`;
      }).join('')}</div>` : '<p class="drobne prazdne-txt">Zatím žádné vzory.</p>')
      + `<div class="napoveda"><h3>Jak připravit vzor</h3>
        <p>Stačí běžný hotový dokument (např. starší technická zpráva). Při stažení se zachová <b>záhlaví, zápatí, okraje, písma a styly nadpisů</b>; text agenta nahradí obsah těla dokumentu. Text vzoru dostane agent jako ukázku struktury a stylu.</p>
        <p>Pro větší kontrolu můžete do vzoru vložit značky (stačí je napsat do textu):</p>
        <ul><li><code>{{OBSAH}}</code> – sem se vloží text agenta; vše před a za značkou (titulní blok, podpisy) zůstane beze změny.</li>
        <li><code>{{NAZEV}}</code> – název dokumentu (první nadpis z textu agenta), <code>{{DATUM}}</code> – dnešní datum.</li>
        <li><code>{{AUTOR}}</code>, <code>{{FUNKCE}}</code>, <code>{{FIRMA}}</code> – podle Nastavení uživatele v chatu.</li></ul>
        <p class="drobne">Značky fungují i v záhlaví a zápatí. Nadpisy se mapují na styly „Nadpis 1–3“ ze vzoru, tabulky převezmou vzhled první tabulky ve vzoru.</p></div>`;
    $('#btnNahratVzor').onclick = () => { nahraditVzor = null; $('#souborVzor').click(); };
    pripravDropzonu($('#dropzonaVzor'), (f) => { nahraditVzor = null; nahrajVzor(f[0]); });
    el.onclick = async (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const z = zdroje.find((x) => x.id === b.closest('[data-id]')?.dataset.id); if (!z) return;
      if (b.dataset.a === 'upravit') return dialogPopis(z);
      if (b.dataset.a === 'smazat') return smazatZdroj(z);
      if (b.dataset.a === 'nahradit') { nahraditVzor = z; return $('#souborVzor').click(); }
      if (b.dataset.a === 'text') {
        try {
          const d = await api('/api/admin/zdroje/obsah?id=' + encodeURIComponent(z.id));
          dialog(`<div class="okno-hlava"><h2>Text vzoru „${esc(z.nazev)}“</h2><button class="ikona" data-zavrit>${IK.x}</button></div><p class="drobne">Takto vzor vidí agent (nadpisy jsou označené #, tabulky |).</p><pre class="nahled-text">${esc(d.obsah)}</pre><div class="okno-pata"><button class="tl" data-zavrit>Zavřít</button></div>`);
        } catch (err) { toast(err.message); }
      }
      if (b.dataset.a === 'zkusebni') {
        b.disabled = true;
        try {
          const d = await api('/api/admin/zdroje/obsah?soubor=1&id=' + encodeURIComponent(z.id));
          const blob = await D.docxZeVzoru(ZKUSEBNI, D.b64NaBuf(d.data), { autor: 'Jméno Příjmení', funkce: 'Funkce', firma: 'Firma' });
          stahni(blob, D.nazevSouboru('Zkouska ' + z.nazev));
        } catch (err) { toast('Export selhal: ' + err.message); }
        b.disabled = false;
      }
    };
  }
  let nahraditVzor = null;
  $('#souborVzor').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) nahrajVzor(f); });
  async function nahrajVzor(f) {
    if (!f) return;
    if (!/\.(docx|dotx)$/i.test(f.name)) return toast('Vzor musí být dokument Word .docx (starší .doc uložte jako .docx)');
    if (f.size > 12 * 1048576) return toast('Vzor je větší než 12 MB – zmenšete obrázky v dokumentu');
    toast(`Nahrávám ${f.name}…`);
    try {
      const buf = await f.arrayBuffer();
      const r = await D.rozborVzoru(buf);
      const { text, ...meta } = r;
      const telo = { druh: 'vzor', typ: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', obsah: bufNaB64(buf), velikost: f.size, text: text || '(vzor je prázdný)', meta: { ...meta, soubor: f.name } };
      if (nahraditVzor) telo.id = nahraditVzor.id; else telo.nazev = bezPripony(f.name);
      const d = await api('/api/admin/zdroje', { metoda: 'POST', telo });
      nahradZdroj(d.zdroj); vykresli();
      toast(nahraditVzor ? 'Vzor aktualizován' : 'Vzor nahrán – doplňte popis a přiřaďte ho agentovi');
      if (!nahraditVzor) dialogPopis(d.zdroj);
    } catch (err) { toast(`${f.name}: ${err.message}`); }
    nahraditVzor = null;
  }

  // ───────── ÚČTY ─────────
  const STAV_UCTU = { ceka: 'čeká na schválení', aktivni: 'aktivní', zamitnuto: 'zamítnutý', blokovano: 'zablokovaný' };
  async function vykresliUcty() {
    const el = $('#hlavni');
    el.innerHTML = hlava('Účty', 'Uživatelé s kredity. 1 kredit = 1 dotaz (u agentů podle jejich ceny).') + '<div id="seznamUcty"><p class="drobne">Načítám…</p></div>';
    try {
      const d = await api('/api/admin/ucty');
      const ceka = d.ucty.filter((u) => u.stav === 'ceka').length;
      $('#pocetUcty').textContent = ceka ? ceka : '';
      $('#seznamUcty').innerHTML = `<p class="drobne">${d.posta ? 'O nových účtech vám chodí e-mail.' : 'E-mailová upozornění nejsou zapnutá (Cloudflare Email Routing).'}</p>` + (d.ucty.length ? `<div class="tabulka-obal"><table class="tabulka"><thead><tr><th>Uživatel</th><th>Stav</th><th class="vpravo">Kredity</th><th class="vpravo">Dotazů</th><th>Naposledy</th><th></th></tr></thead><tbody>${d.ucty.map((u) => `<tr data-id="${u.id}" class="${u.stav}">
        <td><b>${esc(u.jmeno)}</b><small>${esc(u.email)}${u.poznamka ? ' · ' + esc(u.poznamka) : ''}</small></td><td><span class="stitek ${u.stav === 'aktivni' ? 'zeleny' : u.stav === 'ceka' ? 'zluty' : ''}">${STAV_UCTU[u.stav] || esc(u.stav)}</span></td>
        <td class="vpravo">${u.kredity}</td><td class="vpravo">${u.pouzito}</td><td>${u.posledni ? new Date(u.posledni).toLocaleDateString('cs-CZ') : '—'}</td>
        <td class="akce">${u.stav === 'ceka' ? '<button class="tl hlavni-tl" data-ua="schvalit">Schválit</button><button class="tl" data-ua="zamitnout">Zamítnout</button>'
          : u.stav === 'aktivni' ? '<button class="tl" data-ua="kredity" data-pocet="5">+5</button><button class="tl" data-ua="kredity" data-pocet="20">+20</button><button class="tl" data-ua="kredity" data-pocet="?">Jiný</button><button class="tl" data-ua="blokovat">Blokovat</button>'
          : '<button class="tl" data-ua="schvalit">Povolit</button><button class="tl" data-ua="smazat">Smazat</button>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="drobne prazdne-txt">Zatím nikdo nemá účet.</p>');
    } catch (err) { $('#seznamUcty').innerHTML = `<p class="drobne">Účty se nepodařilo načíst: ${esc(err.message)}</p>`; }
    el.onclick = async (e) => {
      const b = e.target.closest('[data-ua]'); if (!b) return;
      let pocet = b.dataset.pocet;
      if (pocet === '?') { const x = prompt('Kolik kreditů přidat? (záporné číslo ubere)', '10'); if (x == null) return; pocet = parseInt(x, 10); if (!pocet) return; }
      if (b.dataset.ua === 'smazat' && !confirm('Smazat účet natrvalo?')) return;
      b.disabled = true;
      try { await api('/api/admin/ucty', { metoda: 'POST', telo: { id: b.closest('[data-id]').dataset.id, akce: b.dataset.ua, pocet: +pocet || 0 } }); toast('Hotovo'); } catch (err) { toast(err.message); }
      vykresliUcty();
    };
  }

  // ───────── start ─────────
  async function start() {
    try { await nacti(); vykresli(); api('/api/admin/ucty').then((d) => { const n = d.ucty.filter((u) => u.stav === 'ceka').length; $('#pocetUcty').textContent = n || ''; }).catch(() => {}); }
    catch (err) { if (heslo) toast(err.message); }
  }
  window.addEventListener('beforeunload', (e) => { if (upravuji) { e.preventDefault(); e.returnValue = ''; } });
  if (heslo) start(); else prihlaseni();
})();
