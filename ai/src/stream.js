// PushButtON – souvislý stream agenta přes více požadavků na Claude API
//
// Server tools a MCP connector běží v agentní smyčce na straně API. U dlouhé práce API smyčku přeruší
// se stop_reason „pause_turn“; pokračuje se tak, že se dosavadní obsah odpovědi pošle zpět jako zpráva asistenta.
// Tady se události streamu přeposílají do prohlížeče beze změny a zároveň se z nich skládá obsah odpovědi,
// aby šlo po přerušení navázat dalším požadavkem do téhož streamu.

// Složí bloky obsahu odpovědi z událostí SSE (stejně jako SDK „accumulate“)
export function novySkladac() {
  const bloky = [], json = {};
  let stop = null, kontejner = null;
  return {
    udalost(d) {
      switch (d.type) {
        case 'message_start': if (d.message?.container?.id) kontejner = d.message.container.id; break;
        case 'content_block_start': {
          const b = JSON.parse(JSON.stringify(d.content_block));
          if (['tool_use', 'server_tool_use', 'mcp_tool_use'].includes(b.type)) json[d.index] = '';
          bloky[d.index] = b; break;
        }
        case 'content_block_delta': {
          const b = bloky[d.index], x = d.delta || {}; if (!b) break;
          if (x.type === 'text_delta') b.text = (b.text || '') + x.text;
          else if (x.type === 'thinking_delta') b.thinking = (b.thinking || '') + x.thinking;
          else if (x.type === 'signature_delta') b.signature = x.signature;
          else if (x.type === 'input_json_delta') json[d.index] = (json[d.index] || '') + (x.partial_json || '');
          else if (x.type === 'citations_delta') (b.citations ||= []).push(x.citation);
          break;
        }
        case 'content_block_stop':
          if (json[d.index] != null && bloky[d.index]) { try { bloky[d.index].input = JSON.parse(json[d.index] || '{}'); } catch { bloky[d.index].input = {}; } delete json[d.index]; }
          break;
        case 'message_delta':
          if (d.delta?.stop_reason) stop = d.delta.stop_reason;
          if (d.delta?.container?.id) kontejner = d.delta.container.id;
          break;
      }
    },
    get vysledek() {
      // prázdné textové bloky API zpět nepřijme
      const obsah = bloky.filter(Boolean).filter((b) => !(b.type === 'text' && !b.text && !b.citations?.length));
      for (const b of obsah) if (b.type === 'text' && b.citations === null) delete b.citations;
      return { obsah, stop, kontejner };
    },
  };
}

// Přepošle tělo odpovědi do writeru a vrátí složený obsah
async function preposli(telo, w) {
  const s = novySkladac(), dec = new TextDecoder(), ctec = telo.getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await ctec.read();
    if (done) break;
    await w.write(value);
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const ud = buf.slice(0, k); buf = buf.slice(k + 2);
      for (const l of ud.split('\n')) if (l.startsWith('data:')) { try { s.udalost(JSON.parse(l.slice(5))); } catch {} }
    }
  }
  return s.vysledek;
}

export function agentniStream(prvni, telo, hlavicky, env, ctx, maxKol = 6) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), enc = new TextEncoder();
  const chyba = (m) => w.write(enc.encode(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: m } })}\n\n`));
  const prace = (async () => {
    let odp = prvni, zpravy = telo.messages, kolo = 0, kontejner = null;
    try {
      for (;;) {
        const v = await preposli(odp.body, w);
        if (v.kontejner) kontejner = v.kontejner;
        if (v.stop !== 'pause_turn') break;
        if (++kolo > maxKol) { await chyba('Agent pracoval příliš dlouho a byl zastaven. Napište „pokračuj“.'); break; }
        // navázání: dosavadní obsah jako (jediná) zpráva asistenta na konci konverzace
        const posl = zpravy[zpravy.length - 1];
        zpravy = posl?.role === 'assistant' && Array.isArray(posl.content)
          ? [...zpravy.slice(0, -1), { role: 'assistant', content: [...posl.content, ...v.obsah] }]
          : [...zpravy, { role: 'assistant', content: v.obsah }];
        const dalsi = { ...telo, messages: zpravy };
        if (kontejner) dalsi.container = kontejner;
        odp = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST', headers: hlavicky, body: JSON.stringify(dalsi) });
        if (!odp.ok) {
          let m = `Claude API vrátilo chybu ${odp.status} při pokračování práce agenta.`;
          try { const e = await odp.json(); if (e?.error?.message) m += ' ' + e.error.message; } catch {}
          await chyba(m); break;
        }
      }
    } catch (e) {
      try { await chyba('Spojení s Claude API se přerušilo: ' + (e.message || e)); } catch {}
    } finally {
      try { await w.close(); } catch {}
    }
  })();
  if (ctx?.waitUntil) ctx.waitUntil(prace);
  return readable;
}
