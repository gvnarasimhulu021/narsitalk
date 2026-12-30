const APP_URL = 'https://narsitalk.vercel.app'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      } catch {
        // Cache cleanup is best-effort.
      }
      await self.clients.claim()
    })(),
  )
})

// No fetch listener: navigation, cross-origin, and Supabase requests are left
// entirely to the browser/network so they can never fail with ERR_FAILED.

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'NarsiTalk'
  const body = data.body || 'You have a new message'
  const type = data.type || 'message'
  const isCall = type === 'call'
  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: isCall ? 'incoming-call' : 'chat-message',
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [500, 200, 500, 200, 500] : [200, 100, 200],
    data: { url: data.url || '/', callId: data.callId },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = event.notification.data && event.notification.data.url
  // Relative payload urls like "/?c=<conversationId>" resolve against the production app URL
  // so clicks always open/focus the exact chat directly.
  const target = new URL(rawUrl || '/', APP_URL).href
  const targetOrigin = new URL(APP_URL).origin
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        for (const client of clients) {
          if (client.url === target && 'focus' in client) return client.focus()
        }
        const appClient = clients.find(
          (client) => new URL(client.url).origin === targetOrigin && 'focus' in client,
        )
        if (appClient) {
          try {
            if ('navigate' in appClient && appClient.url !== target) {
              await appClient.navigate(target)
            }
          } catch {
            // focus the existing window even if navigation is not allowed
          }
          return appClient.focus()
        }
        return self.clients.openWindow(target)
      })
      .catch(() => self.clients.openWindow(target)),
  )
})
