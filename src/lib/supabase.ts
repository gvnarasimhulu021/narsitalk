import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.')
}

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'narsitalk-auth',
  },
  realtime: {
    params: { eventsPerSecond: 25 },
  },
  global: {
    headers: { 'x-client-info': 'narsitalk-web/1.0' },
  },
})

export const MEDIA_BUCKET = 'narsitalk-media'
