import { supabase } from './supabase'
import { requestNotificationPermission } from './notifications'

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i)
  }
  return output
}

/** Subscribe this browser for Web Push and store the subscription for the signed-in user. */
export async function subscribeUserToPush(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  const permission = await requestNotificationPermission()
  if (permission !== 'granted') return null

  const publicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim()
  if (!publicKey) return null

  try {
    const registration = await navigator.serviceWorker.ready
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      })
    }
    const { data } = await supabase.auth.getUser()
    if (data.user) {
      await supabase.from('push_subscriptions').upsert(
        {
          user_id: data.user.id,
          subscription: subscription.toJSON(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      )
    }
    return subscription
  } catch (err) {
    console.warn('Push subscription failed', err)
    return null
  }
}
