import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShieldCheck } from 'lucide-react';
import type { OrderDTO, OrderPreviewDTO } from '../../../shared/types';
import { api } from '../api';
import { fireOrderConfetti } from '../utils/celebrate';
import { FssaiMark } from './FoodBadges';

interface Props {
  preview: OrderPreviewDTO;
  onPlaced: (order: OrderDTO) => void;
  onToast?: (text: string, kind?: 'info' | 'warn') => void;
}

/**
 * Claude / Perplexity-style actionable inline Order Preview card inside Genie chat.
 * Lets the user confirm with 1 click (or 2nd explicit checkbox above ₹2,000) without retyping "yes".
 */
export const InlineOrderPreviewCard: React.FC<Props> = ({ preview, onPlaced, onToast }) => {
  const [highValueAck, setHighValueAck] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<OrderDTO | null>(null);
  const [error, setError] = useState('');

  const handleConfirm = async () => {
    setError('');
    setPlacing(true);
    try {
      const order = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_high_value_ack ? highValueAck : undefined
      );
      setPlacedOrder(order);
      onPlaced(order);
      fireOrderConfetti();
      onToast?.(`Order ${order.id} placed! Tracking live.`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place order. Try generating a fresh preview.');
    } finally {
      setPlacing(false);
    }
  };

  if (placedOrder) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
        className="mt-2.5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50/60 to-emerald-50 dark:border-emerald-500/30 dark:from-emerald-500/15 dark:to-teal-500/10 p-3.5 flex items-center justify-between gap-3 shadow-sm"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <motion.div
            initial={{ scale: 0, rotate: -25 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18, delay: 0.08 }}
          >
            <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </motion.div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
              Order {placedOrder.id} Placed!
            </div>
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300/80 truncate">
              {placedOrder.restaurant_name} · Tracking live above
            </div>
          </div>
        </div>
        <span className="text-sm font-bold text-emerald-900 dark:text-emerald-200 tabular-nums shrink-0">
          ₹{placedOrder.total}
        </span>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
      className="mt-2.5 max-w-lg rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50/80 via-white to-amber-50/40 dark:border-orange-500/30 dark:from-[#191d28] dark:via-[#151821] dark:to-[#191815] p-4 shadow-md shadow-orange-500/5"
    >
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-orange-600 dark:text-orange-400">
            Verified Order Preview
          </div>
          <div className="text-sm font-bold text-zinc-900 dark:text-white truncate">
            {preview.restaurant_name}
          </div>
        </div>
        <span className="rounded-md bg-zinc-100 border border-zinc-200 dark:bg-white/8 dark:border-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-300 shrink-0">
          {preview.confirmation_id}
        </span>
      </div>

      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/80 dark:border-emerald-500/20 dark:bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5 mb-2.5">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>{preview.safety_summary}</span>
      </div>

      <div className="space-y-1.5 text-xs border-t border-zinc-200/70 dark:border-white/8 pt-2.5 mb-2.5">
        {preview.items.map((i) => (
          <div key={i.dish_id} className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-zinc-800 dark:text-zinc-200">
              <FssaiMark type={i.veg_type} />
              <span className="truncate">
                {i.quantity}× {i.dish_name}
              </span>
            </div>
            <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums shrink-0">
              ₹{i.line_total}
            </span>
          </div>
        ))}
        <div className="flex justify-between text-[11px] text-zinc-500 pt-1">
          <span>Delivery {preview.delivery_fee === 0 ? '(FREE)' : ''} · GST 5%</span>
          <span className="tabular-nums">
            {preview.delivery_fee === 0 ? 'FREE' : `₹${preview.delivery_fee}`} + ₹{preview.taxes}
          </span>
        </div>
        <div className="flex justify-between text-sm font-bold text-zinc-900 dark:text-white border-t border-zinc-200/80 dark:border-white/10 pt-2">
          <span>Total</span>
          <span className="tabular-nums">₹{preview.total}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-zinc-500 mb-3">
        <span className="inline-flex items-center gap-1">
          <Clock className="w-3 h-3 text-orange-500" />
          ETA ~{preview.estimated_eta_minutes} min
        </span>
        <span className="inline-flex items-center gap-1 truncate max-w-full">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{preview.delivery_address}</span>
        </span>
      </div>

      {preview.requires_high_value_ack && (
        <label className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 p-2.5 text-[11px] cursor-pointer">
          <input
            type="checkbox"
            checked={highValueAck}
            onChange={(e) => setHighValueAck(e.target.checked)}
            className="mt-0.5 accent-amber-500"
          />
          <span className="flex items-start gap-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              High-value order (&gt; ₹2,000). I confirm placing <strong>₹{preview.total}</strong>.
            </span>
          </span>
        </label>
      )}

      {error && (
        <div className="mb-2.5 rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <motion.button
        type="button"
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.97 }}
        disabled={placing || (preview.requires_high_value_ack && !highValueAck)}
        onClick={handleConfirm}
        className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-xs font-bold text-white hover:brightness-105 transition shadow-md shadow-orange-500/20 disabled:opacity-40 tabular-nums"
      >
        {placing ? 'Placing order…' : `Confirm & Place Order · ₹${preview.total}`}
      </motion.button>
    </motion.div>
  );
};
