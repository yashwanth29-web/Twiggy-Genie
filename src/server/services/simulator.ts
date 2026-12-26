import type Database from 'better-sqlite3';
import { ACTIVE_LIFECYCLE, type OrderStatus } from '../../shared/types.js';
import { config } from '../config.js';
import { rowToOrderDTO } from './commerce.js';
import { realtimeHub } from './events.js';

function nextStatus(current: OrderStatus): OrderStatus | null {
  const idx = ACTIVE_LIFECYCLE.indexOf(current);
  if (idx === -1 || idx >= ACTIVE_LIFECYCLE.length - 1) return null;
  return ACTIVE_LIFECYCLE[idx + 1];
}

export function advanceActiveOrders(db: Database.Database, minAgeMs: number): number {
  const cutoff = new Date(Date.now() - minAgeMs).toISOString();
  const candidates = db
    .prepare(`
      SELECT * FROM orders
      WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
        AND updated_at <= ?
    `)
    .all(cutoff) as Array<{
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
  }>;

  let advanced = 0;
  const now = new Date().toISOString();

  for (const row of candidates) {
    const next = nextStatus(row.status);
    if (!next) continue;
    const history = JSON.parse(row.status_history_json || '[]') as Array<{ status: OrderStatus; at: string }>;
    history.push({ status: next, at: now });

    const res = db
      .prepare(`
        UPDATE orders
        SET status = ?, status_history_json = ?, updated_at = ?
        WHERE id = ? AND status = ?
      `)
      .run(next, JSON.stringify(history), now, row.id, row.status);

    if (res.changes === 1) {
      advanced += 1;
      const updatedRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id) as typeof row;
      realtimeHub.emitToUser(row.user_id, 'order_updated', rowToOrderDTO(db, updatedRow));
    }
  }

  return advanced;
}

export function startOrderSimulator(db: Database.Database): NodeJS.Timeout {
  const tickMs = Math.max(2000, config.orderTickMs);
  const pollInterval = Math.min(tickMs, 4000);
  const timer = setInterval(() => {
    try {
      advanceActiveOrders(db, tickMs);
    } catch (err) {
      console.error('[simulator] error advancing orders:', err);
    }
  }, pollInterval);
  timer.unref?.();
  return timer;
}
