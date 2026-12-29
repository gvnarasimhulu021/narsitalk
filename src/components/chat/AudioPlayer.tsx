import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { cn, formatDuration } from '../../lib/utils'

interface AudioPlayerProps {
  src: string
  isMine: boolean
}

const SPEEDS = [1, 1.5, 2] as const

export function AudioPlayer({ src, isMine }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speedIndex, setSpeedIndex] = useState(0)
  const speed = SPEEDS[speedIndex]

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed
  }, [speed, src])

  const toggle = async () => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) {
      audio.pause()
      setPlaying(false)
      return
    }
    try {
      audio.playbackRate = speed
      await audio.play()
      setPlaying(true)
    } catch {
      setPlaying(false)
    }
  }

  const seek = (value: number) => {
    const audio = audioRef.current
    if (!audio || !duration) return
    audio.currentTime = value
    setProgress(value)
  }

  const cycleSpeed = () => setSpeedIndex((i) => (i + 1) % SPEEDS.length)
  const bars = [8, 14, 20, 12, 24, 16, 10, 22, 18, 26, 14, 20, 11, 17, 25, 13, 19, 9, 21, 15, 23, 12, 18, 10]

  return (
    <div className={cn('flex w-60 max-w-full items-center gap-2.5 sm:w-72', isMine ? 'text-white' : 'text-main')}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false)
          setProgress(0)
        }}
      />
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-95',
          isMine ? 'bg-white text-violet-700' : 'bg-gradient-purple text-white',
        )}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex h-7 items-center gap-[2px]">
          {bars.map((h, i) => {
            const played = duration > 0 && progress / duration >= i / bars.length
            return (
              <span
                key={i}
                className={cn(
                  'w-[3px] flex-1 rounded-full transition-colors',
                  played
                    ? isMine
                      ? 'bg-white'
                      : 'bg-violet-400'
                    : isMine
                      ? 'bg-white/35'
                      : 'bg-[var(--muted)]/35',
                )}
                style={{ height: `${h}px`, maxHeight: '100%' }}
              />
            )
          })}
        </div>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={progress}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Audio progress"
          className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/25 accent-violet-300"
        />
        <div className="mt-0.5 flex items-center justify-between text-[10px] opacity-80">
          <span>{formatDuration(playing || progress ? progress : duration)}</span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={cn(
              'rounded px-1 font-semibold transition',
              isMine ? 'bg-white/20 hover:bg-white/30' : 'bg-violet-500/15 hover:bg-violet-500/25',
            )}
            title="Playback speed"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  )
}
