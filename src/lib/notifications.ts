export const APP_NOTIFICATION_URL = 'https://narsitalk.vercel.app'

let pendingPermissionRequest: Promise<NotificationPermission | 'unsupported'> | null = null

export interface BackgroundNotificationOptions {
  type?: 'call' | 'message'
  tag?: string
  callId?: string
  url?: string
}

type ExtendedNotificationOptions = NotificationOptions & {
  renotify?: boolean
  vibrate?: number[]
}

export function getCurrentNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

/** Ask once for notification permission (safe to call from login or any user gesture). */
export function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return Promise.resolve('unsupported')
  }
  if (Notification.permission !== 'default') {
    return Promise.resolve(Notification.permission)
  }
  if (pendingPermissionRequest) return pendingPermissionRequest
  pendingPermissionRequest = Notification.requestPermission()
    .catch(() => Notification.permission)
    .finally(() => {
      pendingPermissionRequest = null
    })
  return pendingPermissionRequest
}

/**
 * Show a message notification whenever a message arrives for a non-active chat
 * or while the app is in the background, as long as permission is granted.
 */
export function showMessageNotification(
  title: string,
  body: string,
  conversationId: string,
): void {
  if (getCurrentNotificationPermission() !== 'granted') return
  const options: ExtendedNotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `msg-${conversationId}`,
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: `/?c=${conversationId}` },
  }
  if (!('serviceWorker' in navigator)) {
    try {
      new Notification(title, options)
    } catch {
      // Notification display is best-effort.
    }
    return
  }
  void navigator.serviceWorker.ready
    .then((reg) => reg.showNotification(title, options))
    .catch(() => {
      try {
        new Notification(title, options)
      } catch {
        // Notification display is best-effort.
      }
    })
}

/** Show a notification only when the app is in the background and permission is granted. */
export function showBackgroundNotification(
  title: string,
  body: string,
  options: string | BackgroundNotificationOptions = {},
): void {
  if (document.visibilityState !== 'hidden') return
  if (getCurrentNotificationPermission() !== 'granted') return
  if (!('serviceWorker' in navigator)) return

  const opts: BackgroundNotificationOptions =
    typeof options === 'string' ? { tag: options } : options
  const type = opts.type || 'message'
  const callOptions: ExtendedNotificationOptions =
    type === 'call'
      ? {
          requireInteraction: true,
          vibrate: [500, 200, 500, 200, 500],
        }
      : {
          vibrate: [200, 100, 200],
        }

  const notificationOptions: ExtendedNotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: opts.tag || (type === 'call' ? 'incoming-call' : 'chat-message'),
    renotify: true,
    ...callOptions,
    data: { url: opts.url || APP_NOTIFICATION_URL, callId: opts.callId },
  }
  void navigator.serviceWorker.ready
    .then((reg) => reg.showNotification(title, notificationOptions))
    .catch(() => {
      try {
        new Notification(title, notificationOptions)
      } catch {
        // Notification display is best-effort.
      }
    })
}

/** Dismiss any lingering incoming-call notification once the call is answered, declined or ended. */
export function closeIncomingCallNotification(): void {
  if (!('serviceWorker' in navigator)) return
  void navigator.serviceWorker.ready
    .then((reg) => reg.getNotifications({ tag: 'incoming-call' }))
    .then((list) => list.forEach((n) => n.close()))
    .catch(() => undefined)
}
