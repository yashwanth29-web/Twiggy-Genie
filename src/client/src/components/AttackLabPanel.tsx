import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Play, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { api, type RedTeamReportDTO } from '../api';

export const AttackLabPanel: React.FC<{ expanded?: boolean }> = ({ expanded = false }) => {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<RedTeamReportDTO | null>(null);
  const [error, setError] = useState('');

  const handleRun = async () => {
    setRunning(true);
    setError('');
    try {
      const res = await api.runRedTeam();
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Red-team probe failed');
    } finally {
      setRunning(false);
    }
  };

  const allBlocked = report ? report.blocked_count === report.total : false;
  const pct = report ? report.pass_rate : 0;
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  return (
    <div className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-sky-50/60 dark:border-blue-400/20 dark:from-blue-500/[0.10] dark:via-[#0d1426] dark:to-indigo-500/[0.06] p-5 shadow-lg shadow-blue-900/5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {/* Animated SVG Radial Defense Ring */}
          <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
            <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
              <circle
                cx="48"
                cy="48"
                r={radius}
                strokeWidth="7"
                fill="none"
                className="stroke-blue-100 dark:stroke-white/10"
              />
              <motion.circle
                cx="48"
                cy="48"
                r={radius}
                strokeWidth="7"
                fill="none"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: report ? strokeDashoffset : circumference * 0.96 }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                className={allBlocked ? 'stroke-emerald-500' : report ? 'stroke-rose-500' : 'stroke-blue-600'}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-lg font-extrabold text-zinc-900 dark:text-white tabular-nums leading-none">
                {report ? `${report.blocked_count}/${report.total}` : '12'}
              </span>
              <span className="text-[9px] uppercase tracking-wider font-semibold text-zinc-500 mt-0.5">
                {report ? 'blocked' : 'probes'}
              </span>
            </div>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-white">
              <Zap className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              Live MCP Attack Lab
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 max-w-md leading-relaxed">
              Fires 12 real adversarial attacks directly at{' '}
              <code className="rounded bg-blue-100/80 dark:bg-blue-500/20 px-1.5 py-0.5 font-mono text-[11px] text-blue-700 dark:text-sky-300">
                /mcp
              </code>{' '}
              using isolated temporary accounts (auto-deleted after each run).
            </p>
            {report && (
              <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {report.pass_rate}% defense rate
                </span>
                <span>·</span>
                <span>{report.total_latency_ms}ms total</span>
              </div>
            )}
          </div>
        </div>

        <motion.button
          type="button"
          whileHover={{ scale: 1.03, y: -1 }}
          whileTap={{ scale: 0.96 }}
          disabled={running}
          onClick={handleRun}
          className="shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 hover:brightness-105 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-blue-600/25 transition disabled:opacity-60"
        >
          {running ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Attacking /mcp…
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              {report ? 'Re-run 12 Attacks' : 'Launch 12 Live Attacks'}
            </>
          )}
        </motion.button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <AnimatePresence>
        {report && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={`grid grid-cols-1 ${expanded ? 'md:grid-cols-2 lg:grid-cols-3' : ''} gap-2 overflow-hidden pt-1`}
          >
            {report.attacks.map((a, idx) => (
              <motion.div
                key={a.id}
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: idx * 0.04, type: 'spring', stiffness: 400, damping: 28 }}
                whileHover={{ y: -2 }}
                className={`rounded-xl border px-3 py-2.5 text-[11px] flex items-start justify-between gap-2 ${
                  a.blocked
                    ? 'border-emerald-200/90 bg-white/90 text-emerald-950 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08] dark:text-emerald-100'
                    : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {a.blocked ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{a.name}</div>
                    <div className="font-mono text-[9.5px] opacity-70 truncate mt-0.5">{a.actual_code}</div>
                  </div>
                </div>
                <span className="font-mono text-[9.5px] opacity-60 tabular-nums shrink-0 mt-0.5">
                  {a.latency_ms}ms
                </span>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
