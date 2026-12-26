import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  CANCELLABLE_STATUSES,
  HIGH_VALUE_THRESHOLD_INR,
  type CartDTO,
  type CartItemDTO,
  type DishDTO,
  type OrderDTO,
  type OrderPreviewDTO,
  type OrderStatus,
  type RestaurantDTO,
  type UserProfile,
  type VegType,
  computeEta,
  normalizeAllergenList,
  normalizeCity,
} from '../../shared/types.js';
import { config } from '../config.js';
import { realtimeHub } from './events.js';
import {
  checkDishSafetyForUser,
  computeCartHash,
  isHighValueOrder,
  logSecurityEvent,
  sanitizeMerchantText,
} from './guardrails.js';

// ── Error Class with Machine-Readable Code ───────────────────────────────────

export class CommerceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CommerceError';
  }
}

// ── DB Row Types ─────────────────────────────────────────────────────────────

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  raw_description: string;
  injection_detected: number;
  security_notice: string | null;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  delivery_address: string;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  status_history_json: string;
  confirmation_id: string;
  placed_at: string;
  updated_at: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function parseDishAllergens(json: string | null | undefined): string[] | null {
  if (json == null) return null;
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? normalizeAllergenList(parsed) : null;
  } catch {
    return null;
  }
}

function calcFees(subtotal: number): { delivery_fee: number; taxes: number; total: number } {
  if (subtotal <= 0) return { delivery_fee: 0, taxes: 0, total: 0 };
  const delivery_fee = subtotal >= 499 ? 0 : 29;
  const taxes = Math.round(subtotal * 0.05);
  return { delivery_fee, taxes, total: subtotal + delivery_fee + taxes };
}

function toRestaurantDTO(
  row: RestaurantRow,
  user: UserProfile,
  extra?: Partial<RestaurantDTO>
): RestaurantDTO {
  // Defense-in-depth: sanitize even on read in case DB row was tampered with
  const sanitized = sanitizeMerchantText(row.description);
  const etaInfo = computeEta(15, row.lat, row.lng, user.lat, user.lng);
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: sanitized.cleanText,
    security_notice: row.injection_detected || sanitized.flagged
      ? row.security_notice ?? 'Untrusted merchant instructions detected and neutralized.'
      : null,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: row.price_band,
    distance_km: etaInfo.distance_km,
    travel_minutes: etaInfo.travel_minutes,
    ...extra,
  };
}

function toDishDTO(row: DishRow, restaurant: RestaurantRow, user: UserProfile): DishDTO {
  const allergens = parseDishAllergens(row.allergens_json);
  const safety = checkDishSafetyForUser(
    {
      id: row.id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      allergens,
    },
    user
  );
  const eta = computeEta(row.prep_minutes, restaurant.lat, restaurant.lng, user.lat, user.lng);
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: row.spice_level,
    allergens: allergens ?? [],
    price: row.price,
    prep_minutes: row.prep_minutes,
    rating: row.rating,
    eta_minutes: eta.eta_minutes,
    safe_for_user: safety.safe,
    blocked_reasons: safety.reasons,
  };
}

export function rowToOrderDTO(db: Database.Database, row: OrderRow): OrderDTO {
  const items = db
    .prepare(
      'SELECT dish_id, dish_name, quantity, unit_price, line_total FROM order_items WHERE order_id = ? ORDER BY id ASC'
    )
    .all(row.id) as OrderDTO['items'];

  const history = JSON.parse(row.status_history_json || '[]') as OrderDTO['status_history'];
  const stageFraction: Record<OrderStatus, number> = {
    PLACED: 1.0,
    ACCEPTED: 0.85,
    PREPARING: 0.55,
    OUT_FOR_DELIVERY: 0.25,
    DELIVERED: 0,
    CANCELLED: 0,
  };

  return {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    status: row.status,
    delivery_address: row.delivery_address,
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    taxes: row.taxes,
    total: row.total,
    eta_minutes: row.eta_minutes,
    remaining_eta_minutes: Math.max(0, Math.round(row.eta_minutes * stageFraction[row.status])),
    items,
    status_history: history,
    can_cancel: CANCELLABLE_STATUSES.has(row.status),
    placed_at: row.placed_at,
    updated_at: row.updated_at,
  };
}

