/* Service worker Baobab : reçoit les notifications push, même application fermée. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Baobab", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Baobab";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/baobab-logo.png",
      badge: "/baobab-logo-sm.png",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(url);
            } catch (e) {
              /* navigation refusée : la fenêtre reste telle quelle */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
