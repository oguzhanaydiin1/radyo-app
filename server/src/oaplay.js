/*
 * OAPlay (oyun indirimleri) uçları.
 *
 *   GET /v1/oaplay/steam/owned?id=<steamid64 | profil adı>
 *       Steam hesabındaki oyunlar: { ok, steamid, games: [{ id, name }] }.
 *       Steam Web API anahtarı gerekir (Cloudflare secret: STEAM_API_KEY, https://steamcommunity.com/dev/apikey).
 *       Anahtar yoksa { ok:false, error:"key" }; profil gizliyse "private"; bulunamazsa "notfound".
 *       Liste 1 saat önbellekte tutulur.
 */

const ID_RE = /^[A-Za-z0-9_-]{2,64}$/;

function out(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

async function steamJson(path, env) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`https://api.steampowered.com/${path}${sep}key=${encodeURIComponent(env.STEAM_API_KEY)}`, {
    headers: { 'User-Agent': 'oalabs-api' },
  });
  if (!r.ok) throw new Error('steam ' + r.status);
  return r.json();
}

export async function steamOwned(url, env, ctx) {
  const id = (url.searchParams.get('id') || '').trim();
  if (!ID_RE.test(id)) return out({ ok: false, error: 'notfound' }, 400);
  if (!env.STEAM_API_KEY) return out({ ok: false, error: 'key' }, 503);

  let steamid = /^\d{17}$/.test(id) ? id : null;
  try {
    if (!steamid) {
      const v = await steamJson(`ISteamUser/ResolveVanityURL/v1/?vanityurl=${encodeURIComponent(id)}`, env);
      if (v && v.response && v.response.success === 1) steamid = v.response.steamid;
    }
    if (!steamid) return out({ ok: false, error: 'notfound' }, 404);

    const cache = caches.default;
    const key = new Request(`https://api.oalabs.dev/_cache/oaplay/steam-owned/${steamid}`);
    const hit = await cache.match(key);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

    const g = await steamJson(`IPlayerService/GetOwnedGames/v1/?steamid=${steamid}&include_appinfo=1&include_played_free_games=1`, env);
    const list = g && g.response && Array.isArray(g.response.games) ? g.response.games : null;
    if (!list) return out({ ok: false, error: 'private' }, 403);
    const body = JSON.stringify({
      ok: true,
      steamid,
      games: list.map((x) => ({ id: String(x.appid), name: String(x.name || '') })).filter((x) => x.name),
    });
    ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'Cache-Control': 'max-age=3600' } })).catch(() => {}));
    return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch {
    return out({ ok: false, error: 'network' }, 502);
  }
}
