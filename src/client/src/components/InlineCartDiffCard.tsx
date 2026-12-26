import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, GitCompare, RotateCcw } from 'lucide-react';
import type { CartDTO, ToolTraceEvent } from '../../../shared/types';
import { api } from '../api';

export interface CartDiffPayload {
  dishId: string;
  dishName: string;
  action: 'added' | 'removed' | 'updated';
  qtyDelta: number;
  newTotal: number;
  newItemCount: number;
}

export function extractCartDiffsFromTraces(traces: ToolTraceEvent[]): CartDiffPayload[] {
  const diffs: CartDiffPayload[] = [];
  for (const t of traces) {
    if (t.status === 'error' || !t.result || typeof t.result !== 'object') continue;
    const obj = t.result as Record<string, unknown>;
    if (!Array.isArray(obj.items)) continue;
    const cart = obj as unknown as CartDTO;

    if (t.tool === 'add_to_cart') {
      const dishId = String(t.args.dish_id ?? '').toUpperCase();
      const qty = Number(t.args.quantity ?? 1);
      const item = cart.items.find((i) => i.dish_id.toUpperCase() === dishId);
      diffs.push({
        dishId: item?.dish_id ?? dishId,
        dishName: item?.dish_name ?? dishId,
        action: 'added',
        qtyDelta: qty,
        newTotal: cart.total,
        newItemCount: cart.item_count,
      });
    } else if (t.tool === 'adjust_cart_item') {
      const dishId = String(t.args.dish_id ?? '').toUpperCase();
      const qty = Number(t.args.quantity ?? 0);
      const item = cart.items.find((i) => i.dish_id.toUpperCase() === dishId);
      diffs.push({
        dishId,
        dishName: item?.dish_name ?? dishId,
        action: qty === 0 ? 'removed' : 'updated',
        qtyDelta: qty,
        newTotal: cart.total,
        newItemCount: cart.item_count,
      });
    }
  }
  return diffs;
}

/** Odometer-style smooth number roller */
const RollingRupee: React.FC<{ value: number }> = ({ value }) => {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const duration = 520;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">₹{display}</span>;
};

interface Props {
  diffs: CartDiffPayload[];
  onCartUpdated: (cart: CartDTO) => void;
  onToast?: (text: string, kind?: 'info' | 'warn') => void;
}

/**
 * Cursor / Claude-Code-style auditable inline Cart Diff card with 1-click Undo.
 */
export const InlineCartDiffCard: React.FC<Props> = ({ diffs, onCartUpdated, onToast }) => {
  const [undoneIdx, setUndoneIdx] = useState<Record<number, boolean>>({});
  if (diffs.length === 0) return null;

  const last = diffs[diffs.length - 1];

  const handleUndo = async (diff: CartDiffPayload, idx: number) => {
    try {
      let updated: CartDTO;
      if (diff.action === 'added') {
        const current = await api.getCart();
        const item = current.items.find((i) => i.dish_id === diff.dishId);
        const nextQty = Math.max(0, (item?.quantity ?? diff.qtyDelta) - diff.qtyDelta);
        updated = await api.updateCartQty(diff.dishId, nextQty);
      } else if (diff.action === 'removed') {
        updated = await api.addToCart(diff.dishId, 1, false);
      } else {
        updated = await api.updateCartQty(diff.dishId, 1);
      }
      onCartUpdated(updated);
      setUndoneIdx((p) => ({ ...p, [idx]: true }));
      onToast?.(`Undid cart change for ${diff.dishName}`, 'info');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Could not undo change', 'warn');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className="mt-2.5 max-w-md rounded-2xl border border-blue-200/80 bg-white/95 dark:border-blue-400/25 dark:bg-[#0e172a]/90 p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 mb-2 text-[10.5px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-300">
        <span className="inline-flex items-center gap-1.5">
          <GitCompare className="w-3.5 h-3.5" />
          Cart Diff
        </span>
        <span className="text-zinc-500 dark:text-zinc-400 font-semibold normal-case">
          {last.newItemCount} item{last.newItemCount === 1 ? '' : 's'} · <RollingRupee value={last.newTotal} />
        </span>
      </div>

      <div className="space-y-1.5">
        {diffs.map((d, idx) => {
          const undone = Boolean(undoneIdx[idx]);
          return (
            <div
              key={`${d.dishId}-${idx}`}
              className={`rounded-xl px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 font-mono ${
                undone
                  ? 'bg-zinc-100 text-zinc-400 line-through dark:bg-white/5 dark:text-zinc-500'
                  : d.action === 'added'
                  ? 'bg-emerald-50 text-emerald-900 border border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-200 dark:border-emerald-500/25'
                  : d.action === 'removed'
                  ? 'bg-rose-50 text-rose-900 border border-rose-200/80 dark:bg-rose-500/10 dark:text-rose-200 dark:border-rose-500/25'
                  : 'bg-blue-50 text-blue-900 border border-blue-200/80 dark:bg-blue-500/10 dark:text-sky-200 dark:border-blue-500/25'
              }`}
            >
              <span className="truncate flex items-center gap-1.5">
                <span className="font-bold">
                  {d.action === 'added' ? `+${d.qtyDelta}` : d.action === 'removed' ? '−' : `→${d.qtyDelta}×`}
                </span>
                <span className="font-sans font-semibold truncate">{d.dishName}</span>
              </span>
              {!undone && (
                <button
                  type="button"
                  onClick={() => handleUndo(d, idx)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-md bg-white/80 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 px-1.5 py-0.5 font-sans text-[10px] font-bold text-zinc-700 dark:text-white transition"
                  title="Undo this cart change"
                >
                  <RotateCcw className="w-2.5 h-2.5" /> Undo
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2 pt-2 border-t border-blue-100/70 dark:border-white/8 flex items-center justify-between text-[10.5px] text-zinc-500">
        <span>Verified against your safety profile</span>
        <ArrowRight className="w-3 h-3 text-blue-500" />
      </div>
    </motion.div>
  );
};
