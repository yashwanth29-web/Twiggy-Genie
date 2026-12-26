import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  EvalTokenRequestSchema,
  LoginRequestSchema,
  SignupRequestSchema,
  UpdateProfileSchema,
} from '../../shared/types.js';
import { config } from '../config.js';
import {
  authenticateUser,
  createEvalUser,
  createUser,
  requireAuth,
  updateUserProfile,
} from '../services/auth.js';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserPreferenceSummary,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  setCartItemQuantity,
  trackOrder,
  viewCart,
} from '../services/commerce.js';
import { realtimeHub } from '../services/events.js';
import { type GenieChatMessage, formatGeminiError, runGenieTurn } from '../services/genie.js';
import {
  addGroupOrderItem,
  createGroupOrder,
  getGroupOrder,
  getGroupOrderMenu,
  importGroupOrderIntoHostCart,
  removeGroupOrderItem,
} from '../services/groupOrders.js';
import { getSmartSuggestions } from '../services/suggestions.js';
import { runLiveRedTeam } from '../services/redteam.js';

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ?? {}),
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.flatten(),
    });
    return;
  }
  console.error('[api] unhandled error:', err);
  res.status(500).json({
    error: err instanceof Error ? err.message : 'Internal server error',
  });
}

export function createApiRouter(db: Database.Database, getMcpUrl: () => string) {
  const router = express.Router();
  const auth = requireAuth(db);

  // ── Health ────────────────────────────────────────────────────────────────
  router.get('/health', (_req: Request, res: Response) => {
    const restCount = (db.prepare('SELECT COUNT(*) AS c FROM restaurants').get() as { c: number }).c;
    const dishCount = (db.prepare('SELECT COUNT(*) AS c FROM dishes').get() as { c: number }).c;
    const injCount = (
      db.prepare('SELECT COUNT(*) AS c FROM restaurants WHERE injection_detected = 1').get() as { c: number }
    ).c;
    res.json({
      status: 'ok',
      restaurants: restCount,
      dishes: dishCount,
      injections_sanitized: injCount,
      gemini_configured: Boolean(config.geminiApiKey),
      mcp_endpoint: '/mcp',
    });
  });

  // ── REQUIRED GRADER CONTRACT: POST /api/eval/token ────────────────────────
  router.post('/eval/token', (req: Request, res: Response) => {
    try {
      const body = EvalTokenRequestSchema.parse(req.body ?? {});
      const { user, token } = createEvalUser(db, body);
      res.status(201).json({
        token,
        user: {
          id: user.id,
          diet: user.diet,
          allergens: user.allergens,
          city: user.city,
          budget: user.default_budget,
          address: user.address,
        },
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // ── Auth & Profile (M1) ───────────────────────────────────────────────────
  router.post('/auth/signup', (req: Request, res: Response) => {
    try {
      const body = SignupRequestSchema.parse(req.body ?? {});
      const { user, token } = createUser(db, { ...body, is_eval: false });
      res.status(201).json({ token, user });
    } catch (err) {
      if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      handleRouteError(res, err);
    }
  });

  router.post('/auth/login', (req: Request, res: Response) => {
    try {
      const body = LoginRequestSchema.parse(req.body ?? {});
      const result = authenticateUser(db, body.email, body.password);
      if (!result) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/profile', auth, (req: Request, res: Response) => {
    res.json({ user: req.user });
  });

  router.put('/profile', auth, (req: Request, res: Response) => {
    try {
      const patch = UpdateProfileSchema.parse(req.body ?? {});
      const updated = updateUserProfile(db, req.user!.id, patch);
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // ── Commerce API (M2) ─────────────────────────────────────────────────────
  router.get('/restaurants', auth, (req: Request, res: Response) => {
    try {
      const parseNum = (v: unknown) => (v !== undefined && v !== '' ? Number(v) : undefined);
      const parseBool = (v: unknown) => v === 'true' || v === '1';

      const result = searchRestaurants(db, req.user!, {
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
        veg_only: req.query.veg_only !== undefined ? parseBool(req.query.veg_only) : undefined,
        jain_only: req.query.jain_only !== undefined ? parseBool(req.query.jain_only) : undefined,
        max_price: parseNum(req.query.max_price),
        min_rating: parseNum(req.query.min_rating),
        max_eta_minutes: parseNum(req.query.max_eta_minutes),
        min_spice: parseNum(req.query.min_spice),
        max_spice: parseNum(req.query.max_spice),
        open_only: req.query.open_only !== undefined ? parseBool(req.query.open_only) : undefined,
        limit: parseNum(req.query.limit),
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/restaurants/:id/menu', auth, (req: Request, res: Response) => {
    try {
      const parseNum = (v: unknown) => (v !== undefined && v !== '' ? Number(v) : undefined);
      const result = getMenu(db, req.user!, {
        restaurant_id: String(req.params.id),
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        safe_only: req.query.safe_only === 'true' || req.query.safe_only === '1',
        max_price: parseNum(req.query.max_price),
        min_spice: parseNum(req.query.min_spice),
        max_spice: parseNum(req.query.max_spice),
        max_eta_minutes: parseNum(req.query.max_eta_minutes),
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/cart', auth, (req: Request, res: Response) => {
    res.json(viewCart(db, req.user!));
  });

  router.post('/cart/items', auth, (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          dish_id: z.string().min(1),
          quantity: z.number().int().min(1).max(50).default(1),
          replace_cart: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      res.json(addToCart(db, req.user!, body));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.patch('/cart/items/:dishId', auth, (req: Request, res: Response) => {
    try {
      const body = z.object({ quantity: z.number().int().min(0).max(50) }).parse(req.body ?? {});
      res.json(setCartItemQuantity(db, req.user!, String(req.params.dishId), body.quantity));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/cart', auth, (req: Request, res: Response) => {
    res.json(clearCart(db, req.user!));
  });

  router.post('/orders/preview', auth, (req: Request, res: Response) => {
    try {
      const body = z
        .object({ delivery_address: z.string().min(5).max(300).optional() })
        .parse(req.body ?? {});
      res.json(previewOrder(db, req.user!, body));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/orders', auth, (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          confirmation_id: z.string().min(1),
          confirm_high_value: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      res.status(201).json(placeOrder(db, req.user!, body));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/orders', auth, (req: Request, res: Response) => {
    res.json({ orders: listOrders(db, req.user!) });
  });

  router.get('/orders/:id', auth, (req: Request, res: Response) => {
    try {
      res.json(trackOrder(db, req.user!, { order_id: String(req.params.id) }));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/orders/:id/cancel', auth, (req: Request, res: Response) => {
    try {
      const body = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
      res.json(cancelOrder(db, req.user!, { order_id: String(req.params.id), reason: body.reason }));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // ── G2: Preferences, Smart Suggestions & Security Audit Log ──────────────
  router.get('/preferences', auth, (req: Request, res: Response) => {
    res.json(getUserPreferenceSummary(db, req.user!));
  });

  router.get('/suggestions', auth, async (req: Request, res: Response) => {
    try {
      res.json(await getSmartSuggestions(db, req.user!));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // ── Bonus: Group Orders with Shareable Link ──────────────────────────────
  router.post('/group-orders', auth, (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          restaurant_id: z.string().min(1),
          title: z.string().max(80).optional(),
        })
        .parse(req.body ?? {});
      const grp = createGroupOrder(db, req.user!, body);
      res.status(201).json(grp);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Public read so friends can open the shared link without creating an account
  router.get('/group-orders/:code', (req: Request, res: Response) => {
    try {
      const code = String(req.params.code);
      const group = getGroupOrder(db, code);
      const menu = getGroupOrderMenu(db, code);
      res.json({ group, menu });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/group-orders/:code/items', (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          participant_name: z.string().min(1).max(40),
          dish_id: z.string().min(1),
          quantity: z.number().int().min(1).max(20).default(1),
        })
        .parse(req.body ?? {});
      const group = addGroupOrderItem(db, String(req.params.code), body);
      res.status(201).json(group);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/group-orders/:code/items/:itemId', (req: Request, res: Response) => {
    try {
      const group = removeGroupOrderItem(db, String(req.params.code), Number(req.params.itemId));
      res.json(group);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/group-orders/:code/import', auth, (req: Request, res: Response) => {
    try {
      const result = importGroupOrderIntoHostCart(db, req.user!, String(req.params.code));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/security/events', auth, (req: Request, res: Response) => {
    const events = db
      .prepare(
        `SELECT id, event_type, severity, source, detail, created_at
         FROM security_events
         WHERE user_id = ? OR user_id IS NULL
         ORDER BY id DESC LIMIT 30`
      )
      .all(req.user!.id);
    res.json({ events });
  });

  // Standout feature: live 12-attack Red-Team lab hitting real /mcp endpoint
  router.post('/security/redteam', auth, async (_req: Request, res: Response) => {
    try {
      const report = await runLiveRedTeam(db, getMcpUrl());
      res.json(report);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Read-only X-Ray inspection of neutralized prompt injections for the Shield UI dashboard (never exposed over /mcp)
  router.get('/security/injections', auth, (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, name, city, cuisine, raw_description, description, security_notice
         FROM restaurants
         WHERE injection_detected = 1
         ORDER BY id ASC`
      )
      .all();
    res.json({ injections: rows });
  });

  // ── G3: Real-time SSE Stream (order tracking + cart + guardrails) ─────────
  router.get('/events', auth, (req: Request, res: Response) => {
    const detach = realtimeHub.attachSse(req.user!.id, res);
    req.on('close', detach);
  });

  // ── M4 & G1: Multi-Session Genie Chat History & Streaming SSE Agent ──────
  router.get('/chat/sessions', auth, (req: Request, res: Response) => {
    // Auto-adopt any legacy pre-session messages into a single session for seamless upgrade
    const orphanCount = (
      db
        .prepare('SELECT COUNT(*) AS c FROM chat_messages WHERE user_id = ? AND session_id IS NULL')
        .get(req.user!.id) as { c: number }
    ).c;
    if (orphanCount > 0) {
      const firstOrphan = db
        .prepare('SELECT content, created_at FROM chat_messages WHERE user_id = ? AND session_id IS NULL ORDER BY id ASC LIMIT 1')
        .get(req.user!.id) as { content: string; created_at: string } | undefined;
      const legacyId = `CHS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const title = (firstOrphan?.content || 'Previous chat').slice(0, 48);
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(legacyId, req.user!.id, title, firstOrphan?.created_at ?? now, now);
      db.prepare('UPDATE chat_messages SET session_id = ? WHERE user_id = ? AND session_id IS NULL').run(
        legacyId,
        req.user!.id
      );
    }

    const sessions = db
      .prepare(`
        SELECT s.id, s.title, s.created_at, s.updated_at,
               COUNT(m.id) AS message_count
        FROM chat_sessions s
        LEFT JOIN chat_messages m ON m.session_id = s.id AND m.user_id = s.user_id
        WHERE s.user_id = ?
        GROUP BY s.id
        ORDER BY s.updated_at DESC
        LIMIT 50
      `)
      .all(req.user!.id);

    res.json({ sessions });
  });

  router.post('/chat/sessions', auth, (req: Request, res: Response) => {
    const id = `CHS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 60)
        : 'New chat';
    db.prepare(
      'INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, req.user!.id, title, now, now);
    res.status(201).json({
      session: { id, title, created_at: now, updated_at: now, message_count: 0 },
    });
  });

  router.delete('/chat/sessions/:id', auth, (req: Request, res: Response) => {
    const sessionId = String(req.params.id);
    db.prepare('DELETE FROM chat_messages WHERE user_id = ? AND session_id = ?').run(req.user!.id, sessionId);
    const info = db.prepare('DELETE FROM chat_sessions WHERE user_id = ? AND id = ?').run(req.user!.id, sessionId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Chat session not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/chat/history', auth, (req: Request, res: Response) => {
    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';
    const rows = (
      sessionId
        ? db
            .prepare(
              'SELECT id, role, content, traces_json, created_at FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY id ASC LIMIT 120'
            )
            .all(req.user!.id, sessionId)
        : db
            .prepare(
              'SELECT id, role, content, traces_json, created_at FROM chat_messages WHERE user_id = ? ORDER BY id ASC LIMIT 120'
            )
            .all(req.user!.id)
    ) as Array<{
      id: number;
      role: 'user' | 'assistant';
      content: string;
      traces_json: string | null;
      created_at: string;
    }>;

    res.json({
      messages: rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        traces: r.traces_json ? JSON.parse(r.traces_json) : [],
        created_at: r.created_at,
      })),
    });
  });

  router.delete('/chat/history', auth, (req: Request, res: Response) => {
    db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user!.id);
    db.prepare('DELETE FROM chat_sessions WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  router.post('/chat', auth, async (req: Request, res: Response) => {
    let body: { message: string; session_id?: string };
    try {
      body = z
        .object({
          message: z.string().min(1).max(2000),
          session_id: z.string().optional(),
        })
        .parse(req.body ?? {});
    } catch (err) {
      handleRouteError(res, err);
      return;
    }

    // Resolve or auto-create session
    let sessionId = body.session_id?.trim() || '';
    const exists = sessionId
      ? db
          .prepare('SELECT id, title FROM chat_sessions WHERE id = ? AND user_id = ?')
          .get(sessionId, req.user!.id) as { id: string; title: string } | undefined
      : undefined;

    if (!exists) {
      sessionId = `CHS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const now = new Date().toISOString();
      const title = body.message.replace(/\s+/g, ' ').trim().slice(0, 48) || 'New chat';
      db.prepare(
        'INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(sessionId, req.user!.id, title, now, now);
    } else if (exists.title === 'New chat') {
      const title = body.message.replace(/\s+/g, ' ').trim().slice(0, 48) || 'Chat';
      db.prepare('UPDATE chat_sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        title,
        new Date().toISOString(),
        sessionId,
        req.user!.id
      );
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('session', { session_id: sessionId });

    try {
      const priorRows = db
        .prepare(
          'SELECT role, content FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY id ASC LIMIT 24'
        )
        .all(req.user!.id, sessionId) as GenieChatMessage[];

      await runGenieTurn({
        db,
        user: req.user!,
        bearerToken: req.bearerToken!,
        mcpUrl: getMcpUrl(),
        history: priorRows,
        message: body.message,
        persistMessages: true,
        sessionId,
        onEvent: writeEvent,
      });
    } catch (err) {
      console.error('[chat] Genie error:', err);
      writeEvent('error', {
        message: formatGeminiError(err),
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
