# NarsiTalk

**Simple, fast, private messaging.** A mobile-first, WhatsApp-style real-time chat app built with React (Vite), Tailwind CSS, Lucide React, and Supabase (Auth, Postgres, Realtime, Storage). Runs 100% as a static SPA on Vercel—no backend server.

## Setup

1. `npm install`
2. Paste `supabase_schema.sql` into your Supabase SQL Editor and run it (safe to re-run).
3. Confirm `.env` contains your `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. `npm run dev` (or `npm run build` / `npm run preview`).

After your first Email OTP login, promote yourself to admin by running the commented line at the bottom of `supabase_schema.sql`:
```sql
UPDATE profiles SET is_admin = true WHERE email = 'venkatanarasimhulu021@gmail.com';
```

## Deploy to Vercel

Import the folder as a Vite project, add the two `VITE_*` env variables, and deploy. `vercel.json` rewrites all paths to `/index.html` so `/chat/:phoneOrEmail` works on refresh.

## Features

- Email OTP auth (6-digit boxes, resend countdown) + first-time profile onboarding
- Black & Purple theme (dark default, light mode supported), responsive split-pane / mobile navigation
- Real-time messaging, Realtime Broadcast typing indicators, presence + last seen, read receipts
- Safe `*bold*`, `_italics_`, `~strikethrough~` parser (no `dangerouslySetInnerHTML`)
- Edit (15 min), Delete for Everyone, Reply, Emoji Reactions, Starred Messages, Pinned Message
- Voice notes (`.webm`, 1x / 1.5x / 2x playback), image compression with HD toggle, View Once photos
- Leaflet live location sharing, PIN-protected Locked Chats, disappearing messages, block & report
- 1-on-1 WebRTC voice & video calls over Supabase Realtime Broadcast (optional `VITE_METERED_TURN_API_KEY` for TURN)
- Bottom-right `+` FAB: case-insensitive contact search by exact email/mobile + "Personal Note (You)" self-chat
- Home Chats / Calls bottom navigation, Calls tab with call history, top-left profile drawer with editing and Logout
- Clean WhatsApp-style composer (paperclip menu for Images, Videos, Documents, Location + mic/send)
- Full-screen voice/video call overlay with global incoming-call popup, answer/reject, speaker, mute, video switch, and end-call controls
- `calls` table call history with live green ongoing indicators, click-by-`call_id` to cut calls, missed-call alerts, unread badge, and in-chat system pills
- Direct chat links `/chat/:phoneOrEmail`, Admin Dashboard, Suspended screen
