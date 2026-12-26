import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

/**
 * Apple-Intelligence-inspired breathing AI core orb with orbiting specular rings.
 */
export const GenieOrb: React.FC<{ size?: 'sm' | 'lg' }> = ({ size = 'lg' }) => {
  const outer = size === 'lg' ? 'w-24 h-24' : 'w-11 h-11';
  const inner = size === 'lg' ? 'w-[74px] h-[74px]' : 'w-9 h-9';
  const iconCls = size === 'lg' ? 'w-8 h-8' : 'w-4 h-4';

  return (
    <div className={`relative ${outer} flex items-center justify-center mx-auto select-none`}>
      {/* Soft ambient glow */}
      <motion.div
        animate={{ scale: [1, 1.18, 1], opacity: [0.45, 0.72, 0.45] }}
        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute inset-0 rounded-full bg-gradient-to-tr from-blue-600/45 via-sky-400/40 to-indigo-500/40 blur-xl"
      />

      {/* Rotating conic rim */}
      <div
        className="absolute inset-0 rounded-full orb-conic p-[2.5px] opacity-90"
        style={{
          background:
            'conic-gradient(from 0deg, #2563eb, #38bdf8, #6366f1, #e0f2fe, #2563eb)',
        }}
      >
        <div className="w-full h-full rounded-full bg-white/95 dark:bg-[#080d1a]" />
      </div>

      {/* Orbiting subtle satellite dot */}
      {size === 'lg' && (
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
          className="absolute -inset-2.5 rounded-full border border-dashed border-blue-400/35"
        >
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
        </motion.div>
      )}

      {/* Core glass sphere */}
      <motion.div
        animate={{ scale: [1, 1.045, 1] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        className={`relative ${inner} rounded-full bg-gradient-to-br from-blue-600 via-blue-500 to-sky-400 flex items-center justify-center shadow-[0_10px_30px_-6px_rgba(37,99,235,0.65)]`}
      >
        <Sparkles className={`${iconCls} text-white drop-shadow`} />
        <span className="absolute top-2.5 left-3 w-3 h-1.5 rounded-full bg-white/50 rotate-[-28deg] blur-[1px]" />
      </motion.div>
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
