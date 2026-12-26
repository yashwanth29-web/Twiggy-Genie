import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Plus, ShoppingBag, Trash2, Users, X } from 'lucide-react';
import type { CartDTO, DishDTO, UserProfile } from '../../../shared/types';
import { api, type GroupOrderDTO } from '../api';
import { FriendAvatar, FssaiMark, SkeletonGrid, SpicePips } from './FoodBadges';

interface Props {
  code: string;
  user: UserProfile | null;
  onClose: () => void;
  onImported?: (cart: CartDTO, skippedCount: number) => void;
  onToast?: (text: string, kind?: 'info' | 'warn') => void;
}

export const GroupOrderModal: React.FC<Props> = ({ code, user, onClose, onImported, onToast }) => {
  const [group, setGroup] = useState<GroupOrderDTO | null>(null);
  const [menu, setMenu] = useState<DishDTO[]>([]);
  const [name, setName] = useState(user?.name ?? '');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const shareUrl = `${window.location.origin}/?group=${encodeURIComponent(code)}`;

  const refresh = () => {
    api
      .getGroupOrder(code)
      .then((res) => {
        setGroup(res.group);
        setMenu(res.menu);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Group order not found'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, [code]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAdd = async (dishId: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter your name first so your friends know whose item it is!');
      return;
    }
    setError('');
    try {
      const updated = await api.addGroupOrderItem(code, {
        participant_name: trimmed,
        dish_id: dishId,
        quantity: 1,
      });
      setGroup(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item');
    }
  };

  const handleRemove = async (itemId: number) => {
    try {
      const updated = await api.removeGroupOrderItem(code, itemId);
      setGroup(updated);
    } catch {
      // ignore
    }
  };

  const handleImport = async () => {
    setImporting(true);
    setError('');
    try {
      const res = await api.importGroupOrder(code);
      onImported?.(res.cart, res.skipped.length);
      if (res.skipped.length > 0) {
        onToast?.(
          `Imported ${res.imported_count} item(s). ${res.skipped.length} skipped by your diet/allergen guardrails.`,
          'warn'
        );
      } else {
        onToast?.(`Imported ${res.imported_count} group item(s) into your cart!`, 'info');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Only the host can import this group order.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 dark:bg-black/75 backdrop-blur-sm p-3 sm:p-6"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="w-full max-w-4xl h-[86vh] flex flex-col rounded-3xl border border-zinc-200 bg-[#f8f7f4] dark:border-white/10 dark:bg-[#111319] shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 bg-white dark:border-white/8 dark:bg-[#151821]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white truncate">
                {group?.title ?? `Group Order ${code}`}
              </h2>
              <p className="text-[11px] text-zinc-500 truncate">
                {group ? `${group.restaurant_name} · Code ${group.code}` : 'Loading...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Link copied!' : 'Share Link'}
            </button>
            <button type="button" onClick={onClose} className="p-1.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex-1 overflow-y-auto p-5">
            <SkeletonGrid count={6} cols={2} />
          </div>
        ) : error && !group ? (
          <div className="flex-1 flex items-center justify-center text-sm text-rose-500 p-6">{error}</div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
            {/* Left: Menu */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name (e.g. Priya, Rahul)..."
                  className="flex-1 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs text-zinc-900 dark:border-white/10 dark:bg-black/30 dark:text-white focus:border-orange-500 focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {menu.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-zinc-200 bg-white dark:border-white/8 dark:bg-[#171a23] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <FssaiMark type={d.veg_type} />
                        <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">{d.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mt-1">
                        <span className="font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">₹{d.price}</span>
                        <SpicePips level={d.spice_level} />
                        {d.allergens.length > 0 && (
                          <span className="truncate">· {d.allergens.join(', ')}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAdd(d.id)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-orange-500 hover:bg-orange-400 px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Shared Cart Summary */}
            <div className="w-full md:w-80 shrink-0 border-t md:border-t-0 md:border-l border-zinc-200 bg-white dark:border-white/8 dark:bg-[#151821] flex flex-col p-4">
              <div className="text-xs font-bold text-zinc-900 dark:text-white mb-2 flex items-center justify-between">
                <span>Shared Cart ({group?.total_items ?? 0})</span>
                <span className="text-orange-600 dark:text-orange-400">₹{group?.subtotal ?? 0}</span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 mb-3">
                {group?.items.length === 0 ? (
                  <div className="text-center text-xs text-zinc-500 py-10">
                    Share the link — friends can add items live without signing up!
                  </div>
                ) : (
                  group?.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/8 dark:bg-white/[0.03] px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FriendAvatar name={item.participant_name} />
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-900 dark:text-white truncate">
                            {item.quantity}× {item.dish_name}
                          </div>
                          <div className="text-[10px] text-zinc-500 tabular-nums">
                            {item.participant_name} · ₹{item.line_total}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        className="text-zinc-400 hover:text-rose-500 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {group && group.participant_totals.length > 0 && (
                <div className="border-t border-zinc-200 dark:border-white/8 pt-2.5 mb-3 space-y-1.5 text-[11px]">
                  <div className="uppercase tracking-wider text-[10px] text-zinc-500 font-semibold">Split by friend</div>
                  {group.participant_totals.map((p) => (
                    <div key={p.participant_name} className="flex items-center justify-between text-zinc-700 dark:text-zinc-300">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <FriendAvatar name={p.participant_name} size="sm" />
                        <span className="truncate font-medium">{p.participant_name}</span>
                      </span>
                      <span className="font-semibold tabular-nums">₹{p.total}</span>
                    </div>
                  ))}
                </div>
              )}

              {user ? (
                <button
                  type="button"
                  disabled={importing || !group || group.items.length === 0}
                  onClick={handleImport}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-40"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {importing ? 'Importing...' : `Load into My Cart (₹${group?.subtotal ?? 0})`}
                </button>
              ) : (
                <div className="text-[11px] text-center text-zinc-500">
                  Items sync live to the host’s checkout!
                </div>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
