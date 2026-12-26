import React from 'react';
import { Flame } from 'lucide-react';

/**
 * Authentic Indian FSSAI-style Veg / Egg / Non-Veg mark
 * (colored circle inside a crisp rounded square border).
 */
export const FssaiMark: React.FC<{ type: string; size?: 'sm' | 'md' }> = ({ type, size = 'sm' }) => {
  const isVeg = type === 'veg';
  const isEgg = type === 'egg';
  const outer = size === 'sm' ? 'w-3.5 h-3.5 rounded-[3px]' : 'w-4 h-4 rounded-[4px]';
  const dot = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';

  const borderColor = isVeg
    ? 'border-emerald-600 dark:border-emerald-400'
    : isEgg
    ? 'border-amber-500 dark:border-amber-400'
    : 'border-rose-600 dark:border-rose-400';

  const dotColor = isVeg
    ? 'bg-emerald-600 dark:bg-emerald-400'
    : isEgg
    ? 'bg-amber-500 dark:bg-amber-400'
    : 'bg-rose-600 dark:bg-rose-400';

  const label = isVeg ? 'Vegetarian' : isEgg ? 'Contains Egg' : 'Non-Vegetarian';

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center border-[1.5px] ${outer} ${borderColor} shrink-0 bg-white dark:bg-transparent`}
    >
      <span className={`rounded-full ${dot} ${dotColor}`} />
    </span>
  );
};

/**
 * Compact 5-pip spice meter (Swiggy/Zomato style).
 */
export const SpicePips: React.FC<{ level: number }> = ({ level }) => {
  const clamped = Math.max(0, Math.min(5, Math.round(level)));
  const label = clamped === 0 ? 'Mild / Sweet (0/5)' : `Spice ${clamped}/5`;

  return (
    <span className="inline-flex items-center gap-0.5" title={label} aria-label={label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Flame
          key={i}
          className={`w-2.5 h-2.5 ${
            i <= clamped
              ? clamped >= 4
                ? 'text-rose-500 fill-rose-500'
                : 'text-orange-500 fill-orange-500'
              : 'text-zinc-300 dark:text-zinc-700'
          }`}
        />
      ))}
    </span>
  );
};

/**
 * Splitwise-style deterministic colored avatar initials for Group Orders.
 */
const AVATAR_COLORS = [
  'bg-orange-500 text-white',
  'bg-emerald-600 text-white',
  'bg-sky-600 text-white',
  'bg-violet-600 text-white',
  'bg-rose-500 text-white',
  'bg-amber-500 text-white',
  'bg-teal-600 text-white',
  'bg-indigo-600 text-white',
];

export const FriendAvatar: React.FC<{ name: string; size?: 'sm' | 'md' }> = ({ name, size = 'sm' }) => {
  const trimmed = name.trim() || '?';
  let hash = 0;
  for (let i = 0; i < trimmed.length; i++) {
    hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0;
  }
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length];
  const parts = trimmed.split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : trimmed.slice(0, 1).toUpperCase();
  const dims = size === 'sm' ? 'w-6 h-6 text-[10px]' : 'w-7 h-7 text-[11px]';

  return (
    <span
      title={trimmed}
      className={`inline-flex items-center justify-center rounded-full font-bold shrink-0 shadow-sm ${dims} ${color}`}
    >
      {initials}
    </span>
  );
};

/**
 * Linear/Stripe-style shimmer skeleton cards.
 */
export const SkeletonGrid: React.FC<{ count?: number; cols?: 1 | 2 }> = ({ count = 6, cols = 2 }) => (
  <div className={`grid grid-cols-1 ${cols === 2 ? 'sm:grid-cols-2' : ''} gap-3`}>
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-2xl border border-zinc-200/80 dark:border-white/8 bg-white dark:bg-[#171a23] p-4 space-y-2.5"
      >
        <div className="flex justify-between gap-3">
          <div className="h-4 w-2/3 rounded-md skeleton-shimmer" />
          <div className="h-4 w-12 rounded-full skeleton-shimmer" />
        </div>
        <div className="h-3 w-1/2 rounded-md skeleton-shimmer" />
        <div className="h-3 w-full rounded-md skeleton-shimmer" />
        <div className="flex justify-between pt-1">
          <div className="h-3 w-20 rounded-md skeleton-shimmer" />
          <div className="h-3 w-16 rounded-md skeleton-shimmer" />
        </div>
      </div>
    ))}
  </div>
);
