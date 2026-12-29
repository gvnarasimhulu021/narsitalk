const LOCAL_PIN_PREFIX = 'narsitalk-pin-'

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** SHA-256 hash of a 4-digit PIN salted with the user's UUID. Never store plaintext. */
export async function hashPin(pin: string, userId: string): Promise<string> {
  const data = new TextEncoder().encode(`narsitalk:v1:${userId}:${pin}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return toHex(digest)
}

export function cacheLocalPinHash(userId: string, hash: string): void {
  try {
    localStorage.setItem(`${LOCAL_PIN_PREFIX}${userId}`, hash)
  } catch {
    // storage unavailable (private mode); remote hash still works
  }
}

export function getLocalPinHash(userId: string): string | null {
  try {
    return localStorage.getItem(`${LOCAL_PIN_PREFIX}${userId}`)
  } catch {
    return null
  }
}

export function clearLocalPinHash(userId: string): void {
  try {
    localStorage.removeItem(`${LOCAL_PIN_PREFIX}${userId}`)
  } catch {
    // ignore
  }
}
