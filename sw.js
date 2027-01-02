/* Gestor do Professor — Service Worker beta 0.3 (index.html) */
"use strict";

const CACHE_PREFIX = "gestor-prof-";
const CACHE_NAME = "gestor-prof-beta-0.3";
const APP_PAGE = "./index.html";

const APP_SHELL = [
  APP_PAGE,
  "./ajuda.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

const PREWARM_CDNS = [
  "https://cdn.tailwindcss.com",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
];

const BYPASS_HOSTS = new Set([
  "accounts.google.com",
  "oauth2.googleapis.com",
  "apis.google.com",
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebase.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "classroom.googleapis.com",
  "www.googleapis.com",
  "content-classroom.googleapis.com"
]);

function shouldBypass(url) {
  if (url.protocol !== "https:" && url.protocol !== "http:") return true;
  if (BYPASS_HOSTS.has(url.hostname)) return true;
  if (url.hostname.endsWith(".googleapis.com") || url.hostname.endsWith(".firebaseio.com")) return true;
  if (url.origin === self.location.origin && url.pathname.endsWith("/sw.js")) return true;
  return false;
}

function isAllowlistedCdn(url) {
  if (url.hostname === "cdn.tailwindcss.com") return true;
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) return true;
  if (url.hostname === "cdnjs.cloudflare.com" && url.pathname.startsWith("/ajax/libs/pdf.js/")) return true;
  return false;
}

function isCacheableResponse(res) {
  return Boolean(res && (res.status === 200 || res.type === "opaque"));
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Precache garantido do shell local
    await cache.addAll(APP_SHELL);
    // Pré-aquecimento não bloqueante das bibliotecas estáticas CDN (sem GSI/OAuth)
    await Promise.allSettled(
      PREWARM_CDNS.map(async cdnUrl => {
        try {
          const req = new Request(cdnUrl, { mode: "no-cors" });
          const res = await fetch(req);
          if (isCacheableResponse(res)) {
            await cache.put(cdnUrl, res);
          }
        } catch (_) {}
      })
    );
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (data.type === "CLEAR_SHELL_CACHE") {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX)).map(k => caches.delete(k)));
    })());
  } else if (data.type === "GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_NAME });
  }
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  if (shouldBypass(url)) return;

  // Navegação HTML: Network-First com fallback offline para o app shell
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok && netRes.type === "basic") {
          const basePath = new URL("./", self.location.href).pathname;
          const indexPath = new URL(APP_PAGE, self.location.href).pathname;
          const pathMatchesApp =
            url.origin === self.location.origin &&
            (url.pathname === indexPath || url.pathname === basePath);
          if (pathMatchesApp) {
            cache.put(APP_PAGE, netRes.clone()).catch(() => {});
          }
        }
        return netRes;
      } catch (_) {
        const cachedPage =
          (await cache.match(req, { ignoreSearch: true })) ||
          (await cache.match(APP_PAGE, { ignoreSearch: true }));
        if (cachedPage) return cachedPage;
        return new Response(
          "<!DOCTYPE html><html lang='pt-BR'><head><meta charset='UTF-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Offline — Gestor do Professor</title><style>body{font-family:system-ui,sans-serif;background:#0b1120;color:#f1f5f9;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center}.card{background:#131c31;border:1px solid #26344f;border-radius:16px;padding:24px;max-width:360px}button{background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:600;margin-top:12px;cursor:pointer}</style></head><body><div class='card'><h2>Sem conexão</h2><p>O Gestor do Professor ainda não terminou de salvar o modo offline neste dispositivo. Conecte-se à internet e recarregue.</p><button onclick='location.reload()'>Tentar novamente</button></div></body></html>",
          { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
    })());
    return;
  }

  // Ativos estáticos da mesma origem (manifest, ícones PNG): Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req, { ignoreSearch: true });
      const netPromise = fetch(req).then(netRes => {
        if (netRes && netRes.ok && netRes.type === "basic") {
          cache.put(req, netRes.clone()).catch(() => {});
        }
        return netRes;
      }).catch(() => null);
      return cached || (await netPromise) || new Response("", { status: 504 });
    })());
    return;
  }

  // Bibliotecas CDN versionadas e Tailwind: Cache-First (SWR apenas para Tailwind)
  if (isAllowlistedCdn(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req.url) || await cache.match(req);
      const isTailwind = url.hostname === "cdn.tailwindcss.com";
      if (cached) {
        if (isTailwind) {
          fetch(new Request(req.url, { mode: "no-cors" })).then(res => {
            if (isCacheableResponse(res)) cache.put(req.url, res).catch(() => {});
          }).catch(() => {});
        }
        return cached;
      }
      try {
        const netRes = await fetch(req);
        if (isCacheableResponse(netRes)) {
          cache.put(req.url, netRes.clone()).catch(() => {});
        }
        return netRes;
      } catch (_) {
        return new Response("", { status: 504 });
      }
    })());
  }
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "./index.html?tab=provas";
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of allClients) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        return client.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
  })());
});

// Gancho pronto para Web Push / FCM (requer backend externo com chaves VAPID)
self.addEventListener("push", event => {
  if (!event.data) return;
  let payload = { title: "Gestor do Professor", body: "Você tem um aviso pendente.", url: "./index.html?tab=hoje" };
  try { payload = { ...payload, ...event.data.json() }; } catch (_) { payload.body = event.data.text(); }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    data: { url: payload.url }
  }));
});
