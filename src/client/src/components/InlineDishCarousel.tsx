import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, Plus, ShieldAlert } from 'lucide-react';
import type { CartDTO, DishDTO, ToolTraceEvent } from '../../../shared/types';
import { api } from '../api';
import { FssaiMark, SpicePips } from './FoodBadges';

export interface CarouselDish extends DishDTO {
  restaurant_name: string;
  restaurant_open: boolean;
  sanitized?: boolean;
}

export function extractDishesFromTraces(traces: ToolTraceEvent[]): CarouselDish[] {
  const seen = new Set<string>();
  const out: CarouselDish[] = [];

  for (const t of traces) {
    if (!t.result || typeof t.result !== 'object' || t.status === 'error') continue;
    const obj = t.result as Record<string, unknown>;

    if (t.tool === 'search_restaurants' && Array.isArray(obj.restaurants)) {
      for (const r of obj.restaurants as Array<Record<string, unknown>>) {
        const restName = String(r.name ?? '');
        const isOpen = r.is_open !== false;
        const sanitized = Boolean(r.security_notice);
        const dishes = Array.isArray(r.matching_dishes) ? (r.matching_dishes as DishDTO[]) : [];
        for (const d of dishes.slice(0, 2)) {
          if (!d?.id || seen.has(d.id) || d.safe_for_user === false) continue;
          seen.add(d.id);
          out.push({ ...d, restaurant_name: restName, restaurant_open: isOpen, sanitized });
          if (out.length >= 8) return out;
        }
      }
    }

    if (t.tool === 'get_menu' && Array.isArray(obj.dishes) && obj.restaurant && typeof obj.restaurant === 'object') {
      const r = obj.restaurant as Record<string, unknown>;
      const restName = String(r.name ?? '');
      const isOpen = r.is_open !== false;
      const sanitized = Boolean(r.security_notice);
      for (const d of obj.dishes as DishDTO[]) {
        if (!d?.id || seen.has(d.id) || d.safe_for_user === false) continue;
        seen.add(d.id);
        out.push({ ...d, restaurant_name: restName, restaurant_open: isOpen, sanitized });
        if (out.length >= 8) return out;
      }
    }
  }
  return out;
}

interface Props {
  dishes: CarouselDish[];
  onCartUpdated: (cart: CartDTO) => void;
  onToast?: (text: string, kind?: 'info' | 'warn') => void;
}

export const InlineDishCarousel: React.FC<Props> = ({ dishes, onCartUpdated, onToast }) => {
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});

  if (dishes.length === 0) return null;

  const handleAdd = async (d: CarouselDish) => {
    setAddingId(d.id);
    try {
      const cart = await api.addToCart(d.id, 1, false);
      onCartUpdated(cart);
      setAddedIds((prev) => ({ ...prev, [d.id]: true }));
      onToast?.(`Added ${d.name} to cart`, 'info');
      setTimeout(() => {
        setAddedIds((prev) => {
          const next = { ...prev };
          delete next[d.id];
          return next;
        });
      }, 1800);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Could not add dish', 'warn');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="mt-2.5 -mx-1 px-1 flex gap-2.5 overflow-x-auto pb-1.5 snap-x">
      {dishes.map((d, idx) => {
        const justAdded = Boolean(addedIds[d.id]);
        return (
          <motion.div
            key={d.id}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              delay: Math.min(idx * 0.055, 0.35),
              type: 'spring',
              stiffness: 380,
              damping: 26,
            }}
            whileHover={{ y: -3 }}
            className={`snap-start w-[215px] shrink-0 rounded-2xl border p-3 flex flex-col justify-between gap-2 shadow-sm transition-shadow hover:shadow-md ${
              d.restaurant_open
                ? 'border-zinc-200/90 bg-white dark:border-white/10 dark:bg-[#171a24]'
                : 'border-rose-200 bg-rose-50/50 opacity-85 dark:border-rose-500/25 dark:bg-rose-500/[0.05]'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <FssaiMark type={d.veg_type} />
                  <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                    {d.name}
                  </span>
                </div>
                {!d.restaurant_open && (
                  <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-1.5 py-0.5 text-[9px] font-bold shrink-0">
                    CLOSED
                  </span>
                )}
              </div>

              <div className="mt-1 flex items-center gap-1 text-[10.5px] text-zinc-500 truncate">
                <span className="truncate">{d.restaurant_name}</span>
                {d.sanitized && (
                  <ShieldAlert
                    className="w-3 h-3 text-amber-500 shrink-0"
                    aria-label="Prompt injection sanitized"
                  />
                )}
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-1">
                <SpicePips level={d.spice_level} />
                {d.eta_minutes !== undefined && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-zinc-500 tabular-nums">
                    <Clock className="w-2.5 h-2.5 text-orange-500" />
                    {d.eta_minutes}m
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-100 dark:border-white/8">
              <span className="text-sm font-extrabold text-zinc-900 dark:text-white tabular-nums">
                ₹{d.price}
              </span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                disabled={addingId === d.id || !d.restaurant_open}
                onClick={() => handleAdd(d)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  justAdded
                    ? 'bg-emerald-600 text-white'
                    : d.restaurant_open
                    ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-500/20 hover:brightness-105'
                    : 'bg-zinc-200 text-zinc-500 cursor-not-allowed dark:bg-white/10 dark:text-zinc-500'
                }`}
              >
                {justAdded ? (
                  <>
                    <Check className="w-3 h-3" /> Added
                  </>
                ) : (
                  <>
                    <Plus className="w-3 h-3" /> {addingId === d.id ? '...' : 'Add'}
                  </>
                )}
              </motion.button>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
};
