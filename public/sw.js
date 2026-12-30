const APP_URL = 'https://narsitalk.vercel.app'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// Network-first pass-through: never cache Supabase, WebRTC, or API requests.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  event.respondWith(fetch(event.request))
})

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
  const target = new URL(rawUrl || APP_URL, self.location.origin).href
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (client.url === target && 'focus' in client) return client.focus()
        }
        const appClient = clients.find(
          (client) => new URL(client.url).origin === self.location.origin && 'focus' in client,
        )
        if (appClient) return appClient.focus()
        return self.clients.openWindow(target)
      })
      .catch(() => self.clients.openWindow(target)),
  )
})
