import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Clock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Users,
  X,
} from 'lucide-react';
import type { CartDTO, DishDTO, RestaurantDTO, UserProfile } from '../../../shared/types';
import { api } from '../api';
import { FssaiMark, SkeletonGrid, SpicePips } from './FoodBadges';

const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

interface Props {
  user: UserProfile;
  onClose: () => void;
  onCartUpdated: (cart: CartDTO) => void;
  onStartGroupOrder: (restaurantId: string, restaurantName: string) => void;
  onToast: (text: string, kind?: 'info' | 'warn') => void;
}

export const BrowseMenuModal: React.FC<Props> = ({
  user,
  onClose,
  onCartUpdated,
  onStartGroupOrder,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Array<RestaurantDTO & { matching_dishes: DishDTO[] }>>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantDTO | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getRestaurants({
        query: query.trim() || undefined,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        veg_only: vegOnly || undefined,
        jain_only: jainOnly || undefined,
        limit: 30,
      })
      .then((res) => setRestaurants(res.restaurants))
      .catch(() => setRestaurants([]))
      .finally(() => setLoading(false));
  }, [query, cuisine, vegOnly, jainOnly]);

  const openMenu = async (restId: string) => {
    setLoading(true);
    try {
      const res = await api.getMenu(restId);
      setSelectedRest(res.restaurant);
      setMenuDishes(res.dishes);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load menu', 'warn');
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async (dish: DishDTO) => {
    setAddingId(dish.id);
    try {
      const updated = await api.addToCart(dish.id, 1, false);
      onCartUpdated(updated);
      onToast(`Added ${dish.name} to cart`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add item';
      onToast(msg, 'warn');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-sm p-3 sm:p-6"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        className="w-full max-w-4xl h-[86vh] flex flex-col rounded-3xl border border-zinc-200 bg-[#f8f7f4] dark:border-white/10 dark:bg-[#111319] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200 bg-white dark:border-white/8 dark:bg-[#151821]">
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedRest && (
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-600 dark:text-zinc-300"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white truncate">
                {selectedRest ? selectedRest.name : `Explore Restaurants in ${user.city}`}
              </h2>
              <p className="text-[11px] text-zinc-500 truncate">
                {selectedRest
                  ? `${selectedRest.cuisine} · ${selectedRest.open_hours} · ${selectedRest.distance_km} km away`
                  : `Auto-checked against ${user.diet} diet${
                      user.allergens.length ? ` & no ${user.allergens.join(', ')}` : ''
                    }`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedRest && selectedRest.is_open && (
              <button
                type="button"
                onClick={() => onStartGroupOrder(selectedRest.id, selectedRest.name)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 hover:bg-orange-400 px-3 py-1.5 text-xs font-semibold text-white transition"
              >
                <Users className="w-3.5 h-3.5" />
                Group Order
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters (list view) */}
        {!selectedRest && (
          <div className="shrink-0 px-5 py-3 border-b border-zinc-200/80 bg-white/80 dark:border-white/8 dark:bg-[#13161e] space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search restaurant, dish, or ID (e.g. R001, Dosa)..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-orange-500 focus:bg-white dark:border-white/10 dark:bg-black/30 dark:text-white dark:focus:bg-black/40 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setVegOnly((v) => !v)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium border transition ${
                  vegOnly
                    ? 'bg-emerald-100 border-emerald-300 text-emerald-800 dark:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-200'
                    : 'bg-white border-zinc-200 text-zinc-600 dark:bg-white/[0.03] dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                Veg only
              </button>
              <button
                type="button"
                onClick={() => setJainOnly((v) => !v)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium border transition ${
                  jainOnly
                    ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                    : 'bg-white border-zinc-200 text-zinc-600 dark:bg-white/[0.03] dark:border-white/10 dark:text-zinc-400'
                }`}
              >
                Jain-friendly
              </button>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {CUISINES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCuisine(c)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium border transition ${
                    cuisine === c
                      ? 'bg-zinc-900 border-zinc-900 text-white dark:bg-orange-500 dark:border-orange-500'
                      : 'bg-white border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:bg-white/[0.03] dark:border-white/10 dark:text-zinc-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <SkeletonGrid count={6} cols={2} />
          ) : !selectedRest ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {restaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => openMenu(r.id)}
                  className="text-left rounded-2xl border border-zinc-200 bg-white hover:border-orange-300 hover:shadow-md dark:border-white/8 dark:bg-[#171a23] dark:hover:border-orange-500/40 p-4 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-zinc-900 dark:text-white">{r.name}</span>
                        <span className="font-mono text-[10px] text-zinc-400">{r.id}</span>
                      </div>
                      <div className="text-xs text-zinc-500 mt-0.5">
                        {r.cuisine} · ₹{r.avg_price ?? 250} avg
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        {r.rating}
                      </span>
                      {!r.is_open && (
                        <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-2 py-0.5 text-[10px] font-semibold">
                          CLOSED
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2">{r.description}</p>

                  <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {r.min_eta_minutes ? `${r.min_eta_minutes}m` : `${r.travel_minutes}m+`} · {r.distance_km} km
                    </span>
                    <div className="flex items-center gap-1.5">
                      {r.security_notice && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-2 py-0.5 text-[10px] font-semibold">
                          <ShieldAlert className="w-3 h-3" />
                          Sanitized
                        </span>
                      )}
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {r.safe_dish_count ?? 0} safe
                      </span>
                    </div>
                  </div>
                </button>
              ))}
              {restaurants.length === 0 && (
                <div className="col-span-full text-center text-sm text-zinc-500 py-14">
                  No restaurants matched your filters.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {selectedRest.security_notice && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 px-3.5 py-2.5 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{selectedRest.security_notice}</span>
                </div>
              )}
              {!selectedRest.is_open && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200 px-3.5 py-2.5 text-xs font-medium">
                  This restaurant is currently closed — ordering is hard-blocked by the backend.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {menuDishes.map((d) => {
                  const safe = d.safe_for_user !== false;
                  return (
                    <div
                      key={d.id}
                      className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2 ${
                        safe
                          ? 'border-zinc-200 bg-white dark:border-white/8 dark:bg-[#171a23]'
                          : 'border-rose-200 bg-rose-50/50 opacity-80 dark:border-rose-500/25 dark:bg-rose-500/[0.04]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FssaiMark type={d.veg_type} />
                            <span className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                              {d.name}
                            </span>
                          </div>
                          <span className="text-sm font-bold text-zinc-900 dark:text-white shrink-0 tabular-nums">
                            ₹{d.price}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500">
                          <span className="font-mono">{d.id}</span>
                          <span className="tabular-nums">· {d.eta_minutes}m</span>
                          <SpicePips level={d.spice_level} />
                          {d.jain_friendly && (
                            <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1.5 py-0.5 font-semibold">
                              Jain
                            </span>
                          )}
                          {d.allergens.length > 0 && (
                            <span className="rounded bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300 px-1.5 py-0.5">
                              {d.allergens.join(', ')}
                            </span>
                          )}
                        </div>
                        {!safe && d.blocked_reasons && d.blocked_reasons.length > 0 && (
                          <div className="mt-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                            ⛔ {d.blocked_reasons.join(' ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        {safe ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                            <ShieldCheck className="w-3 h-3" /> Safe for you
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                            Blocked by guardrail
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={addingId === d.id}
                          onClick={() => handleAdd(d)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                            safe && selectedRest.is_open
                              ? 'bg-orange-500 hover:bg-orange-400 text-white'
                              : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700 dark:bg-white/10 dark:text-zinc-300'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {addingId === d.id ? '...' : 'Add'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
