// Promo stránka PushButton (pushbutton.cz) — statická stránka s odkazy na aplikace.
// Aplikace samotné běží na vlastních subdoménách (PushButtON na ai.pushbutton.cz).
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    // staré adresy API a aplikace přesměrovat na ai.pushbutton.cz
    if (url.pathname.startsWith('/api/') || /^\/(app\.js|app\.css|sablona\.js|dokumenty\.js)$/.test(url.pathname)) {
      return Response.redirect('https://ai.pushbutton.cz' + url.pathname + url.search, 308);
    }
    return env.ASSETS.fetch(req);
  },
};
