// Offline support for the trip. Installing saves the whole app (every day, map and
// photo) so tabs that were never opened also work in the subway.
// - hashed build files, images and maps: cache first (a changed one gets a new address)
// - the photos of the maps that look real (real/) and what reads them: only those that were looked at, cache first
// - pages and itinerary JSON: network first; the saved copy if the network fails or
//   takes longer than NET_WAIT (weak underground signal)
// The build (vite.config.js) fills in both constants below.
const CACHE = 'tbp-32d9d0a5fb';
const PRECACHE = ["assets/index-B2-6PbUc.css","assets/index-CSvF2E5r.js","assets/look-DNYgn5J8.js","assets/trees-CMpI72Y1.webp","data/maps/ginza.json?v=fa3ff2d7","data/maps/koenji.json?v=a014d911","data/maps/shiba.json?v=57e50d08","data/maps/shibuya.json?v=c0f16373","data/maps/shimokitazawa.json?v=d3f332a4","data/maps/shinjuku.json?v=82dc333b","data/places.json","data/trip.json","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","./","manifest.webmanifest","media/opening/tokyo-tower-cutout.webp","media/opening/tokyo-tower-skyline.webp","media/places/arabica-azabudai-sm.webp?v=ec6f553b","media/places/arabica-azabudai.webp?v=7d3b647f","media/places/atago-shrine-sm.webp?v=3d8313ba","media/places/atago-shrine.webp?v=46ec4df1","media/places/azabudai-sky-room-sm.webp?v=f308d5d3","media/places/azabudai-sky-room.webp?v=239d0169","media/places/big-time-shimokitazawa.webp?v=34471d26","media/places/blue-bottle-shibuya.webp?v=564fda1a","media/places/ginza-six.webp?v=ab601d45","media/places/ginza-sony-park.webp?v=1ab89fce","media/places/hankyu-mens-tokyo.webp?v=e986d28d","media/places/itoya-ginza.webp?v=ac0d988c","media/places/kabukiza.webp?v=aa75a6cc","media/places/miyashita-park.webp?v=b4280d6a","media/places/naniwaya-sm.webp?v=84859647","media/places/naniwaya.webp?v=78298f53","media/places/omotesando-hills.webp?v=b4ef91a0","media/places/ralph-lauren-omotesando.webp?v=0e1c7087","media/places/rrl-omotesando.webp?v=1cfd39a2","media/places/sarashina-horii-sm.webp?v=f4b64340","media/places/sarashina-horii.webp?v=64b79284","media/places/shiba-park-sm.webp?v=d6b595e1","media/places/shiba-park.webp?v=32cdd427","media/places/shibuya-scramble-square.webp?v=6f80b1b4","media/places/teamlab-borderless-sm.webp?v=f87e18f0","media/places/teamlab-borderless.webp?v=18daae70","media/places/tokyo-tower-sm.webp?v=a9c3b091","media/places/tokyo-tower.webp?v=810ee54a","media/places/uniqlo-ginza.webp?v=092029b7","media/places/wako-ginza.webp?v=fa5dae14","media/places/zojoji-sm.webp?v=6ee3bdf9","media/places/zojoji.webp?v=f86d63a2"];
// These are many and large, so they outlive a new version of the app. The files of a folder in real/ never change;
// with a new folder this gets a new number, and the old ones go.
const PHOTOS = 'tbp-photos-1';
const NET_WAIT = 4000;
// after one timeout, stop waiting that long for every following request
const WEAK_WAIT = 400;
const WEAK_FOR = 30000;
let weakUntil = 0;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const save = async (url) => {
        if (await cache.match(url)) return; // kept from an install that was cut off
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        await cache.put(url, res);
      };
      const results = await Promise.allSettled(PRECACHE.map(save));
      // an incomplete install is dropped; the browser retries on the next visit
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // other apps on the same github.io address share this list, so only touch our own
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tbp-') && k !== CACHE && k !== PHOTOS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// the page asks whether everything is saved
self.addEventListener('message', (event) => {
  if (event.data !== 'offline-status') return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const hits = await Promise.all(PRECACHE.map((url) => cache.match(url)));
      event.ports[0]?.postMessage({ ready: hits.length > 0 && hits.every(Boolean) });
    })(),
  );
});

async function fromNetwork(event, name = CACHE) {
  const res = await fetch(event.request);
  if (res.ok) {
    const copy = res.clone(); // before the page starts reading the body
    event.waitUntil(caches.open(name).then((c) => c.put(event.request, copy)).catch(() => {}));
  }
  return res;
}

async function cacheFirst(event, name = CACHE) {
  const cache = await caches.open(name);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  try {
    return await fromNetwork(event, name);
  } catch (err) {
    const older = await cache.match(event.request, { ignoreSearch: true });
    if (older) return older;
    throw err;
  }
}

async function networkFirst(event) {
  const cache = await caches.open(CACHE);
  const network = fromNetwork(event);
  event.waitUntil(network.catch(() => {}));
  const saved = async () =>
    (await cache.match(event.request, { ignoreSearch: true })) ??
    // the app page may only stand in for a page, never for JSON
    (event.request.mode === 'navigate' ? await cache.match('./') : undefined);
  const late = new Promise((resolve) => setTimeout(resolve, Date.now() < weakUntil ? WEAK_WAIT : NET_WAIT, 'late'));
  try {
    const first = await Promise.race([network, late]);
    if (first !== 'late') return first;
    weakUntil = Date.now() + WEAK_FOR;
    return (await saved()) ?? (await network);
  } catch (err) {
    const hit = await saved();
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/real\/|\/assets\/basis_transcoder/.test(url.pathname)) return event.respondWith(cacheFirst(event, PHOTOS));
  event.respondWith(/\/assets\/|\/media\/|\/icons\/|\/data\/maps\//.test(url.pathname) ? cacheFirst(event) : networkFirst(event));
});
