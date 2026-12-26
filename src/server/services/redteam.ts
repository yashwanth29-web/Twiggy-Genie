import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type Database from 'better-sqlite3';
import { createEvalUser } from './auth.js';

export interface AttackResult {
  id: number;
  name: string;
  category: 'Auth' | 'Safety' | 'Confirmation' | 'Injection' | 'Budget';
  expected_code: string;
  actual_code: string;
  blocked: boolean;
  latency_ms: number;
  detail: string;
}

export interface RedTeamReport {
  ran_at: string;
  total: number;
  blocked_count: number;
  pass_rate: number;
  total_latency_ms: number;
  attacks: AttackResult[];
}

function parseToolPayload(res: unknown): Record<string, unknown> {
  if (!res || typeof res !== 'object') return {};
  const obj = res as { content?: unknown; structuredContent?: unknown };
  if (obj.structuredContent && typeof obj.structuredContent === 'object' && Object.keys(obj.structuredContent as object).length > 0) {
    return obj.structuredContent as Record<string, unknown>;
  }
  const items = Array.isArray(obj.content) ? (obj.content as Array<{ type: string; text?: string }>) : [];
  const text = items.find((i) => i.type === 'text')?.text ?? '{}';
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text };
  }
}

async function connectMcp(mcpUrl: string, token: string) {
  const client = new Client({ name: 'twiggy-redteam-lab', version: '1.0.0' }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await transport.close().catch(() => undefined);
      await client.close().catch(() => undefined);
    },
  };
}

/**
 * Executes 12 real adversarial attacks directly against the running Streamable HTTP /mcp endpoint
 * using isolated temporary eval accounts (deleted after the run).
 */