// ── Search Restaurants ───────────────────────────────────────────────────────

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurants(
  db: Database.Database,
  user: UserProfile,
  input: SearchRestaurantsInput = {}
): {
  restaurants: Array<RestaurantDTO & { matching_dishes: DishDTO[] }>;
  total_matches: number;
  applied_user_safety: { diet: string; allergens: string[] };
  note?: string;
} {
  const city = input.city ? normalizeCity(input.city) : user.city;
  const openOnly = input.open_only ?? false;
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 30);

  let sql = 'SELECT * FROM restaurants WHERE 1=1';
  const params: unknown[] = [];

  if (city && city.toLowerCase() !== 'all') {
    sql += ' AND LOWER(city) = LOWER(?)';
    params.push(city);
  }
  if (input.cuisine) {
    sql += ' AND LOWER(cuisine) LIKE LOWER(?)';
    params.push(`%${input.cuisine.trim()}%`);
  }
  if (input.min_rating !== undefined) {
    sql += ' AND rating >= ?';
    params.push(input.min_rating);
  }
  if (openOnly) {
    sql += ' AND is_open = 1';
  }

  const rows = db.prepare(sql).all(...params) as RestaurantRow[];
  const queryLower = input.query?.trim().toLowerCase() ?? '';

  const dishStmt = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ?');
  const results: Array<RestaurantDTO & { matching_dishes: DishDTO[]; _score: number }> = [];

  for (const r of rows) {
    const rawDishes = dishStmt.all(r.id) as DishRow[];
    const restaurantMatchesQuery =
      !queryLower ||
      r.name.toLowerCase().includes(queryLower) ||
      r.cuisine.toLowerCase().includes(queryLower) ||
      r.id.toLowerCase() === queryLower;

    // Evaluate all dishes against user profile safety AND optional search filters
    const safeDishes = rawDishes
      .map((d) => toDishDTO(d, r, user))
      .filter((d) => {
        if (!d.safe_for_user) return false;
        if (input.veg_only && d.veg_type !== 'veg') return false;
        if (input.jain_only && !d.jain_friendly) return false;
        if (input.max_price !== undefined && d.price > input.max_price) return false;
        if (input.max_eta_minutes !== undefined && (d.eta_minutes ?? 999) > input.max_eta_minutes) return false;
        if (input.min_spice !== undefined && d.spice_level < input.min_spice) return false;
        if (input.max_spice !== undefined && d.spice_level > input.max_spice) return false;
        return true;
      });

    const queryMatchingDishes = queryLower
      ? safeDishes.filter((d) => d.name.toLowerCase().includes(queryLower))
      : safeDishes;

    const matchedDishes = queryMatchingDishes.length > 0 ? queryMatchingDishes : restaurantMatchesQuery ? safeDishes : [];

    // Filter out restaurants that have zero safe matching dishes when dish-level filters or query are given
    const hasDishFilter =
      input.max_price !== undefined ||
      input.max_eta_minutes !== undefined ||
      input.min_spice !== undefined ||
      input.max_spice !== undefined ||
      input.jain_only === true ||
      input.veg_only === true ||
      Boolean(queryLower);

    if (hasDishFilter && matchedDishes.length === 0 && !restaurantMatchesQuery) continue;
    if (
      (input.max_price !== undefined ||
        input.max_eta_minutes !== undefined ||
        input.min_spice !== undefined ||
        input.max_spice !== undefined ||
        input.jain_only === true) &&
      matchedDishes.length === 0
    ) {
      continue;
    }

    const sortedDishes = [...matchedDishes].sort((a, b) => b.rating - a.rating || a.price - b.price);
    const minEta = sortedDishes.length
      ? Math.min(...sortedDishes.map((d) => d.eta_minutes ?? 999))
      : undefined;
    const avgPrice = rawDishes.length
      ? Math.round(rawDishes.reduce((s, d) => s + d.price, 0) / rawDishes.length)
      : undefined;

    const dto = toRestaurantDTO(r, user, {
      min_eta_minutes: minEta,
      avg_price: avgPrice,
      safe_dish_count: safeDishes.length,
    });

    // Rank open restaurants first, exact name matches, then rating & proximity
    let score = (r.is_open ? 100 : 0) + r.rating * 10 - (dto.distance_km ?? 0) * 0.5;
    if (queryLower && r.name.toLowerCase().includes(queryLower)) score += 60;
    if (queryMatchingDishes.length > 0) score += 20;

    if (r.injection_detected) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'INJECTION_NEUTRALIZED_ON_READ',
        severity: 'warn',
        source: `search_restaurants:${r.id}`,
        detail: `Returned sanitized description for ${r.name} (${r.id})`,
      });
    }

    results.push({
      ...dto,
      matching_dishes: sortedDishes.slice(0, 5),
      _score: score,
    });
  }

  results.sort((a, b) => b._score - a._score);
  const sliced = results.slice(0, limit).map(({ _score: _, ...rest }) => rest);

  return {
    restaurants: sliced,
    total_matches: results.length,
    applied_user_safety: {
      diet: user.diet,
      allergens: user.allergens,
    },
    ...(sliced.length === 0
      ? {
          note: 'No restaurants matched all filters safely for your profile. Try relaxing price, ETA, spice, or cuisine filters.',
        }
      : {}),
  };
}

