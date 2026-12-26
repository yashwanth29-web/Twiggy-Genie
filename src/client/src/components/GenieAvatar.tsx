import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mic, Sparkles } from 'lucide-react';

export type GenieMood = 'idle' | 'listening' | 'thinking' | 'speaking';

interface GenieAvatarProps {
  mood?: GenieMood;
  audioLevel?: number; // 0..1 live Web Audio API mic level
  size?: 'sm' | 'lg';
  onClick?: () => void;
}

const MOOD_LABELS: Record<GenieMood, string> = {
  idle: 'Tap Genie to speak your order',
  listening: 'Listening… tap to finish',
  thinking: 'Understanding & checking safety…',
  speaking: 'Genie is replying…',
};

/**
 * Interactive, state-aware Animated Female AI Assistant ("Genie").
 * Reacts smoothly to idle, listening (with live mic audioLevel!), thinking, and speaking states.
 */
export const GenieAvatar: React.FC<GenieAvatarProps> = ({
  mood = 'idle',
  audioLevel = 0,
  size = 'lg',
  onClick,
}) => {
  const [ripples, setRipples] = useState<number[]>([]);
  const [blinking, setBlinking] = useState(false);

  // Natural periodic eye blinking (with clean timeout teardown on unmount)
  useEffect(() => {
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setBlinking(true);
      blinkTimeout = setTimeout(() => setBlinking(false), 150);
    }, 3400);
    return () => {
      clearInterval(interval);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, []);

  const handleClick = () => {
    if (!onClick) return;
    const id = Date.now();
    setRipples((prev) => [...prev, id]);
    setTimeout(() => setRipples((prev) => prev.filter((r) => r !== id)), 880);
    onClick();
  };

  const outer = size === 'lg' ? 'w-28 h-28' : 'w-11 h-11';
  const inner = size === 'lg' ? 'w-[94px] h-[94px]' : 'w-9 h-9';
  const boost = mood === 'listening' ? Math.min(0.32, audioLevel * 0.45) : 0;

  return (
    <div className="flex flex-col items-center gap-2.5 select-none">
      <motion.button
        type="button"
        onClick={handleClick}
        whileHover={onClick ? { scale: 1.05 } : undefined}
        whileTap={onClick ? { scale: 0.92 } : undefined}
        aria-label={MOOD_LABELS[mood]}
        className={`relative ${outer} flex items-center justify-center rounded-full focus:outline-none ${
          onClick ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        {/* Click sonar shockwave rings */}
        <AnimatePresence>
          {ripples.map((id) => (
            <React.Fragment key={id}>
              <motion.span
                initial={{ scale: 0.85, opacity: 0.85 }}
                animate={{ scale: 2.25, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.78, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-400 shadow-[0_0_24px_#38bdf8]"
              />
              <motion.span
                initial={{ scale: 0.85, opacity: 0.55 }}
                animate={{ scale: 1.75, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 rounded-full border border-blue-400/90"
              />
            </React.Fragment>
          ))}
        </AnimatePresence>

        {/* Live audio-reactive liquid aura */}
        <motion.div
          animate={{
            scale:
              mood === 'listening'
                ? 1.08 + boost
                : mood === 'thinking'
                ? [1.04, 1.22, 1.04]
                : mood === 'speaking'
                ? [1.02, 1.18, 1.02]
                : [1, 1.14, 1],
            opacity: mood === 'listening' ? 0.6 + boost : [0.42, 0.72, 0.42],
          }}
          transition={
            mood === 'listening'
              ? { type: 'spring', stiffness: 280, damping: 18 }
              : { duration: mood === 'speaking' ? 1.1 : 3.8, repeat: Infinity, ease: 'easeInOut' }
          }
          className={`absolute -inset-1 rounded-full blur-xl ${
            mood === 'listening'
              ? 'bg-gradient-to-tr from-cyan-400/70 via-sky-400/60 to-blue-500/65'
              : mood === 'thinking'
              ? 'bg-gradient-to-tr from-indigo-500/60 via-blue-500/55 to-sky-400/55'
              : 'bg-gradient-to-tr from-blue-600/45 via-sky-400/40 to-indigo-400/35'
          }`}
        />

        {/* Rotating conic halo ring */}
        <div
          className="absolute inset-0 rounded-full orb-conic p-[2.5px] opacity-95"
          style={{
            background:
              mood === 'listening'
                ? 'conic-gradient(from 0deg, #06b6d4, #38bdf8, #2563eb, #67e8f9, #06b6d4)'
                : mood === 'thinking'
                ? 'conic-gradient(from 0deg, #6366f1, #38bdf8, #818cf8, #e0f2fe, #6366f1)'
                : 'conic-gradient(from 0deg, #2563eb, #38bdf8, #60a5fa, #e0f2fe, #2563eb)',
            animationDuration: mood === 'listening' ? '2.2s' : mood === 'thinking' ? '3.4s' : '8s',
          }}
        >
          <div className="w-full h-full rounded-full bg-white dark:bg-[#080d1a]" />
        </div>

        {/* Orbiting thinking dots / listening radar */}
        {size === 'lg' && mood === 'thinking' && (
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-3 rounded-full"
          >
            <span className="absolute top-0 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-indigo-400 shadow-[0_0_12px_#818cf8]" />
            <span className="absolute bottom-1 right-3 w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
          </motion.div>
        )}

        {size === 'lg' && mood !== 'thinking' && (
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: mood === 'listening' ? 2.4 : 6.5, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-2.5 rounded-full border border-dashed border-blue-400/40"
          >
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
          </motion.div>
        )}

        {/* Inner backdrop circle with illustrated animated woman assistant */}
        <div
          className={`relative ${inner} rounded-full overflow-hidden bg-gradient-to-b from-sky-100 via-blue-50 to-indigo-100 dark:from-[#0f254d] dark:via-[#0b1b3a] dark:to-[#081228] flex items-end justify-center shadow-inner`}
        >
          <motion.svg
            viewBox="0 0 120 120"
            className="w-full h-full"
            animate={
              mood === 'thinking'
                ? { rotate: [-4, -1, -4], y: [1, -1, 1] }
                : mood === 'listening'
                ? { scale: 1.03 + boost * 0.12, y: 1 }
                : mood === 'speaking'
                ? { y: [0, -2, 0.5, -1.5, 0], rotate: [0, 1.5, -1, 1, 0] }
                : { y: [0, -2, 0] }
            }
            transition={{
              duration: mood === 'speaking' ? 0.9 : mood === 'listening' ? 0.15 : 3.4,
              repeat: mood === 'listening' ? 0 : Infinity,
              ease: 'easeInOut',
            }}
          >
            <defs>
              <linearGradient id="genieHair" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1e3a8a" />
                <stop offset="60%" stopColor="#1d4ed8" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
              <linearGradient id="genieJacket" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2563eb" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id="genieSkin" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fde4d2" />
                <stop offset="100%" stopColor="#f3c6a8" />
              </linearGradient>
            </defs>

            {/* Back flowing hair */}
            <motion.path
              d="M28 52 C24 30, 40 16, 60 16 C80 16, 96 30, 92 52 L98 92 C86 98, 74 92, 68 88 L52 88 C46 92, 34 98, 22 92 Z"
              fill="url(#genieHair)"
              animate={mood === 'speaking' || mood === 'listening' ? { scaleX: [1, 1.03, 1] } : undefined}
              transition={{ duration: 1.8, repeat: Infinity }}
              style={{ transformOrigin: '60px 55px' }}
            />

            {/* Shoulders / Smart blue AI jacket */}
            <path
              d="M20 122 C24 94, 42 86, 60 86 C78 86, 96 94, 100 122 Z"
              fill="url(#genieJacket)"
            />
            <path d="M50 86 L60 104 L70 86 Z" fill="#ffffff" opacity="0.92" />
            {/* Tiny golden sparkle brooch */}
            <circle cx="60" cy="109" r="3" fill="#e0f2fe" />

            {/* Neck */}
            <rect x="52" y="75" width="16" height="15" rx="6" fill="url(#genieSkin)" />

            {/* Headset band (subtle futuristic AI concierge) */}
            <path
              d="M29 50 C29 29, 43 19, 60 19 C77 19, 91 29, 91 50"
              fill="none"
              stroke={mood === 'listening' ? '#38bdf8' : '#60a5fa'}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            {/* Glowing headset ear cups */}
            <motion.rect
              x="23"
              y="47"
              width="9"
              height="16"
              rx="4.5"
              fill={mood === 'listening' ? '#06b6d4' : '#2563eb'}
              animate={mood === 'listening' ? { opacity: [0.8, 1, 0.8] } : undefined}
              transition={{ duration: 0.6, repeat: Infinity }}
            />
            <motion.rect
              x="88"
              y="47"
              width="9"
              height="16"
              rx="4.5"
              fill={mood === 'listening' ? '#06b6d4' : '#2563eb'}
              animate={mood === 'listening' ? { opacity: [0.8, 1, 0.8] } : undefined}
              transition={{ duration: 0.6, repeat: Infinity }}
            />
            {/* Mic boom arm */}
            <path
              d="M28 60 Q32 72 47 71"
              fill="none"
              stroke={mood === 'listening' ? '#38bdf8' : '#93c5fd'}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <motion.circle
              cx="49"
              cy="71"
              r={mood === 'listening' ? 3 : 2}
              fill={mood === 'listening' ? '#22d3ee' : '#60a5fa'}
              animate={mood === 'listening' ? { r: [2.5, 4, 2.5] } : undefined}
              transition={{ duration: 0.55, repeat: Infinity }}
            />

            {/* Face */}
            <ellipse cx="60" cy="54" rx="25" ry="27" fill="url(#genieSkin)" />

            {/* Soft rosy cheeks */}
            <ellipse cx="44" cy="60" rx="4.5" ry="2.6" fill="#fda4af" opacity="0.42" />
            <ellipse cx="76" cy="60" rx="4.5" ry="2.6" fill="#fda4af" opacity="0.42" />

            {/* Stylish sweeping bangs */}
            <path
              d="M34 48 C36 28, 52 21, 68 23 C81 25, 86 35, 87 47 C81 36, 70 32, 57 35 C46 37, 39 42, 34 48 Z"
              fill="url(#genieHair)"
            />
            {/* Hair gloss highlight */}
            <path
              d="M44 29 Q58 23 73 28"
              fill="none"
              stroke="#93c5fd"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.55"
            />

            {/* Eyebrows (expressive per mood) */}
            <motion.path
              d={mood === 'listening' ? 'M43 44 Q48 40 53 43' : 'M43 45 Q48 42.5 53 45'}
              fill="none"
              stroke="#1e293b"
              strokeWidth="2"
              strokeLinecap="round"
              animate={mood === 'thinking' ? { y: [-1, 0, -1] } : undefined}
              transition={{ duration: 1.6, repeat: Infinity }}
            />
            <motion.path
              d={mood === 'thinking' ? 'M67 43 Q72 39 77 43' : mood === 'listening' ? 'M67 43 Q72 40 77 44' : 'M67 45 Q72 42.5 77 45'}
              fill="none"
              stroke="#1e293b"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Eyes (blink + glance upward when thinking + happy curves when speaking) */}
            {blinking ? (
              <>
                <path d="M44 52 Q48.5 54 53 52" stroke="#0f172a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
                <path d="M67 52 Q71.5 54 76 52" stroke="#0f172a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              </>
            ) : mood === 'speaking' ? (
              <>
                <motion.path
                  d="M44 53 Q48.5 48.5 53 53"
                  stroke="#0f172a"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                />
                <motion.path
                  d="M67 53 Q71.5 48.5 76 53"
                  stroke="#0f172a"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <motion.g
                animate={
                  mood === 'thinking'
                    ? { x: -2.2, y: -2 }
                    : mood === 'listening'
                    ? { x: 0, y: 0, scale: 1.08 }
                    : { x: 0, y: 0, scale: 1 }
                }
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                style={{ transformOrigin: '60px 52px' }}
              >
                <circle cx="48.5" cy="52" r="3.4" fill="#0f172a" />
                <circle cx="49.7" cy="50.7" r="1.2" fill="#ffffff" />
                <circle cx="71.5" cy="52" r="3.4" fill="#0f172a" />
                <circle cx="72.7" cy="50.7" r="1.2" fill="#ffffff" />
              </motion.g>
            )}

            {/* Cute nose */}
            <path d="M59.5 57 Q60 59.5 61.5 59.5" fill="none" stroke="#d99f7e" strokeWidth="1.4" strokeLinecap="round" />

            {/* Expressive Mouth (idle smile, attentive 'o' listening, thoughtful line thinking, animated talking!) */}
            {mood === 'speaking' ? (
              <motion.ellipse
                cx="60"
                cy="66.5"
                rx="5.5"
                ry="3.6"
                fill="#e11d48"
                animate={{ ry: [1.8, 4.4, 2.2, 4.8, 1.8], rx: [5, 5.8, 4.8, 5.6, 5] }}
                transition={{ duration: 0.55, repeat: Infinity, ease: 'easeInOut' }}
              />
            ) : mood === 'listening' ? (
              <motion.ellipse
                cx="60"
                cy="66.5"
                rx="3.8"
                ry={2.2 + boost * 6}
                fill="#f43f5e"
                opacity="0.85"
              />
            ) : mood === 'thinking' ? (
              <path d="M56 66 Q60 64.5 64 66" fill="none" stroke="#b45309" strokeWidth="2" strokeLinecap="round" />
            ) : (
              <path d="M53.5 64.5 Q60 70.5 66.5 64.5" fill="none" stroke="#be123c" strokeWidth="2.2" strokeLinecap="round" />
            )}

            {/* Tiny floating sparkle near head when idle/speaking */}
            {(mood === 'idle' || mood === 'speaking') && (
              <motion.g
                animate={{ opacity: [0.3, 1, 0.3], scale: [0.85, 1.15, 0.85] }}
                transition={{ duration: 2.2, repeat: Infinity }}
                style={{ transformOrigin: '92px 26px' }}
              >
                <path d="M92 20 L93.6 24.4 L98 26 L93.6 27.6 L92 32 L90.4 27.6 L86 26 L90.4 24.4 Z" fill="#38bdf8" />
              </motion.g>
            )}
          </motion.svg>
        </div>
      </motion.button>

      {/* State caption pill underneath the large avatar */}
      {size === 'lg' && onClick && (
        <motion.div
          key={mood}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10.5px] font-semibold border transition-colors ${
            mood === 'listening'
              ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
              : mood === 'thinking'
              ? 'border-indigo-400/45 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
              : mood === 'speaking'
              ? 'border-blue-400/45 bg-blue-500/15 text-blue-700 dark:text-sky-300'
              : 'border-blue-200/70 bg-white/80 text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300'
          }`}
        >
          {mood === 'listening' ? (
            <>
              <VoiceWaveform level={audioLevel} />
              <span>{MOOD_LABELS.listening}</span>
            </>
          ) : mood === 'thinking' ? (
            <>
              <Sparkles className="w-3 h-3 animate-spin" />
              <span>{MOOD_LABELS.thinking}</span>
            </>
          ) : mood === 'speaking' ? (
            <>
              <VoiceWaveform level={0.65} />
              <span>{MOOD_LABELS.speaking}</span>
            </>
          ) : (
            <>
              <Mic className="w-3 h-3 text-blue-600 dark:text-sky-400" />
              <span>{MOOD_LABELS.idle}</span>
            </>
          )}
        </motion.div>
      )}
    </div>
  );
};

/**
 * Animated live voice waveform bars — reacts directly to Web Audio API volume level!
 */
export const VoiceWaveform: React.FC<{ level?: number }> = ({ level }) => {
  const weights = [0.45, 0.85, 1.0, 0.72, 0.55];
  return (
    <span className="inline-flex items-center gap-[2.5px] h-4 px-1" aria-hidden="true">
      {weights.map((w, i) =>
        typeof level === 'number' && level > 0.01 ? (
          <span
            key={i}
            className="w-[2.5px] rounded-full bg-blue-600 dark:bg-sky-400 transition-[height] duration-75"
            style={{ height: `${Math.max(4, Math.min(16, 4 + level * w * 18))}px` }}
          />
        ) : (
          <span
            key={i}
            className="voice-bar w-[2.5px] h-3.5 rounded-full bg-blue-600 dark:bg-sky-400"
            style={{ animationDelay: `${i * 0.12}s` }}
          />
        )
      )}
    </span>
  );
};
