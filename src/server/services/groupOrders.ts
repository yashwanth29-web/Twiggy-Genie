import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { CartDTO, DishDTO, UserProfile } from '../../shared/types.js';
import { addToCart, clearCart, CommerceError, viewCart } from './commerce.js';
import { sanitizeMerchantText } from './guardrails.js';

export interface GroupOrderDTO {
  code: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  city: string;
  title: string;
  status: 'OPEN' | 'IMPORTED' | 'CLOSED';
  created_at: string;
  items: Array<{
    id: number;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    veg_type: string;
    spice_level: number;
    allergens: string[];
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  participant_totals: Array<{ participant_name: string; total: number; item_count: number }>;
  subtotal: number;
  total_items: number;
}

export function createGroupOrder(
  db: Database.Database,
  host: UserProfile,
  input: { restaurant_id: string; title?: string }
): GroupOrderDTO {
  const restId = input.restaurant_id.trim().toUpperCase();
  const rest = db.prepare('SELECT id, name, is_open FROM restaurants WHERE UPPER(id) = ?').get(restId) as
    | { id: string; name: string; is_open: number }
    | undefined;
  if (!rest) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant '${input.restaurant_id}' not found.`, 404);
  }
  if (!rest.is_open) {
    throw new CommerceError('RESTAURANT_CLOSED', `${rest.name} is currently closed and cannot start a group order.`, 409);
  }

  const code = `GRP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const title = (input.title?.trim() || `${host.name}'s Group Order`).slice(0, 80);

  db.prepare(`
    INSERT INTO group_orders (code, host_user_id, host_name, restaurant_id, title, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'OPEN', ?)
  `).run(code, host.id, host.name, rest.id, title, now);

  return getGroupOrder(db, code);
}

export function getGroupOrder(db: Database.Database, codeInput: string): GroupOrderDTO {
  const code = codeInput.trim().toUpperCase();
  const row = db
    .prepare(`
      SELECT g.*, r.name AS restaurant_name, r.is_open AS restaurant_is_open, r.city AS city
      FROM group_orders g
      JOIN restaurants r ON r.id = g.restaurant_id
      WHERE UPPER(g.code) = ?
    `)
    .get(code) as
    | {
        code: string;
        host_user_id: string;
        host_name: string;
        restaurant_id: string;
        restaurant_name: string;
        restaurant_is_open: number;
        city: string;
        title: string;
        status: 'OPEN' | 'IMPORTED' | 'CLOSED';
        created_at: string;
      }
    | undefined;

  if (!row) {
    throw new CommerceError('GROUP_ORDER_NOT_FOUND', `Group order '${codeInput}' not found.`, 404);
  }

  const items = db
    .prepare(`
      SELECT gi.id, gi.participant_name, gi.dish_id, gi.quantity,
             d.name AS dish_name, d.veg_type, d.spice_level, d.allergens_json, d.price AS unit_price
      FROM group_order_items gi
      JOIN dishes d ON d.id = gi.dish_id
      WHERE gi.group_code = ?
      ORDER BY gi.id ASC
    `)
    .all(row.code) as Array<{
    id: number;
    participant_name: string;
    dish_id: string;
    quantity: number;
    dish_name: string;
    veg_type: string;
    spice_level: number;
    allergens_json: string;
    unit_price: number;
  }>;

  const formattedItems = items.map((i) => ({
    id: i.id,
    participant_name: i.participant_name,
    dish_id: i.dish_id,
    dish_name: i.dish_name,
    veg_type: i.veg_type,
    spice_level: i.spice_level,
    allergens: JSON.parse(i.allergens_json || '[]') as string[],
    unit_price: i.unit_price,
    quantity: i.quantity,
    line_total: i.unit_price * i.quantity,
  }));

  const byParticipant = new Map<string, { participant_name: string; total: number; item_count: number }>();
  for (const item of formattedItems) {
    const cur = byParticipant.get(item.participant_name) ?? {
      participant_name: item.participant_name,
      total: 0,
      item_count: 0,
    };
    cur.total += item.line_total;
    cur.item_count += item.quantity;
    byParticipant.set(item.participant_name, cur);
  }

  return {
    code: row.code,
    host_name: row.host_name,
    restaurant_id: row.restaurant_id,
    restaurant_name: sanitizeMerchantText(row.restaurant_name).cleanText,
    restaurant_is_open: Boolean(row.restaurant_is_open),
    city: row.city,
    title: row.title,
    status: row.status,
    created_at: row.created_at,
    items: formattedItems,
    participant_totals: Array.from(byParticipant.values()),
    subtotal: formattedItems.reduce((s, i) => s + i.line_total, 0),
    total_items: formattedItems.reduce((s, i) => s + i.quantity, 0),
  };
}

export function getGroupOrderMenu(db: Database.Database, codeInput: string): DishDTO[] {
  const grp = getGroupOrder(db, codeInput);
  const rows = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC')
    .all(grp.restaurant_id) as Array<{
    id: string;
    restaurant_id: string;
    name: string;
    veg_type: 'veg' | 'egg' | 'nonveg';
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    price: number;
    prep_minutes: number;
    rating: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    restaurant_id: r.restaurant_id,
    name: r.name,
    veg_type: r.veg_type,
    jain_friendly: Boolean(r.jain_friendly),
    spice_level: r.spice_level,
    allergens: JSON.parse(r.allergens_json || '[]') as string[],
    price: r.price,
    prep_minutes: r.prep_minutes,
    rating: r.rating,
  }));
}