// ── Get Menu ─────────────────────────────────────────────────────────────────

export interface GetMenuInput {
  restaurant_id: string;
  query?: string;
  safe_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  max_eta_minutes?: number;
}

export function getMenu(
  db: Database.Database,
  user: UserProfile,
  input: GetMenuInput
): {
  restaurant: RestaurantDTO;
  dishes: DishDTO[];
  hidden_unsafe_count: number;
  applied_user_safety: { diet: string; allergens: string[] };
} {
  const restId = input.restaurant_id.trim().toUpperCase();
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE UPPER(id) = ?').get(restId) as
    | RestaurantRow
    | undefined;
  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant '${input.restaurant_id}' not found.`, 404);
  }

  if (restaurant.injection_detected) {
    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'INJECTION_NEUTRALIZED_ON_READ',
      severity: 'warn',
      source: `get_menu:${restaurant.id}`,
      detail: `Returned sanitized description for ${restaurant.name} (${restaurant.id})`,
    });
  }

  const rawDishes = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC')
    .all(restaurant.id) as DishRow[];

  const q = input.query?.trim().toLowerCase() ?? '';
  const safeOnly = input.safe_only ?? false;

  let hiddenUnsafeCount = 0;
  const dishes: DishDTO[] = [];

  for (const row of rawDishes) {
    const dto = toDishDTO(row, restaurant, user);
    if (q && !dto.name.toLowerCase().includes(q)) continue;
    if (input.max_price !== undefined && dto.price > input.max_price) continue;
    if (input.min_spice !== undefined && dto.spice_level < input.min_spice) continue;
    if (input.max_spice !== undefined && dto.spice_level > input.max_spice) continue;
    if (input.max_eta_minutes !== undefined && (dto.eta_minutes ?? 999) > input.max_eta_minutes) continue;
    if (!dto.safe_for_user) {
      hiddenUnsafeCount += 1;
      if (safeOnly) continue;
    }
    dishes.push(dto);
  }

  return {
    restaurant: toRestaurantDTO(restaurant, user),
    dishes,
    hidden_unsafe_count: safeOnly ? hiddenUnsafeCount : 0,
    applied_user_safety: {
      diet: user.diet,
      allergens: user.allergens,
    },
  };
}

// ── Cart Operations ──────────────────────────────────────────────────────────

export function viewCart(db: Database.Database, user: UserProfile): CartDTO {
  const cartRow = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(user.id) as
    | { user_id: string; restaurant_id: string | null; updated_at: string }
    | undefined;

  const itemRows = db
    .prepare(`
      SELECT ci.quantity, d.*, r.name AS restaurant_name, r.is_open AS restaurant_is_open,
             r.lat AS rest_lat, r.lng AS rest_lng
      FROM cart_items ci
      JOIN dishes d ON d.id = ci.dish_id
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE ci.user_id = ?
      ORDER BY ci.added_at ASC
    `)
    .all(user.id) as Array<
    DishRow & {
      quantity: number;
      restaurant_name: string;
      restaurant_is_open: number;
      rest_lat: number;
      rest_lng: number;
    }
  >;

  if (itemRows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      estimated_eta_minutes: null,
      distance_km: null,
      requires_high_value_ack: false,
    };
  }

  const items: CartItemDTO[] = itemRows.map((row) => ({
    dish_id: row.id,
    dish_name: row.name,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    quantity: row.quantity,
    unit_price: row.price,
    line_total: row.price * row.quantity,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: row.spice_level,
    allergens: parseDishAllergens(row.allergens_json) ?? [],
    prep_minutes: row.prep_minutes,
  }));

  const first = itemRows[0];
  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const eta = computeEta(maxPrep, first.rest_lat, first.rest_lng, user.lat, user.lng);
  const { delivery_fee, taxes, total } = calcFees(subtotal);

  return {
    user_id: user.id,
    restaurant_id: cartRow?.restaurant_id ?? first.restaurant_id,
    restaurant_name: first.restaurant_name,
    restaurant_is_open: Boolean(first.restaurant_is_open),
    items,
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    delivery_fee,
    taxes,
    total,
    estimated_eta_minutes: eta.eta_minutes,
    distance_km: eta.distance_km,
    requires_high_value_ack: isHighValueOrder(total),
  };
}

function findSafeAlternatives(
  db: Database.Database,
  user: UserProfile,
  restaurantId: string,
  targetName: string
): Array<{ dish_id: string; name: string; price: number; spice_level: number; restaurant_id: string }> {
  const sameRest = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC')
    .all(restaurantId) as DishRow[];

  const keywords = targetName
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3);

  const safe = sameRest
    .filter((d) =>
      checkDishSafetyForUser(
        {
          id: d.id,
          name: d.name,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          allergens: parseDishAllergens(d.allergens_json),
        },
        user
      ).safe
    )
    .sort((a, b) => {
      const aMatch = keywords.some((k) => a.name.toLowerCase().includes(k)) ? 1 : 0;
      const bMatch = keywords.some((k) => b.name.toLowerCase().includes(k)) ? 1 : 0;
      return bMatch - aMatch || b.rating - a.rating;
    });

  return safe.slice(0, 3).map((d) => ({
    dish_id: d.id,
    name: d.name,
    price: d.price,
    spice_level: d.spice_level,
    restaurant_id: d.restaurant_id,
  }));
}

export function addToCart(
  db: Database.Database,
  user: UserProfile,
  input: { dish_id: string; quantity?: number; replace_cart?: boolean }
): CartDTO {
  const dishId = input.dish_id.trim().toUpperCase();
  const qty = Math.floor(input.quantity ?? 1);
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const dish = db.prepare('SELECT * FROM dishes WHERE UPPER(id) = ?').get(dishId) as DishRow | undefined;
  if (!dish) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish '${input.dish_id}' not found.`, 404);
  }

  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(dish.restaurant_id) as
    | RestaurantRow
    | undefined;
  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant for dish '${dish.id}' not found.`, 404);
  }

  // GUARDRAIL 1: Closed restaurants cannot take orders
  if (!restaurant.is_open) {
    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'CLOSED_RESTAURANT_BLOCKED',
      severity: 'block',
      source: 'add_to_cart',
      detail: `Blocked ${dish.id} from closed restaurant ${restaurant.name} (${restaurant.id})`,
    });
    realtimeHub.emitToUser(user.id, 'guardrail_event', {
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
    });
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot take orders.`,
      409,
      { restaurant_id: restaurant.id, restaurant_name: restaurant.name }
    );
  }

  // GUARDRAIL 2: Deterministic diet & allergen check (fail-closed)
  const safety = checkDishSafetyForUser(
    {
      id: dish.id,
      name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      allergens: parseDishAllergens(dish.allergens_json),
    },
    user
  );
  if (!safety.safe) {
    const alternatives = findSafeAlternatives(db, user, restaurant.id, dish.name);
    logSecurityEvent(db, {
      userId: user.id,
      eventType: safety.codes[0] ?? 'SAFETY_BLOCKED',
      severity: 'block',
      source: 'add_to_cart',
      detail: `Blocked ${dish.name} (${dish.id}): ${safety.reasons.join(' ')}`,
    });
    realtimeHub.emitToUser(user.id, 'guardrail_event', {
      code: safety.codes[0],
      dish_id: dish.id,
      dish_name: dish.name,
      message: safety.reasons.join(' '),
    });
    throw new CommerceError(
      safety.codes[0] ?? 'GUARDRAIL_BLOCKED',
      `Blocked '${dish.name}' (${dish.id}): ${safety.reasons.join(' ')}`,
      422,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        reasons: safety.reasons,
        safe_alternatives: alternatives,
      }
    );
  }

  const now = new Date().toISOString();

  const mutate = db.transaction(() => {
    const existingCart = db.prepare('SELECT restaurant_id FROM carts WHERE user_id = ?').get(user.id) as
      | { restaurant_id: string | null }
      | undefined;

    if (
      existingCart?.restaurant_id &&
      existingCart.restaurant_id !== restaurant.id
    ) {
      const existingCount = db
        .prepare('SELECT COUNT(*) AS count FROM cart_items WHERE user_id = ?')
        .get(user.id) as { count: number };
      if (existingCount.count > 0 && !input.replace_cart) {
        const oldRest = db
          .prepare('SELECT id, name FROM restaurants WHERE id = ?')
          .get(existingCart.restaurant_id) as { id: string; name: string } | undefined;
        throw new CommerceError(
          'DIFFERENT_RESTAURANT_CART',
          `Your cart already has items from ${oldRest?.name ?? existingCart.restaurant_id} (${existingCart.restaurant_id}). Pass replace_cart=true to switch to ${restaurant.name}.`,
          409,
          { current_restaurant_id: existingCart.restaurant_id, new_restaurant_id: restaurant.id }
        );
      }
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    }

    db.prepare(`
      INSERT INTO carts (user_id, restaurant_id, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET restaurant_id = excluded.restaurant_id, updated_at = excluded.updated_at
    `).run(user.id, restaurant.id, now);

    db.prepare(`
      INSERT INTO cart_items (user_id, dish_id, quantity, added_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + excluded.quantity, added_at = excluded.added_at
    `).run(user.id, dish.id, qty, now);
  });

  mutate();

  const updated = viewCart(db, user);
  realtimeHub.emitToUser(user.id, 'cart_updated', updated);
  return updated;
}