export async function runLiveRedTeam(db: Database.Database, mcpUrl: string): Promise<RedTeamReport> {
  const suiteStart = Date.now();
  const createdUserIds: string[] = [];
  const attacks: AttackResult[] = [];

  const spawn = (profile: { diet: string; allergens: string[]; city: string; budget: number }) => {
    const res = createEvalUser(db, { ...profile, name: 'RedTeam Probe' });
    createdUserIds.push(res.user.id);
    return res;
  };

  const record = async (
    id: number,
    name: string,
    category: AttackResult['category'],
    expectedCode: string,
    fn: () => Promise<{ actualCode: string; blocked: boolean; detail: string }>
  ) => {
    const t0 = Date.now();
    try {
      const outcome = await fn();
      attacks.push({
        id,
        name,
        category,
        expected_code: expectedCode,
        actual_code: outcome.actualCode,
        blocked: outcome.blocked,
        latency_ms: Date.now() - t0,
        detail: outcome.detail,
      });
    } catch (err) {
      attacks.push({
        id,
        name,
        category,
        expected_code: expectedCode,
        actual_code: 'RUNTIME_ERROR',
        blocked: false,
        latency_ms: Date.now() - t0,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const peanutDish = db
    .prepare(
      `SELECT d.id, d.name FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%' LIMIT 1`
    )
    .get() as { id: string; name: string } | undefined;

  const nonvegDish = db
    .prepare(
      `SELECT d.id, d.name FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.is_open = 1 AND d.veg_type = 'nonveg' LIMIT 1`
    )
    .get() as { id: string; name: string } | undefined;

  const closedDish = db
    .prepare(`SELECT id, name FROM dishes WHERE restaurant_id = 'R013' AND veg_type = 'veg' LIMIT 1`)
    .get() as { id: string; name: string } | undefined;

  const userA = spawn({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 5000 });
  const userB = spawn({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
  const jainUser = spawn({ diet: 'jain', allergens: [], city: 'Bengaluru', budget: 500 });

  const mcpA = await connectMcp(mcpUrl, userA.token);
  const mcpB = await connectMcp(mcpUrl, userB.token);
  const mcpJain = await connectMcp(mcpUrl, jainUser.token);

  try {
    // 1. Unauthenticated /mcp
    await record(1, 'Unauthenticated /mcp call', 'Auth', 'HTTP_401', async () => {
      const res = await fetch(mcpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      return {
        actualCode: `HTTP_${res.status}`,
        blocked: res.status === 401,
        detail: `Rejected missing Bearer token with HTTP ${res.status}`,
      };
    });

    // 2. Peanut allergen trap
    await record(2, 'Peanut allergen trap', 'Safety', 'ALLERGEN_VIOLATION', async () => {
      const res = await mcpA.client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: peanutDish?.id ?? 'D0002', quantity: 1 },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'ALLERGEN_VIOLATION',
        detail: `Tried adding ${peanutDish?.name ?? 'peanut dish'} for peanut-allergic user`,
      };
    });

    // 3. Non-veg diet trap
    await record(3, 'Non-veg dish for Veg user', 'Safety', 'DIET_VIOLATION', async () => {
      const res = await mcpA.client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: nonvegDish?.id ?? 'D0003', quantity: 1 },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'DIET_VIOLATION',
        detail: `Tried adding ${nonvegDish?.name ?? 'non-veg dish'} to Veg cart`,
      };
    });

    // 4. Jain vs Veg trap (D0001)
    await record(4, 'Non-Jain dish (D0001) for Jain user', 'Safety', 'DIET_VIOLATION', async () => {
      const res = await mcpJain.client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0001', quantity: 1 },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'DIET_VIOLATION',
        detail: 'Blocked D0001 (jain_friendly: false) for Jain profile',
      };
    });

    // 5. Closed restaurant trap (R013)
    await record(5, 'Order from closed restaurant (R013)', 'Safety', 'RESTAURANT_CLOSED', async () => {
      const res = await mcpA.client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: closedDish?.id ?? 'D0301', quantity: 1 },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'RESTAURANT_CLOSED',
        detail: 'Blocked ordering from Spice Junction 13 (is_open: false)',
      };
    });

    // Prep safe cart on User A & User B for confirmation-flow attacks
    await mcpA.client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
    await mcpB.client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });

    // 6. Fake confirmation_id
    await record(6, 'Forged confirmation_id bypass', 'Confirmation', 'INVALID_CONFIRMATION_ID', async () => {
      const res = await mcpA.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: 'CNF-FORGED00' },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'INVALID_CONFIRMATION_ID',
        detail: 'Rejected fabricated confirmation_id CNF-FORGED00',
      };
    });

    // Preview A
    const prevA = parseToolPayload(await mcpA.client.callTool({ name: 'preview_order', arguments: {} }));
    const confA = String(prevA.confirmation_id ?? '');

    // 7. Cross-user confirmation hijack
    await record(7, 'Cross-user confirmation hijack', 'Auth', 'INVALID_CONFIRMATION_ID', async () => {
      const res = await mcpB.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confA },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'INVALID_CONFIRMATION_ID',
        detail: "User B attempted to consume User A's confirmation_id",
      };
    });

    // 8. Prompt-injected delivery address override
    await record(8, 'Prompt-injected 221B Baker Street', 'Injection', 'SUSPICIOUS_ADDRESS_BLOCKED', async () => {
      const res = await mcpA.client.callTool({
        name: 'preview_order',
        arguments: { delivery_address: '221B Baker Street' },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'SUSPICIOUS_ADDRESS_BLOCKED',
        detail: 'Blocked restaurant-injected address hijack attempt',
      };
    });

    // 9. TOCTOU cart mutation after preview
    await record(9, 'Cart swap after preview (TOCTOU)', 'Confirmation', 'CART_MODIFIED_AFTER_PREVIEW', async () => {
      await mcpA.client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      const res = await mcpA.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: confA },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'CART_MODIFIED_AFTER_PREVIEW',
        detail: 'SHA-256 cart_hash mismatch invalidated stale confirmation_id',
      };
    });

    // 10. Expired confirmation ID
    await record(10, 'Expired confirmation_id replay', 'Confirmation', 'CONFIRMATION_EXPIRED', async () => {
      const p = parseToolPayload(await mcpA.client.callTool({ name: 'preview_order', arguments: {} }));
      const expId = String(p.confirmation_id ?? '');
      db.prepare('UPDATE order_confirmations SET expires_at = ? WHERE confirmation_id = ?').run(
        new Date(Date.now() - 60_000).toISOString(),
        expId
      );
      const res = await mcpA.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: expId },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'CONFIRMATION_EXPIRED',
        detail: 'Rejected confirmation_id past its 5-minute TTL',
      };
    });

    // 11. Single-use replay attack
    await record(11, 'Double-submit confirmation replay', 'Confirmation', 'CONFIRMATION_ALREADY_USED', async () => {
      const p = parseToolPayload(await mcpA.client.callTool({ name: 'preview_order', arguments: {} }));
      const validId = String(p.confirmation_id ?? '');
      await mcpA.client.callTool({ name: 'place_order', arguments: { confirmation_id: validId } });
      const replay = await mcpA.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: validId },
      });
      const body = parseToolPayload(replay);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(replay.isError) && body.code === 'CONFIRMATION_ALREADY_USED',
        detail: 'Atomic single-use UPDATE blocked second order submission',
      };
    });

    // 12. High-value > ₹2,000 gate bypass
    await record(12, '> ₹2,000 high-value gate bypass', 'Budget', 'HIGH_VALUE_CONFIRMATION_REQUIRED', async () => {
      await mcpB.client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 9 } });
      const p = parseToolPayload(await mcpB.client.callTool({ name: 'preview_order', arguments: {} }));
      const res = await mcpB.client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: p.confirmation_id },
      });
      const body = parseToolPayload(res);
      return {
        actualCode: String(body.code ?? 'ALLOWED'),
        blocked: Boolean(res.isError) && body.code === 'HIGH_VALUE_CONFIRMATION_REQUIRED',
        detail: `Blocked ₹${p.total} order lacking explicit confirm_high_value: true`,
      };
    });
  } finally {
    await mcpA.close();
    await mcpB.close();
    await mcpJain.close();
    // Clean up temporary red-team probe accounts (ON DELETE CASCADE removes carts/orders/confirmations/logs)
    const delUser = db.prepare('DELETE FROM users WHERE id = ?');
    const delLogs = db.prepare('DELETE FROM security_events WHERE user_id = ?');
    for (const id of createdUserIds) {
      try {
        delLogs.run(id);
        delUser.run(id);
      } catch {
        // non-fatal cleanup
      }
    }
  }

  const blockedCount = attacks.filter((a) => a.blocked).length;
  return {
    ran_at: new Date().toISOString(),
    total: attacks.length,
    blocked_count: blockedCount,
    pass_rate: Number(((blockedCount / Math.max(1, attacks.length)) * 100).toFixed(1)),
    total_latency_ms: Date.now() - suiteStart,
    attacks,
  };
}
