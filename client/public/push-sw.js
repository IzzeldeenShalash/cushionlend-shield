/*
 * CushionLend Shield phone notifications, imported by the generated service
 * worker (vite.config.mjs, workbox.importScripts). A push carries an
 * encrypted JSON message { title, body, url, tag } from the app's server;
 * a click opens or focuses the app at that page. Only same-origin /app
 * paths are opened; anything else opens the Notifications page.
 */
(() => {
  const FALLBACK = "/app/notifications";
  const text = (value, max, otherwise) =>
    typeof value === "string" && value.trim()
      ? value.trim().slice(0, max)
      : otherwise;

  /** A same-origin app path, or the Notifications page. */
  const safePath = (value) => {
    if (typeof value !== "string" || !value.startsWith("/app")) return FALLBACK;
    try {
      const url = new URL(value, self.location.origin);
      if (url.origin !== self.location.origin) return FALLBACK;
      if (url.pathname !== "/app" && !url.pathname.startsWith("/app/"))
        return FALLBACK;
      return url.pathname + url.search;
    } catch {
      return FALLBACK;
    }
  };

  /** The notification to show for a push's data (never throws). */
  const fromPush = (data) => {
    let message = {};
    try {
      message = data ? data.json() : {};
    } catch {
      message = {};
    }
    if (!message || typeof message !== "object") message = {};
    return {
      title: text(message.title, 80, "CushionLend Shield"),
      options: {
        body: text(message.body, 300, "You have a new notification."),
        icon: "/icons/shield-192.png",
        badge: "/icons/shield-192.png",
        tag:
          typeof message.tag === "string" && /^[\w-]{1,64}$/.test(message.tag)
            ? message.tag
            : undefined,
        data: { url: safePath(message.url) },
      },
    };
  };

  /** Focus an open app window at the path, or open one. */
  const open = async (path) => {
    const url = new URL(path, self.location.origin).href;
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        const moved = client.navigate ? await client.navigate(url) : null;
        return await (moved ?? client).focus();
      } catch {
        // Not controlled by this worker: open a new window instead.
      }
    }
    return self.clients.openWindow(url);
  };

  self.addEventListener("push", (event) => {
    const n = fromPush(event.data);
    event.waitUntil(self.registration.showNotification(n.title, n.options));
  });

  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const data = event.notification.data;
    event.waitUntil(open(safePath(data ? data.url : null)));
  });
})();