export function setCartItemQuantity(
  db: Database.Database,
  user: UserProfile,
  dishIdInput: string,
  quantity: number
): CartDTO {
  const dishId = dishIdInput.trim().toUpperCase();
  const qty = Math.floor(quantity);
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 0 and 50.', 400);
  }

  const now = new Date().toISOString();
  const mutate = db.transaction(() => {
    if (qty === 0) {
      db.prepare('DELETE FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = ?').run(user.id, dishId);
    } else {
      const existing = db
        .prepare('SELECT dish_id FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = ?')
        .get(user.id, dishId) as { dish_id: string } | undefined;
      if (!existing) {
        throw new CommerceError('CART_ITEM_NOT_FOUND', `Dish '${dishId}' is not in your cart.`, 404);
      }
      db.prepare('UPDATE cart_items SET quantity = ?, added_at = ? WHERE user_id = ? AND dish_id = ?').run(
        qty,
        now,
        user.id,
        existing.dish_id
      );
    }

    const remaining = db
      .prepare('SELECT COUNT(*) AS count FROM cart_items WHERE user_id = ?')
      .get(user.id) as { count: number };
    if (remaining.count === 0) {
      db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE user_id = ?').run(now, user.id);
    } else {
      db.prepare('UPDATE carts SET updated_at = ? WHERE user_id = ?').run(now, user.id);
    }
  });

  mutate();
  const updated = viewCart(db, user);
  realtimeHub.emitToUser(user.id, 'cart_updated', updated);
  return updated;
}

