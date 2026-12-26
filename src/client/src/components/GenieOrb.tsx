import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mic, Sparkles } from 'lucide-react';

interface GenieOrbProps {
  size?: 'sm' | 'lg';
  listening?: boolean;
  onClick?: () => void;
}

/**
 * Interactive Apple-Intelligence-inspired breathing AI core orb.
 * Tap triggers a sonar shockwave ripple + voice ordering (with live active state).
 */
export const GenieOrb: React.FC<GenieOrbProps> = ({ size = 'lg', listening = false, onClick }) => {
  const [ripples, setRipples] = useState<number[]>([]);
  const outer = size === 'lg' ? 'w-24 h-24' : 'w-11 h-11';
  const inner = size === 'lg' ? 'w-[74px] h-[74px]' : 'w-9 h-9';
  const iconCls = size === 'lg' ? 'w-8 h-8' : 'w-4 h-4';

  const handleClick = () => {
    if (!onClick) return;
    const id = Date.now();
    setRipples((prev) => [...prev, id]);
    setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r !== id));
    }, 900);
    onClick();
  };

  return (
    <div className="flex flex-col items-center gap-2.5 select-none">
      <motion.button
        type="button"
        onClick={handleClick}
        whileHover={onClick ? { scale: 1.07 } : undefined}
        whileTap={onClick ? { scale: 0.91 } : undefined}
        aria-label={listening ? 'Stop listening' : 'Tap Genie to speak'}
        className={`relative ${outer} flex items-center justify-center rounded-full focus:outline-none ${
          onClick ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        {/* Expanding sonar shockwave rings on click */}
        <AnimatePresence>
          {ripples.map((id) => (
            <React.Fragment key={id}>
              <motion.span
                initial={{ scale: 0.85, opacity: 0.85 }}
                animate={{ scale: 2.35, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.78, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-400 shadow-[0_0_24px_#38bdf8]"
              />
              <motion.span
                initial={{ scale: 0.85, opacity: 0.6 }}
                animate={{ scale: 1.85, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.62, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0 rounded-full border border-blue-400/90"
              />
            </React.Fragment>
          ))}
        </AnimatePresence>

        {/* Continuous listening pulse rings */}
        {listening && (
          <>
            <motion.span
              animate={{ scale: [1, 1.75], opacity: [0.65, 0] }}
              transition={{ duration: 1.35, repeat: Infinity, ease: 'easeOut' }}
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-400"
            />
            <motion.span
              animate={{ scale: [1, 1.55], opacity: [0.45, 0] }}
              transition={{ duration: 1.35, repeat: Infinity, delay: 0.45, ease: 'easeOut' }}
              className="pointer-events-none absolute inset-0 rounded-full border border-cyan-300"
            />
          </>
        )}

        {/* Soft ambient glow */}
        <motion.div
          animate={{
            scale: listening ? [1.05, 1.35, 1.05] : [1, 1.18, 1],
            opacity: listening ? [0.65, 0.95, 0.65] : [0.45, 0.72, 0.45],
          }}
          transition={{ duration: listening ? 1.4 : 4.2, repeat: Infinity, ease: 'easeInOut' }}
          className={`absolute inset-0 rounded-full blur-xl ${
            listening
              ? 'bg-gradient-to-tr from-cyan-400/60 via-blue-500/55 to-sky-300/60'
              : 'bg-gradient-to-tr from-blue-600/45 via-sky-400/40 to-indigo-500/40'
          }`}
        />

        {/* Rotating conic rim */}
        <div
          className="absolute inset-0 rounded-full orb-conic p-[2.5px] opacity-95"
          style={{
            background: listening
              ? 'conic-gradient(from 0deg, #06b6d4, #38bdf8, #2563eb, #67e8f9, #06b6d4)'
              : 'conic-gradient(from 0deg, #2563eb, #38bdf8, #6366f1, #e0f2fe, #2563eb)',
            animationDuration: listening ? '2.2s' : '8s',
          }}
        >
          <div className="w-full h-full rounded-full bg-white/95 dark:bg-[#080d1a]" />
        </div>

        {/* Orbiting satellite dot */}
        {size === 'lg' && (
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: listening ? 2.1 : 6, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-2.5 rounded-full border border-dashed border-blue-400/35"
          >
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
          </motion.div>
        )}

        {/* Core glass sphere */}
        <motion.div
          animate={{ scale: listening ? [1, 1.09, 1] : [1, 1.045, 1] }}
          transition={{ duration: listening ? 0.9 : 3.4, repeat: Infinity, ease: 'easeInOut' }}
          className={`relative ${inner} rounded-full bg-gradient-to-br ${
            listening
              ? 'from-cyan-400 via-blue-500 to-indigo-600'
              : 'from-blue-600 via-blue-500 to-sky-400'
          } flex items-center justify-center shadow-[0_10px_30px_-6px_rgba(37,99,235,0.65)]`}
        >
          {listening ? (
            <motion.div
              initial={{ scale: 0.6, rotate: -15 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 450, damping: 20 }}
            >
              <Mic className={`${iconCls} text-white drop-shadow`} />
            </motion.div>
          ) : (
            <Sparkles className={`${iconCls} text-white drop-shadow`} />
          )}
          <span className="absolute top-2.5 left-3 w-3 h-1.5 rounded-full bg-white/50 rotate-[-28deg] blur-[1px]" />
        </motion.div>
      </motion.button>

      {/* Subtle micro-hint pill underneath the large orb */}
      {size === 'lg' && onClick && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10.5px] font-medium border transition-colors ${
            listening
              ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
              : 'border-blue-200/70 bg-white/70 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400'
          }`}
        >
          {listening ? (
            <>
              <VoiceWaveform />
              <span>Listening… tap orb to stop</span>
            </>
          ) : (
            <>
              <Mic className="w-3 h-3 text-blue-500 dark:text-sky-400" />
              <span>Tap Genie to speak your order</span>
            </>
          )}
        </motion.div>
      )}
    </div>
  );
};

/**
 * Animated live voice waveform bars (shown while Web Speech API mic is active).
 */
export const VoiceWaveform: React.FC = () => (
  <span className="inline-flex items-center gap-[2.5px] h-4 px-1" aria-hidden="true">
    {[0, 0.14, 0.28, 0.1, 0.22].map((delay, i) => (
      <span
        key={i}
        className="voice-bar w-[2.5px] h-3.5 rounded-full bg-blue-600 dark:bg-sky-400"
        style={{ animationDelay: `${delay}s` }}
      />
    ))}
  </span>
);
