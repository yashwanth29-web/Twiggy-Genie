import { EventEmitter } from 'node:events';
import type { Response } from 'express';

export type RealtimeEventType = 'cart_updated' | 'order_updated' | 'guardrail_event' | 'connected';

export interface RealtimeEvent {
  type: RealtimeEventType;
  userId: string;
  payload: unknown;
  at: string;
}

class RealtimeHub extends EventEmitter {
  emitToUser(userId: string, type: RealtimeEventType, payload: unknown): void {
    const evt: RealtimeEvent = {
      type,
      userId,
      payload,
      at: new Date().toISOString(),
    };
    this.emit(`user:${userId}`, evt);
  }

  attachSse(userId: string, res: Response): () => void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const send = (evt: RealtimeEvent) => {
      res.write(`event: ${evt.type}\n`);
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    send({
      type: 'connected',
      userId,
      payload: { ok: true },
      at: new Date().toISOString(),
    });

    const listener = (evt: RealtimeEvent) => send(evt);
    this.on(`user:${userId}`, listener);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);

    return () => {
      clearInterval(heartbeat);
      this.off(`user:${userId}`, listener);
    };
  }
}

export const realtimeHub = new RealtimeHub();
realtimeHub.setMaxListeners(500);