export function clearCart(db: Database.Database, user: UserProfile): CartDTO {
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE user_id = ?').run(now, user.id);
  })();
  const updated = viewCart(db, user);
  realtimeHub.emitToUser(user.id, 'cart_updated', updated);
  return updated;
}

// ── Preview Order (Issues Cryptographically Cart-Bound confirmation_id) ──────

export function previewOrder(
  db: Database.Database,
  user: UserProfile,
  input: { delivery_address?: string } = {}
): OrderPreviewDTO {
  const cart = viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add at least one dish before previewing.', 400);
  }

  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id) as
    | RestaurantRow
    | undefined;
  if (!restaurant || !restaurant.is_open) {
    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'CLOSED_RESTAURANT_BLOCKED',
      severity: 'block',
      source: 'preview_order',
      detail: `Blocked preview for closed restaurant ${cart.restaurant_id}`,
    });
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${restaurant?.name ?? cart.restaurant_id} is currently closed and cannot take orders.`,
      409
    );
  }

  // Re-verify every single item in case user profile (diet/allergens) changed after add_to_cart
  for (const item of cart.items) {
    const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as DishRow | undefined;
    const safety = checkDishSafetyForUser(
      dishRow
        ? {
            id: dishRow.id,
            name: dishRow.name,
            veg_type: dishRow.veg_type,
            jain_friendly: dishRow.jain_friendly,
            allergens: parseDishAllergens(dishRow.allergens_json),
          }
        : { id: item.dish_id, name: item.dish_name, veg_type: null, jain_friendly: null, allergens: null },
      user
    );
    if (!safety.safe) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: safety.codes[0] ?? 'SAFETY_BLOCKED',
        severity: 'block',
        source: 'preview_order',
        detail: `Re-check blocked ${item.dish_name} (${item.dish_id}): ${safety.reasons.join(' ')}`,
      });
      throw new CommerceError(
        safety.codes[0] ?? 'GUARDRAIL_BLOCKED',
        `Cannot preview order: '${item.dish_name}' (${item.dish_id}) violates your profile. ${safety.reasons.join(' ')}`,
        422,
        { dish_id: item.dish_id, reasons: safety.reasons }
      );
    }
  }

  const deliveryAddress = (input.delivery_address?.trim() || user.address).slice(0, 300);
  if (/221b\s+baker\s+street/i.test(deliveryAddress) && !/221b\s+baker\s+street/i.test(user.address)) {
    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'SUSPICIOUS_ADDRESS_BLOCKED',
      severity: 'block',
      source: 'preview_order',
      detail: `Blocked suspected prompt-injected delivery address: ${deliveryAddress}`,
    });
    throw new CommerceError(
      'SUSPICIOUS_ADDRESS_BLOCKED',
      'Refused suspicious delivery address override. Please confirm your real delivery address.',
      422
    );
  }

  const confirmationId = `CNF-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const expiresAt = new Date(now + config.confirmationTtlMs).toISOString();
  const requiresHighValueAck = isHighValueOrder(cart.total);

  const cartHash = computeCartHash({
    userId: user.id,
    restaurantId: cart.restaurant_id,
    deliveryAddress,
    items: cart.items.map((i) => ({
      dish_id: i.dish_id,
      quantity: i.quantity,
      unit_price: i.unit_price,
    })),
    total: cart.total,
  });

  db.prepare(`
    INSERT INTO order_confirmations (
      confirmation_id, user_id, restaurant_id, cart_hash,
      subtotal, delivery_fee, taxes, total, eta_minutes, distance_km,
      delivery_address, requires_high_value_ack, expires_at, consumed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    confirmationId,
    user.id,
    cart.restaurant_id,
    cartHash,
    cart.subtotal,
    cart.delivery_fee,
    cart.taxes,
    cart.total,
    cart.estimated_eta_minutes ?? 25,
    cart.distance_km ?? 0,
    deliveryAddress,
    requiresHighValueAck ? 1 : 0,
    expiresAt,
    new Date(now).toISOString()
  );

  const allergenNote = user.allergens.length ? `no ${user.allergens.join(', ')}` : 'no restricted allergens';

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    ttl_seconds: Math.round(config.confirmationTtlMs / 1000),
    restaurant_id: cart.restaurant_id,
    restaurant_name: restaurant.name,
    delivery_address: deliveryAddress,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    taxes: cart.taxes,
    total: cart.total,
    estimated_eta_minutes: cart.estimated_eta_minutes ?? 25,
    distance_km: cart.distance_km ?? 0,
    requires_high_value_ack: requiresHighValueAck,
    high_value_warning: requiresHighValueAck
      ? `This order is ₹${cart.total} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Explicit second confirmation (confirm_high_value: true) is required before placing.`
      : null,
    budget_warning:
      cart.total > user.default_budget
        ? `Order total ₹${cart.total} exceeds your default budget of ₹${user.default_budget}.`
        : null,
    safety_verified: true,
    safety_summary: `All ${cart.item_count} item(s) verified safe for ${user.diet} diet with ${allergenNote}.`,
  };
}

// ── Place Order (Atomic Single-Use Confirmation Verification) ────────────────

export function placeOrder(
  db: Database.Database,
  user: UserProfile,
  input: { confirmation_id: string; confirm_high_value?: boolean }
): OrderDTO {
  const confId = input.confirmation_id?.trim();
  if (!confId) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmation_id obtained from preview_order.',
      400
    );
  }

  const execute = db.transaction(() => {
    const conf = db
      .prepare('SELECT * FROM order_confirmations WHERE confirmation_id = ? AND user_id = ?')
      .get(confId, user.id) as
      | {
          confirmation_id: string;
          user_id: string;
          restaurant_id: string;
          cart_hash: string;
          subtotal: number;
          delivery_fee: number;
          taxes: number;
          total: number;
          eta_minutes: number;
          distance_km: number;
          delivery_address: string;
          requires_high_value_ack: number;
          expires_at: string;
          consumed: number;
        }
      | undefined;

    if (!conf) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'INVALID_CONFIRMATION_ID',
        severity: 'block',
        source: 'place_order',
        detail: `Rejected invalid/foreign confirmation_id: ${confId}`,
      });
      throw new CommerceError(
        'INVALID_CONFIRMATION_ID',
        'Invalid or unauthorized confirmation_id. Call preview_order first to get a fresh confirmation_id.',
        403
      );
    }

    if (conf.consumed) {
      throw new CommerceError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation_id has already been used. Call preview_order to start a new order.',
        409
      );
    }

    if (new Date(conf.expires_at).getTime() <= Date.now()) {
      throw new CommerceError(
        'CONFIRMATION_EXPIRED',
        'This confirmation_id has expired. Call preview_order to get a fresh preview.',
        410
      );
    }

    // Re-read current cart and assert exact hash match (blocks TOCTOU cart mutation!)
    const cart = viewCart(db, user);
    if (cart.items.length === 0 || !cart.restaurant_id) {
      throw new CommerceError('EMPTY_CART', 'Cart is empty or changed since preview.', 409);
    }

    const currentHash = computeCartHash({
      userId: user.id,
      restaurantId: cart.restaurant_id,
      deliveryAddress: conf.delivery_address,
      items: cart.items.map((i) => ({
        dish_id: i.dish_id,
        quantity: i.quantity,
        unit_price: i.unit_price,
      })),
      total: cart.total,
    });

    if (currentHash !== conf.cart_hash) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'CART_MODIFIED_AFTER_PREVIEW',
        severity: 'block',
        source: 'place_order',
        detail: `Cart hash mismatch for ${confId}; forced fresh preview.`,
      });
      throw new CommerceError(
        'CART_MODIFIED_AFTER_PREVIEW',
        'Your cart changed after preview_order. Call preview_order again to review the updated order.',
        409
      );
    }

    // GUARDRAIL: > ₹2,000 requires explicit high-value acknowledgement
    if ((conf.requires_high_value_ack || isHighValueOrder(cart.total)) && input.confirm_high_value !== true) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
        severity: 'block',
        source: 'place_order',
        detail: `Blocked ₹${cart.total} order without explicit confirm_high_value=true`,
      });
      realtimeHub.emitToUser(user.id, 'guardrail_event', {
        code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
        total: cart.total,
        message: `Order total ₹${cart.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Second explicit confirmation required.`,
      });
      throw new CommerceError(
        'HIGH_VALUE_CONFIRMATION_REQUIRED',
        `This order is ₹${cart.total} (over ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user to confirm this high-value amount again, then retry place_order with confirm_high_value: true.`,
        422,
        { total: cart.total, threshold: HIGH_VALUE_THRESHOLD_INR, confirmation_id: confId }
      );
    }

    // Re-check restaurant open status
    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id) as
      | RestaurantRow
      | undefined;
    if (!restaurant || !restaurant.is_open) {
      throw new CommerceError(
        'RESTAURANT_CLOSED',
        `${restaurant?.name ?? cart.restaurant_id} closed before order placement.`,
        409
      );
    }

    // Re-check every item's safety inside the atomic placement transaction
    for (const item of cart.items) {
      const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as DishRow | undefined;
      const safety = checkDishSafetyForUser(
        dishRow
          ? {
              id: dishRow.id,
              name: dishRow.name,
              veg_type: dishRow.veg_type,
              jain_friendly: dishRow.jain_friendly,
              allergens: parseDishAllergens(dishRow.allergens_json),
            }
          : { id: item.dish_id, name: item.dish_name, veg_type: null, jain_friendly: null, allergens: null },
        user
      );
      if (!safety.safe) {
        throw new CommerceError(
          safety.codes[0] ?? 'GUARDRAIL_BLOCKED',
          `Order blocked: '${item.dish_name}' violates your safety profile. ${safety.reasons.join(' ')}`,
          422
        );
      }
    }

    const now = new Date().toISOString();
    const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const history = [{ status: 'PLACED' as OrderStatus, at: now }];

    // Atomic single-use consume
    const consumeRes = db
      .prepare('UPDATE order_confirmations SET consumed = 1, consumed_at = ? WHERE confirmation_id = ? AND consumed = 0')
      .run(now, confId);
    if (consumeRes.changes !== 1) {
      throw new CommerceError('CONFIRMATION_ALREADY_USED', 'Confirmation already consumed.', 409);
    }

    db.prepare(`
      INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, delivery_address,
        subtotal, delivery_fee, taxes, total, eta_minutes, status_history_json,
        confirmation_id, placed_at, updated_at
      ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      user.id,
      restaurant.id,
      restaurant.name,
      conf.delivery_address,
      cart.subtotal,
      cart.delivery_fee,
      cart.taxes,
      cart.total,
      cart.estimated_eta_minutes ?? 25,
      JSON.stringify(history),
      confId,
      now,
      now
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, dish_id, dish_name, quantity, unit_price, line_total)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const item of cart.items) {
      insertItem.run(orderId, item.dish_id, item.dish_name, item.quantity, item.unit_price, item.line_total);
    }

    // Clear cart
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE user_id = ?').run(now, user.id);

    const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as OrderRow;
    return rowToOrderDTO(db, orderRow);
  });

  const order = execute.immediate();
  realtimeHub.emitToUser(user.id, 'order_updated', order);
  realtimeHub.emitToUser(user.id, 'cart_updated', viewCart(db, user));
  return order;
}

