# NarsiTalk 💬📞

**NarsiTalk** is a real-time chat, voice, and video calling web & Android app built with React, Vite, TypeScript, Supabase, and WebRTC. It is deployed as a Progressive Web App (PWA) on Vercel and packaged as a full-screen signed Android APK via PWABuilder (TWA).

- **Live App:** [https://narsitalk.vercel.app](https://narsitalk.vercel.app)
- **Repository:** [https://github.com/gvnarasimhulu021/narsitalk](https://github.com/gvnarasimhulu021/narsitalk)
- **Android Package:** `app.vercel.narsitalk.twa`

---

## ✨ Features

### Messaging & Chat Experience
- Real-time one-on-one messaging, media sharing, and read receipts powered by Supabase Realtime
- Instant auto-scroll to the latest message when opening any chat
- Inline home screen user search triggered by the `+` button with mobile Back button support
- Responsive layout across mobile and desktop screens

### Voice & Video Calling (WebRTC)
- Live voice and video calls using WebRTC with Supabase signaling and global `<CallOverlay />`
- Missed call alerts, call history logging, and green ongoing call badges
- Video call upgrade requests with accept/decline prompts
- Call-waiting handling ("already in another call")
- Draggable self-view PiP, front/rear camera switching (`flipCamera`), and audio output selector (Ear Speaker, Loud Speaker, and conditional Bluetooth)
- Early ICE candidate buffering, persistent remote `MediaStream` handling, and `onunmute` recovery for reliable mobile video playback

### Notifications & Tones
- Global Realtime message and call notification listeners wired to `public/sw.js` (`push` and `notificationclick`)
- Custom per-user ringtones and message notification tones with a **Reset to Default (Admin)** option
- Global default tones synced live across all users via Supabase Realtime (`app_settings`)
- Client-side Web Push subscription storage (`push_subscriptions`) ready for server-side Edge Function push delivery

### Admin Dashboard (`/admin`) & User Management
- Protected `/admin` route secured by `profiles.is_admin = true` (and database-level trigger `enforce_profile_protected_fields()`)
- **Users Overview** with a **View Details** modal (avatar, name, email, phone, bio, online status, role badge, user ID, creation date)
- **Admin Delete User** (`admin_delete_user` RPC) and **User Self-Delete Account** (`delete_own_account` RPC inside the Profile modal)
- **Global Ringtone & Notification Tone Manager** for updating default tones for all users

### Auth & Security
- Email OTP authentication via Supabase Auth + Brevo SMTP (`6`-digit OTP using `{{ .Token }}`, `3600s` expiration)
- Row Level Security (RLS) enabled across database tables

### Mobile App (PWA / Android TWA)
- Installable PWA with web manifest, app icons, and safe Service Worker (`public/sw.js`)
- Digital Asset Links configured at `public/.well-known/assetlinks.json` for full-screen Android launch (no browser address bar)
- Signed Android APK generated via PWABuilder (`app-release-signed.apk`)

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, Vite, TypeScript |
| **Backend & Database** | Supabase (PostgreSQL, Auth, Realtime, Storage, RLS, RPC) |
| **Real-Time Calling** | WebRTC + Supabase Signaling |
| **Hosting & CI/CD** | Vercel + GitHub |
| **Mobile Packaging** | PWA + PWABuilder (Android TWA) |
| **Email OTP** | Supabase Auth + Brevo SMTP |

---

## 🗄️ Database Schema (Supabase)

- `profiles` — User profiles, contact details, online status, and `is_admin` flag
- `conversations` & `conversation_members` — Chat threads and participants
- `messages` — Chat messages, media URLs, and read status
- `calls` — Call logs, status, and WebRTC signaling
- `app_settings` — Global default call ringtone and notification tone (RLS: authenticated read, admin write)
- `push_subscriptions` — Per-user Web Push subscription JSON (RLS: user-scoped)

**RPC Functions:**
- `admin_delete_user(target_user_id uuid)` — Allows admins to delete non-admin accounts
- `delete_own_account()` — Allows users to permanently delete their own account

---

## 🚀 Local Setup

1. **Clone the repository**
   ```bash
   git clone [https://github.com/gvnarasimhulu021/narsitalk.git](https://github.com/gvnarasimhulu021/narsitalk.git)
   cd narsitalk
   ```