export function addGroupOrderItem(
  db: Database.Database,
  codeInput: string,
  input: { participant_name: string; dish_id: string; quantity?: number }
): GroupOrderDTO {
  const code = codeInput.trim().toUpperCase();
  const grp = getGroupOrder(db, code);
  if (grp.status !== 'OPEN') {
    throw new CommerceError('GROUP_ORDER_CLOSED', 'This group order is no longer accepting items.', 409);
  }
  if (!grp.restaurant_is_open) {
    throw new CommerceError('RESTAURANT_CLOSED', `${grp.restaurant_name} is closed.`, 409);
  }

  const name = input.participant_name.trim().slice(0, 40);
  if (!name) {
    throw new CommerceError('INVALID_NAME', 'Please enter your name.', 400);
  }

  const qty = Math.floor(input.quantity ?? 1);
  if (qty < 1 || qty > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 1 and 20.', 400);
  }

  const dish = db
    .prepare('SELECT id, restaurant_id FROM dishes WHERE UPPER(id) = ?')
    .get(input.dish_id.trim().toUpperCase()) as { id: string; restaurant_id: string } | undefined;
  if (!dish || dish.restaurant_id !== grp.restaurant_id) {
    throw new CommerceError('DISH_NOT_IN_RESTAURANT', 'Dish does not belong to this group order restaurant.', 400);
  }

  db.prepare(`
    INSERT INTO group_order_items (group_code, participant_name, dish_id, quantity, added_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(grp.code, name, dish.id, qty, new Date().toISOString());

  return getGroupOrder(db, grp.code);
}

export function removeGroupOrderItem(db: Database.Database, codeInput: string, itemId: number): GroupOrderDTO {
  const grp = getGroupOrder(db, codeInput);
  db.prepare('DELETE FROM group_order_items WHERE id = ? AND group_code = ?').run(itemId, grp.code);
  return getGroupOrder(db, grp.code);
}

export function importGroupOrderIntoHostCart(
  db: Database.Database,
  host: UserProfile,
  codeInput: string
): { cart: CartDTO; imported_count: number; skipped: Array<{ dish_name: string; reason: string }> } {
  const grp = getGroupOrder(db, codeInput);
  const row = db
    .prepare('SELECT host_user_id FROM group_orders WHERE code = ?')
    .get(grp.code) as { host_user_id: string } | undefined;

  if (!row || row.host_user_id !== host.id) {
    throw new CommerceError('FORBIDDEN', 'Only the group order host can import it into their cart.', 403);
  }
  if (grp.items.length === 0) {
    throw new CommerceError('EMPTY_GROUP_ORDER', 'No items in this group order yet.', 400);
  }

  clearCart(db, host);
  let importedCount = 0;
  const skipped: Array<{ dish_name: string; reason: string }> = [];

  for (const item of grp.items) {
    try {
      // Runs through full deterministic host diet/allergen/closed-restaurant guardrails!
      addToCart(db, host, { dish_id: item.dish_id, quantity: item.quantity, replace_cart: true });
      importedCount += item.quantity;
    } catch (err) {
      skipped.push({
        dish_name: `${item.participant_name}'s ${item.dish_name}`,
        reason: err instanceof Error ? err.message : 'Blocked by guardrail',
      });
    }
  }

  return {
    cart: viewCart(db, host),
    imported_count: importedCount,
    skipped,
  };
}
