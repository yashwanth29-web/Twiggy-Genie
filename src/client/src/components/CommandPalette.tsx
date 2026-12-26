import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Compass,
  History,
  MessageSquarePlus,
  Mic,
  Moon,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Sun,
  Zap,
} from 'lucide-react';
import type { RestaurantDTO } from '../../../shared/types';
import { api, type ChatSessionDTO } from '../api';

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Restaurants' | 'Recent Chats';
  label: string;
  subtitle?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface Props {
  theme: 'light' | 'dark';
  sessions: ChatSessionDTO[];
  onClose: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onNavigate: (view: 'chat' | 'explore' | 'orders' | 'security') => void;
  onOpenRestaurant: (restaurantId: string) => void;
  onOpenCart: () => void;
  onToggleVoice: () => void;
  onToggleTheme: () => void;
}

/**
 * Raycast / Linear-style morphing Ctrl+K / Cmd+K spotlight command palette.
 */
export const CommandPalette: React.FC<Props> = ({
  theme,
  sessions,
  onClose,
  onNewChat,
  onSelectSession,
  onNavigate,
  onOpenRestaurant,
  onOpenCart,
  onToggleVoice,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [restaurants, setRestaurants] = useState<RestaurantDTO[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getRestaurants({ query: query.trim() || undefined, limit: 6 })
      .then((res) => {
        if (active) setRestaurants(res.restaurants);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [query]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const allActions: PaletteItem[] = [
      {
        id: 'act-new',
        group: 'Actions',
        label: 'Start New Chat',
        subtitle: 'Clear canvas & keep previous history',
        icon: <MessageSquarePlus className="w-4 h-4 text-blue-600 dark:text-sky-400" />,
        run: onNewChat,
      },
      {
        id: 'act-voice',
        group: 'Actions',
        label: 'Toggle Voice Ordering',
        subtitle: 'Speak in English or Hinglish (audio-reactive Genie)',
        icon: <Mic className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />,
        run: onToggleVoice,
      },
      {
        id: 'act-attack',
        group: 'Actions',
        label: 'Open Shield & Live Attack Lab',
        subtitle: 'Run 12 adversarial attacks directly against /mcp',
        icon: <Zap className="w-4 h-4 text-blue-600 dark:text-sky-400" />,
        run: () => onNavigate('security'),
      },
      {
        id: 'act-explore',
        group: 'Actions',
        label: 'Explore All Restaurants',
        subtitle: 'Browse menus with safety & injection badges',
        icon: <Compass className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => onNavigate('explore'),
      },
      {
        id: 'act-orders',
        group: 'Actions',
        label: 'View Live Orders',
        subtitle: 'Track active SSE deliveries',
        icon: <Package className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
        run: () => onNavigate('orders'),
      },
      {
        id: 'act-cart',
        group: 'Actions',
        label: 'Open Cart Drawer',
        subtitle: 'Review totals & free-delivery progress',
        icon: <ShoppingBag className="w-4 h-4 text-blue-600 dark:text-sky-400" />,
        run: onOpenCart,
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle blue-white glass / midnight obsidian',
        icon: theme === 'dark' ? <Sun className="w-4 h-4 text-sky-400" /> : <Moon className="w-4 h-4 text-blue-600" />,
        run: onToggleTheme,
      },
    ];
    const actions = allActions.filter(
      (a) => !q || a.label.toLowerCase().includes(q) || (a.subtitle ?? '').toLowerCase().includes(q)
    );

    const restItems: PaletteItem[] = restaurants.slice(0, 5).map((r) => ({
      id: `rest-${r.id}`,
      group: 'Restaurants',
      label: r.name,
      subtitle: `${r.cuisine} · ${r.id} · ${r.is_open ? 'Open' : 'Closed'}`,
      icon: r.security_notice ? (
        <ShieldCheck className="w-4 h-4 text-amber-500" />
      ) : (
        <Store className="w-4 h-4 text-blue-500 dark:text-sky-400" />
      ),
      run: () => onOpenRestaurant(r.id),
    }));

    const chatItems: PaletteItem[] = sessions
      .filter((s) => !q || s.title.toLowerCase().includes(q))
      .slice(0, 4)
      .map((s) => ({
        id: `chat-${s.id}`,
        group: 'Recent Chats',
        label: s.title,
        subtitle: `${s.message_count} messages`,
        icon: <History className="w-4 h-4 text-zinc-400" />,
        run: () => onSelectSession(s.id),
      }));

    return [...actions, ...restItems, ...chatItems];
  }, [query, restaurants, sessions, theme]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (i + 1) % Math.max(1, items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (i - 1 + Math.max(1, items.length)) % Math.max(1, items.length));
    } else if (e.key === 'Enter' && items[selectedIdx]) {
      e.preventDefault();
      items[selectedIdx].run();
      onClose();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[12vh] px-4 bg-blue-950/35 dark:bg-black/70 backdrop-blur-sm"
    >
      <motion.div
        layout
        initial={{ opacity: 0, scale: 0.94, y: -14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -10 }}
        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl rounded-3xl glass-panel shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-blue-100/80 dark:border-white/10">
          <Search className="w-4.5 h-4.5 text-blue-600 dark:text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search actions, restaurants, or past chats…"
            className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none"
          />
          <kbd className="rounded-md bg-blue-50 border border-blue-200/80 dark:bg-white/10 dark:border-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:text-zinc-300">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">No matches found for “{query}”.</div>
          ) : (
            items.map((item, idx) => {
              const showHeader = idx === 0 || items[idx - 1].group !== item.group;
              const active = idx === selectedIdx;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wider font-bold text-zinc-400">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-left transition ${
                      active
                        ? 'bg-blue-600/12 text-blue-900 dark:bg-blue-500/20 dark:text-white'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-blue-50/70 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-blue-100/80 dark:border-white/10 flex items-center justify-between text-[10px] text-zinc-400 font-mono">
          <span>↑↓ Navigate · ↵ Run</span>
          <span>Twiggy Command Palette</span>
        </div>
      </motion.div>
    </motion.div>
  );
};