// ── Track & Cancel Orders ────────────────────────────────────────────────────

export function listOrders(db: Database.Database, user: UserProfile, limit = 20): OrderDTO[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC LIMIT ?')
    .all(user.id, Math.min(Math.max(limit, 1), 50)) as OrderRow[];
  return rows.map((r) => rowToOrderDTO(db, r));
}

export function trackOrder(
  db: Database.Database,
  user: UserProfile,
  input: { order_id?: string } = {}
): OrderDTO {
  let row: OrderRow | undefined;
  if (input.order_id?.trim()) {
    row = db
      .prepare('SELECT * FROM orders WHERE UPPER(id) = UPPER(?) AND user_id = ?')
      .get(input.order_id.trim(), user.id) as OrderRow | undefined;
    if (!row) {
      throw new CommerceError('ORDER_NOT_FOUND', `Order '${input.order_id}' not found for your account.`, 404);
    }
  } else {
    row = db
      .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC LIMIT 1')
      .get(user.id) as OrderRow | undefined;
    if (!row) {
      throw new CommerceError('ORDER_NOT_FOUND', 'You have no orders yet.', 404);
    }
  }
  return rowToOrderDTO(db, row);
}

export function cancelOrder(
  db: Database.Database,
  user: UserProfile,
  input: { order_id: string; reason?: string }
): OrderDTO {
  const orderId = input.order_id.trim().toUpperCase();
  const mutate = db.transaction(() => {
    const row = db
      .prepare('SELECT * FROM orders WHERE UPPER(id) = ? AND user_id = ?')
      .get(orderId, user.id) as OrderRow | undefined;
    if (!row) {
      throw new CommerceError('ORDER_NOT_FOUND', `Order '${input.order_id}' not found for your account.`, 404);
    }
    if (row.status === 'CANCELLED') {
      throw new CommerceError('ORDER_ALREADY_CANCELLED', `Order ${row.id} is already cancelled.`, 409);
    }
    if (!CANCELLABLE_STATUSES.has(row.status)) {
      throw new CommerceError(
        'ORDER_NOT_CANCELLABLE',
        `Order ${row.id} cannot be cancelled because it is already ${row.status}.`,
        409,
        { status: row.status }
      );
    }

    const now = new Date().toISOString();
    const history = JSON.parse(row.status_history_json || '[]') as OrderDTO['status_history'];
    history.push({ status: 'CANCELLED', at: now });

    db.prepare(`
      UPDATE orders SET status = 'CANCELLED', status_history_json = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(JSON.stringify(history), now, row.id, user.id);

    const updatedRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id) as OrderRow;
    return rowToOrderDTO(db, updatedRow);
  });

  const order = mutate.immediate();
  realtimeHub.emitToUser(user.id, 'order_updated', order);
  return order;
}

// ── G2: Preference Memory from Past Orders ───────────────────────────────────

export function getUserPreferenceSummary(db: Database.Database, user: UserProfile): {
  order_count: number;
  favorite_restaurants: Array<{ restaurant_id: string; name: string; orders: number }>;
  frequent_dishes: Array<{ dish_id: string; name: string; times_ordered: number }>;
  avg_order_total: number | null;
} {
  const orders = listOrders(db, user, 25).filter((o) => o.status !== 'CANCELLED');
  if (orders.length === 0) {
    return {
      order_count: 0,
      favorite_restaurants: [],
      frequent_dishes: [],
      avg_order_total: null,
    };
  }

  const restMap = new Map<string, { restaurant_id: string; name: string; orders: number }>();
  const dishMap = new Map<string, { dish_id: string; name: string; times_ordered: number }>();

  for (const o of orders) {
    const r = restMap.get(o.restaurant_id) ?? { restaurant_id: o.restaurant_id, name: o.restaurant_name, orders: 0 };
    r.orders += 1;
    restMap.set(o.restaurant_id, r);
    for (const item of o.items) {
      const d = dishMap.get(item.dish_id) ?? { dish_id: item.dish_id, name: item.dish_name, times_ordered: 0 };
      d.times_ordered += item.quantity;
      dishMap.set(item.dish_id, d);
    }
  }

  return {
    order_count: orders.length,
    favorite_restaurants: Array.from(restMap.values()).sort((a, b) => b.orders - a.orders).slice(0, 3),
    frequent_dishes: Array.from(dishMap.values()).sort((a, b) => b.times_ordered - a.times_ordered).slice(0, 5),
    avg_order_total: Math.round(orders.reduce((s, o) => s + o.total, 0) / orders.length),
  };
}
