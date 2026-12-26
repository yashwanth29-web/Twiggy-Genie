import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { ToolTraceEvent } from '../../../shared/types';

interface Props {
  traces: ToolTraceEvent[];
}

const LIVE_TOOL_LABELS: Record<string, string> = {
  search_restaurants: 'Searching safe restaurants & ETAs…',
  get_menu: 'Checking menu & dietary safety…',
  add_to_cart: 'Validating guardrails & adding to cart…',
  view_cart: 'Checking your live cart…',
  preview_order: 'Building verified order preview…',
  place_order: 'Verifying confirmation & placing order…',
  track_order: 'Fetching live order status…',
  cancel_order: 'Cancelling order safely…',
  adjust_cart_item: 'Updating cart item…',
};

export const ToolTracePanel: React.FC<Props> = ({ traces }) => {
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!traces || traces.length === 0) return null;

  const runningTrace = [...traces].reverse().find((t) => t.status === 'running');
  const hasBlock = traces.some((t) => t.guardrail_note || t.status === 'blocked');
  const totalMs = traces.reduce((s, t) => s + (t.latency_ms ?? 0), 0);
  const formattedTime = totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`;

  return (
    <div className="mb-2 rounded-xl border border-zinc-200/90 bg-zinc-50/90 dark:border-white/8 dark:bg-white/[0.03] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/80 dark:hover:bg-white/[0.04] transition"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
          {runningTrace ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-orange-500 animate-spin shrink-0" />
              <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                {LIVE_TOOL_LABELS[runningTrace.tool] ?? `Running ${runningTrace.tool}…`}
              </span>
            </>
          ) : (
            <>
              {hasBlock ? (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span className="font-medium text-zinc-800 dark:text-zinc-300 truncate tabular-nums">
                {traces.length} MCP call{traces.length > 1 ? 's' : ''} · {formattedTime}
              </span>
              {hasBlock && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                  Guardrail active
                </span>
              )}
            </>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <Wrench className="w-3 h-3 text-zinc-400 mr-0.5" />
          {traces.slice(0, 3).map((t) => (
            <span
              key={t.id}
              className="rounded bg-zinc-200/70 dark:bg-white/6 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-600 dark:text-zinc-400"
            >
              {t.tool}
            </span>
          ))}
          {traces.length > 3 && (
            <span className="text-[10px] text-zinc-400">+{traces.length - 3}</span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-zinc-200 dark:border-white/8 divide-y divide-zinc-200/70 dark:divide-white/6">
          {traces.map((t) => {
            const open = selectedId === t.id;
            return (
              <div key={t.id} className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(open ? null : t.id)}
                  className="w-full flex items-center justify-between gap-2 text-left text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {t.status === 'running' ? (
                      <Loader2 className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 animate-spin shrink-0" />
                    ) : t.status === 'blocked' ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                    ) : t.status === 'error' ? (
                      <XCircle className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200 truncate">{t.tool}</span>
                  </div>
                  <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
                    {t.latency_ms !== undefined ? `${t.latency_ms}ms` : 'running...'}
                  </span>
                </button>

                {t.guardrail_note && (
                  <div className="mt-1.5 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/25 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                    {t.guardrail_note}
                  </div>
                )}

                {open && (
                  <div className="mt-2 space-y-1.5">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-0.5">Input</div>
                      <pre className="rounded-lg bg-zinc-900 text-zinc-100 dark:bg-black/40 dark:text-zinc-300 p-2 text-[10px] font-mono overflow-x-auto max-h-40">
                        {JSON.stringify(t.args, null, 2)}
                      </pre>
                    </div>
                    {t.result !== undefined && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-0.5">Output</div>
                        <pre className="rounded-lg bg-zinc-900 text-zinc-100 dark:bg-black/40 dark:text-zinc-300 p-2 text-[10px] font-mono overflow-x-auto max-h-48">
                          {JSON.stringify(t.result, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
