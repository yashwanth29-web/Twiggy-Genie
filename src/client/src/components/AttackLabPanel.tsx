import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Play, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { api, type RedTeamReportDTO } from '../api';

export const AttackLabPanel: React.FC = () => {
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

  return (
    <div className="rounded-2xl border border-orange-200/90 bg-gradient-to-br from-orange-50/80 via-white to-amber-50/40 dark:border-orange-500/30 dark:from-orange-500/[0.08] dark:via-[#151821] dark:to-transparent p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-white">
            <Zap className="w-3.5 h-3.5 text-orange-500" />
            Live MCP Attack Lab
          </div>
          <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
            Fires 12 real adversarial attacks directly at <code className="text-orange-600 dark:text-orange-300">/mcp</code> using isolated temp users.
          </p>
        </div>
        {report && (
          <motion.span
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
              allBlocked
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30'
                : 'bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30'
            }`}
          >
            {report.blocked_count}/{report.total} BLOCKED
          </motion.span>
        )}
      </div>

      <motion.button
        type="button"
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.97 }}
        disabled={running}
        onClick={handleRun}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-zinc-900 to-zinc-800 hover:from-orange-500 hover:to-amber-500 dark:from-orange-500 dark:to-amber-500 py-2 text-xs font-semibold text-white shadow-sm transition-colors disabled:opacity-60"
      >
        {running ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Probing /mcp with 12 attacks…
          </>
        ) : (
          <>
            <Play className="w-3.5 h-3.5 fill-current" />
            {report ? 'Re-run 12 Live Attacks' : 'Run 12 Live Attacks'}
          </>
        )}
      </motion.button>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <AnimatePresence>
        {report && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="space-y-1.5 overflow-hidden"
          >
            <div className="flex items-center justify-between text-[10px] text-zinc-500 tabular-nums pt-0.5">
              <span>Pass rate: {report.pass_rate}%</span>
              <span>Total: {report.total_latency_ms}ms</span>
            </div>

            <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
              {report.attacks.map((a, idx) => (
                <motion.div
                  key={a.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.035, type: 'spring', stiffness: 400, damping: 28 }}
                  className={`rounded-lg border px-2.5 py-1.5 text-[10.5px] flex items-center justify-between gap-2 ${
                    a.blocked
                      ? 'border-emerald-200/90 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/[0.07] dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {a.blocked ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{a.name}</div>
                      <div className="font-mono text-[9.5px] opacity-75 truncate">{a.actual_code}</div>
                    </div>
                  </div>
                  <span className="font-mono text-[9.5px] opacity-70 tabular-nums shrink-0">
                    {a.latency_ms}ms
                  </span>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
