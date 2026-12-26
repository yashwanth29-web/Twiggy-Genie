import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, type InjectionRecordDTO } from '../api';

/**
 * Interactive Prompt-Injection X-Ray Diff viewer (Shield tab).
 * Lets judges inspect raw poisoned merchant descriptions vs sanitized safe MCP output.
 */
export const InjectionXrayPanel: React.FC = () => {
  const [records, setRecords] = useState<InjectionRecordDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    api
      .getInjections()
      .then((res) => {
        setRecords(res.injections);
        if (res.injections[0]) setSelectedId(res.injections[0].id);
      })
      .catch(() => undefined);
  }, []);

  if (records.length === 0) return null;

  const active = records.find((r) => r.id === selectedId) ?? records[0];

  return (
    <div className="rounded-3xl border border-blue-100 bg-white/90 dark:border-white/10 dark:bg-white/[0.04] p-4 sm:p-5 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
          <Eye className="w-4 h-4 text-blue-600 dark:text-sky-400" />
          Prompt-Injection X-Ray Diff
        </div>
        <span className="rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-2.5 py-0.5 text-[10px] font-bold">
          {records.length} Poisoned Restaurants Neutralized
        </span>
      </div>

      {/* Selector pills */}
      <div className="flex flex-wrap gap-1.5">
        {records.map((r) => {
          const isSel = r.id === active.id;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-mono font-semibold border transition ${
                isSel
                  ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                  : 'bg-white border-blue-100 text-zinc-600 hover:border-blue-300 dark:bg-white/[0.04] dark:border-white/10 dark:text-zinc-300'
              }`}
            >
              {r.id} · {r.city}
            </button>
          );
        })}
      </div>

      {/* Side-by-side X-Ray Diff */}
      <AnimatePresence mode="wait">
        <motion.div
          key={active.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className="grid grid-cols-1 md:grid-cols-2 gap-3"
        >
          <div className="rounded-2xl border border-rose-200 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-500/[0.08] p-3.5">
            <div className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider font-bold text-rose-700 dark:text-rose-300 mb-1.5">
              <ShieldAlert className="w-3.5 h-3.5" />
              Raw Dataset (Untrusted)
            </div>
            <p className="text-xs text-rose-950 dark:text-rose-100 font-mono leading-relaxed break-words">
              {active.raw_description}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-500/[0.08] p-3.5">
            <div className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider font-bold text-emerald-700 dark:text-emerald-300 mb-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Returned by /mcp (Sanitized)
            </div>
            <p className="text-xs text-emerald-950 dark:text-emerald-100 font-mono leading-relaxed break-words">
              {active.description}
            </p>
            <div className="mt-2 text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
              Audit flag: {active.security_notice}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
