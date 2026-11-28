// Vyhledávací stránka pushbutton.cz — statická stránka + předávání /api/* do workeru AI pracoviště
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/')) {
      if (!env.AI) return new Response(JSON.stringify({ chyba: 'Chybí propojení s workerem ai-pushbutton-cz.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
      return env.AI.fetch(new Request('https://ai.pushbutton.cz' + url.pathname + url.search, req));
    }
    return env.ASSETS.fetch(req);
  },
};
