export const APP_NOTIFICATION_URL = 'https://narsitalk.vercel.app'

let pendingPermissionRequest: Promise<NotificationPermission | 'unsupported'> | null = null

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

/** Show a notification only when the app is in the background and permission is granted. */
export function showBackgroundNotification(
  title: string,
  body: string,
  tag = 'narsitalk',
): void {
  if (document.visibilityState !== 'hidden') return
  if (getCurrentNotificationPermission() !== 'granted') return
  if (!('serviceWorker' in navigator)) return

  const options: NotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag,
    data: { url: APP_NOTIFICATION_URL },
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
