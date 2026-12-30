export interface Profile {
  id: string
  email: string | null
  phone: string | null
  display_name: string | null
  avatar_url: string | null
  about: string | null
  chat_lock_pin_hash: string | null
  is_online: boolean
  last_seen: string | null
  is_admin: boolean
  is_banned: boolean
  banned_reason: string | null
  created_at: string
}

export interface Conversation {
  id: string
  created_at: string
  updated_at: string
  pinned_message_id: string | null
  disappear_after_seconds: number | null
}

export interface ConversationMember {
  conversation_id: string
  user_id: string
  is_locked: boolean
  last_read_at: string | null
  joined_at: string
  profiles?: Profile | null
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  reply_to_id: string | null
  body: string
  media_url: string | null
  media_type: 'image' | 'video' | 'audio' | 'document' | 'location' | null
  file_size_bytes: number
  is_hd: boolean
  is_view_once: boolean
  viewed_at: string | null
  is_deleted: boolean
  edited_at: string | null
  expires_at: string | null
  system_type?: 'missed_voice_call' | 'missed_video_call' | null
  call_id?: string | null
  created_at: string
}

export interface Reaction {
  id: string
  message_id: string
  user_id: string
  emoji: string
  created_at?: string
}

export interface StarredMessage {
  user_id: string
  message_id: string
  created_at: string
  messages?: Message | null
}

export interface BlockedUser {
  blocker_id: string
  blocked_id: string
  created_at: string
  profiles?: Profile | null
}

export interface Report {
  id: string
  reporter_id: string
  reported_user_id: string
  message_id: string | null
  reason: string
  status: 'open' | 'resolved' | 'dismissed'
  created_at: string
  reporter?: Profile | null
  reported?: Profile | null
  message?: Message | null
}

export interface Announcement {
  id: string
  message: string
  is_active: boolean
  created_by: string | null
  created_at: string
}

export interface ConversationSummary {
  conversation: Conversation
  member: ConversationMember
  other: Profile | null
  memberCount: number
  otherLastReadAt: string | null
  lastMessage: Message | null
  unreadCount: number
}

export type CallType = 'audio' | 'video'
export type CallStatus = 'incoming' | 'ringing' | 'active' | 'ended'
export type CallLogType = 'voice' | 'video'
export type CallLogStatus =
  | 'calling'
  | 'ringing'
  | 'ongoing'
  | 'missed'
  | 'rejected'
  | 'ended'

export interface CallRecord {
  id: string
  conversation_id: string
  caller_id: string
  receiver_id: string
  call_type: CallLogType
  status: CallLogStatus
  started_at: string
  answered_at?: string | null
  ended_at: string | null
  caller?: Profile | null
  receiver?: Profile | null
}

export interface CallSignalBase {
  type:
    | 'CALL_OFFER'
    | 'CALL_ANSWER'
    | 'ICE_CANDIDATE'
    | 'CALL_REJECT'
    | 'CALL_END'
    | 'incoming_call'
    | 'call_answered'
    | 'call_rejected'
    | 'switch_to_video'
    | 'video_upgrade_request'
    | 'video_upgrade_accepted'
    | 'video_upgrade_declined'
    | 'call_busy'
    | 'end_call'
  callId: string
  from: string
  to: string
  callType: CallType
}

export interface CallSignal extends CallSignalBase {
  sdp?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
  reason?: string
  callerName?: string
  conversationId?: string | null
  status?: CallLogStatus
}
