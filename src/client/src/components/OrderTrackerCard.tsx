import React from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, MapPin, Package, XCircle } from 'lucide-react';
import { ACTIVE_LIFECYCLE, type OrderDTO } from '../../../shared/types';

interface Props {
  order: OrderDTO;
  onCancel?: (orderId: string) => void;
  compact?: boolean;
}

const STAGE_LABELS: Record<string, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const STAGE_PCT: Record<string, number> = {
  PLACED: 14,
  ACCEPTED: 38,
  PREPARING: 64,
  OUT_FOR_DELIVERY: 88,
  DELIVERED: 100,
};

function getMicroCopy(order: OrderDTO): string {
  switch (order.status) {
    case 'PLACED':
      return `Sending your order to ${order.restaurant_name}…`;
    case 'ACCEPTED':
      return `${order.restaurant_name} accepted your order!`;
    case 'PREPARING':
      return 'Chef is freshly preparing your dishes…';
    case 'OUT_FOR_DELIVERY':
      return 'Rider is on the way to your doorstep!';
    case 'DELIVERED':
      return 'Delivered fresh — enjoy your meal!';
    case 'CANCELLED':
      return 'Order was cancelled.';
    default:
      return '';
  }
}

export const OrderTrackerCard: React.FC<Props> = ({ order, onCancel, compact }) => {
  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const isLive = !isCancelled && !isDelivered;
  const currentIdx = ACTIVE_LIFECYCLE.indexOf(order.status);
  const progressPct = STAGE_PCT[order.status] ?? 0;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
      className={`rounded-2xl border shadow-sm transition-colors ${
        isCancelled
          ? 'border-rose-200 bg-rose-50/70 dark:border-rose-500/25 dark:bg-rose-500/[0.04]'
          : isDelivered
          ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/25 dark:bg-emerald-500/[0.05]'
          : 'border-orange-200 bg-gradient-to-br from-orange-50 via-white to-amber-50/40 dark:border-orange-500/25 dark:from-orange-500/[0.09] dark:via-[#151821] dark:to-transparent'
      } ${compact ? 'p-3.5' : 'p-4'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {isLive ? (
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500" />
              </span>
            ) : (
              <Package className="w-4 h-4 text-orange-500 dark:text-orange-400 shrink-0" />
            )}
            <span className="font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-200">{order.id}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                isCancelled
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                  : isDelivered
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
              }`}
            >
              {STAGE_LABELS[order.status] ?? order.status}
            </span>
          </div>
          <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white truncate">
            {order.restaurant_name}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{getMicroCopy(order)}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-sm font-bold text-zinc-900 dark:text-white tabular-nums">₹{order.total}</div>
          {isLive && (
            <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 dark:text-orange-300 tabular-nums">
              <Clock className="w-3 h-3" />
              {order.remaining_eta_minutes} min
            </div>
          )}
        </div>
      </div>

      {/* Smooth Blinkit/Uber-style progress bar */}
      {!isCancelled ? (
        <div className="mt-3">
          <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ease-out ${
                isDelivered
                  ? 'bg-emerald-500'
                  : 'bg-gradient-to-r from-orange-500 to-amber-400'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            {ACTIVE_LIFECYCLE.map((stage, idx) => {
              const done = idx <= currentIdx;
              return (
                <span
                  key={stage}
                  className={`text-[9.5px] font-medium truncate ${
                    idx === currentIdx
                      ? isDelivered
                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                        : 'text-orange-600 dark:text-orange-300 font-semibold'
                      : done
                      ? 'text-zinc-600 dark:text-zinc-400'
                      : 'text-zinc-400 dark:text-zinc-600'
                  }`}
                >
                  {idx < currentIdx && <Check className="w-2.5 h-2.5 inline mr-0.5" />}
                  {STAGE_LABELS[stage]}
                </span>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-300">
          <XCircle className="w-3.5 h-3.5" />
          Order was cancelled
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 border-t border-zinc-200/80 dark:border-white/8 pt-2.5">
        <div className="truncate">
          {order.items.map((i) => `${i.quantity}× ${i.dish_name}`).join(', ')}
        </div>
        {order.can_cancel && onCancel && (
          <button
            type="button"
            onClick={() => onCancel(order.id)}
            className="shrink-0 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 transition"
          >
            Cancel
          </button>
        )}
      </div>

      {!compact && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-500">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{order.delivery_address}</span>
        </div>
      )}
    </motion.div>
  );
};
