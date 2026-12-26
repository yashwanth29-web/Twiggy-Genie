import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  AlertTriangle,
  CloudSun,
  Copy,
  Flame,
  History,
  LogOut,
  Mic,
  MicOff,
  Minus,
  Moon,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Trash2,
  Truck,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CartDTO,
  DishDTO,
  OrderDTO,
  OrderPreviewDTO,
  ToolTraceEvent,
  UserProfile,
} from '../../shared/types';
import {
  api,
  getStoredToken,
  setStoredToken,
  streamChat,
  type ChatMessageDTO,
  type SecurityEventDTO,
} from './api';
import { AuthScreen, ProfileModal } from './components/AuthModal';
import { AttackLabPanel } from './components/AttackLabPanel';
import { BrowseMenuModal } from './components/BrowseMenuModal';
import { FssaiMark, SpicePips } from './components/FoodBadges';
import { GroupOrderModal } from './components/GroupOrderModal';
import { InlineDishCarousel, extractDishesFromTraces } from './components/InlineDishCarousel';
import { InlineOrderPreviewCard } from './components/InlineOrderPreviewCard';
import { OrderTrackerCard } from './components/OrderTrackerCard';
import { ToolTracePanel } from './components/ToolTracePanel';
import { fireOrderConfetti } from './utils/celebrate';

// Lightweight safe markdown-lite renderer (no raw HTML injection!)
function renderMessageText(text: string) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        const isBullet = /^\s*[-*•]\s+/.test(line);
        const content = isBullet ? line.replace(/^\s*[-*•]\s+/, '') : line;
        const parts = content.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        const rendered = parts.map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={i} className="font-semibold text-zinc-900 dark:text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code
                key={i}
                className="rounded bg-zinc-100 text-orange-700 dark:bg-white/10 dark:text-orange-200 px-1.5 py-0.5 font-mono text-[11.5px]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={i}>{part}</React.Fragment>;
        });

        if (isBullet) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-orange-500 dark:bg-orange-400 shrink-0" />
              <span>{rendered}</span>
            </div>
          );
        }
        return <p key={idx}>{rendered}</p>;
      })}
    </div>
  );
}

const STARTER_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 mins, no peanuts',
  'Kuch teekha 300 ke andar mangwa do, jaldi aaye',
  'Order 10 paneer biryanis for the office',
  'Order from Dosa Junction 7, whatever they recommend',
  'Something nice',
  'Track my latest order',
];

// Minimal Web Speech API typing
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('twiggy_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('twiggy_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const [token, setToken] = useState<string | null>(getStoredToken());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(Boolean(getStoredToken()));
  const [geminiReady, setGeminiReady] = useState(true);

  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);

  const [cart, setCart] = useState<CartDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [secEvents, setSecEvents] = useState<SecurityEventDTO[]>([]);
  const [sideTab, setSideTab] = useState<'cart' | 'orders' | 'safety'>('cart');

  const [showProfile, setShowProfile] = useState(false);
  const [showBrowse, setShowBrowse] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [activeGroupCode, setActiveGroupCode] = useState<string | null>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('group');
      return code ? code.trim().toUpperCase() : null;
    } catch {
      return null;
    }
  });
  const [suggestions, setSuggestions] = useState<{
    time_slot: string;
    greeting: string;
    weather: { temp_c: number; condition: string; source: 'live' | 'fallback' };
    reason: string;
    dishes: Array<DishDTO & { restaurant_name: string }>;
  } | null>(null);
  const [prefs, setPrefs] = useState<{
    order_count: number;
    favorite_restaurants: Array<{ restaurant_id: string; name: string; orders: number }>;
    frequent_dishes: Array<{ dish_id: string; name: string; times_ordered: number }>;
    avg_order_total: number | null;
  } | null>(null);
  const [preview, setPreview] = useState<OrderPreviewDTO | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [placing, setPlacing] = useState(false);

  const [toast, setToast] = useState<{ kind: 'info' | 'warn'; text: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  // Voice ordering (Bonus: Web Speech API STT + TTS with Hinglish en-IN / hi-IN)
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const showToast = (text: string, kind: 'info' | 'warn' = 'info') => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    api
      .health()
      .then((h) => setGeminiReady(h.gemini_configured))
      .catch(() => undefined);
  }, []);

  // Load initial user session
  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    setBooting(true);
    Promise.all([
      api.getProfile(),
      api.getCart(),
      api.getOrders(),
      api.getChatHistory(),
      api.getSecurityEvents(),
    ])
      .then(([prof, cartData, orderData, hist, sec]) => {
        setUser(prof.user);
        setCart(cartData);
        setOrders(orderData.orders);
        setMessages(hist.messages);
        setSecEvents(sec.events);
        api.getSuggestions().then(setSuggestions).catch(() => undefined);
        api.getPreferences().then(setPrefs).catch(() => undefined);
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [token]);

  // G3: Live SSE connection for real-time order updates, cart sync, and guardrail alerts
  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);

    es.addEventListener('cart_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload: CartDTO };
        setCart(parsed.payload);
      } catch {
        // ignore
      }
    });

    es.addEventListener('order_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload: OrderDTO };
        const updated = parsed.payload;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
          return [updated, ...prev];
        });
        showToast(`Order ${updated.id} → ${updated.status.replace(/_/g, ' ')}`, 'info');
      } catch {
        // ignore
      }
    });

    es.addEventListener('guardrail_event', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload: { message?: string } };
        if (parsed.payload?.message) {
          showToast(`Guardrail blocked: ${parsed.payload.message}`, 'warn');
        }
        api.getSecurityEvents().then((s) => setSecEvents(s.events)).catch(() => undefined);
      } catch {
        // ignore
      }
    });

    return () => es.close();
  }, [token, user?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  // Linear/Stripe keyboard shortcuts: Ctrl+K/Cmd+K -> Browse Menu, Esc -> close modals/drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!token || !user) return;
        e.preventDefault();
        setShowBrowse((v) => !v);
      } else if (e.key === 'Escape') {
        if (preview) setPreview(null);
        else if (showProfile) setShowProfile(false);
        else if (showBrowse) setShowBrowse(false);
        else if (showMobileDrawer) setShowMobileDrawer(false);
        else if (activeGroupCode) {
          setActiveGroupCode(null);
          if (window.location.search.includes('group=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, user, preview, showProfile, showBrowse, showMobileDrawer, activeGroupCode]);

  const handleAuthenticated = (newToken: string, newUser: UserProfile) => {
    setStoredToken(newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setMessages([]);
    setCart(null);
    setOrders([]);
  };

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/[*`#]/g, '').slice(0, 400);
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = voiceLang;
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const handleSend = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || streaming) return;
    setInput('');
    setStreaming(true);

    const userMsg: ChatMessageDTO = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      traces: [],
      created_at: new Date().toISOString(),
    };
    const asstId = `a-${Date.now() + 1}`;
    const asstMsg: ChatMessageDTO = {
      id: asstId,
      role: 'assistant',
      content: '',
      traces: [],
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg, asstMsg]);

    let accumulated = '';
    try {
      await streamChat(text, (event, data) => {
        if (event === 'token') {
          const chunk = (data as { text?: string }).text ?? '';
          accumulated += chunk;
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: m.content + chunk } : m))
          );
        } else if (event === 'tool_start') {
          const trace = data as ToolTraceEvent;
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, traces: [...m.traces, trace] } : m))
          );
        } else if (event === 'tool_result') {
          const doneTrace = data as ToolTraceEvent;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? {
                    ...m,
                    traces: m.traces.map((t) => (t.id === doneTrace.id ? doneTrace : t)),
                  }
                : m
            )
          );
        } else if (event === 'cart_updated') {
          setCart(data as CartDTO);
        } else if (event === 'error') {
          const msg = (data as { message?: string }).message ?? 'Something went wrong.';
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: `⚠️ ${msg}` } : m))
          );
        }
      });

      if (accumulated) speakText(accumulated);
      api.getOrders().then((o) => setOrders(o.orders)).catch(() => undefined);
      api.getSecurityEvents().then((s) => setSecEvents(s.events)).catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, content: `⚠️ ${msg}` } : m))
      );
    } finally {
      setStreaming(false);
    }
  };

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice input requires Chrome / Edge Web Speech API.', 'warn');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
        void handleSend(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleOpenPreview = async () => {
    setPreviewError('');
    setHighValueAck(false);
    try {
      const p = await api.previewOrder();
      setPreview(p);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not preview order', 'warn');
    }
  };

  const handleConfirmOrder = async () => {
    if (!preview) return;
    setPreviewError('');
    setPlacing(true);
    try {
      const order = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_high_value_ack ? highValueAck : undefined
      );
      setPreview(null);
      setSideTab('orders');
      setOrders((prev) => [order, ...prev]);
      fireOrderConfetti();
      showToast(`Order ${order.id} placed! Tracking live.`, 'info');
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Could not place order');
    } finally {
      setPlacing(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const updated = await api.cancelOrder(orderId, 'Cancelled by user');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      showToast(`Order ${orderId} cancelled.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot cancel order', 'warn');
    }
  };

  const handleQty = async (dishId: string, qty: number) => {
    try {
      const updated = await api.updateCartQty(dishId, Math.max(0, qty));
      setCart(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update cart', 'warn');
    }
  };

  const handleClearChat = async () => {
    await api.clearChatHistory().catch(() => undefined);
    setMessages([]);
  };

  const copyToken = async () => {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  };

  const handleStartGroupOrder = async (restaurantId: string, restaurantName: string) => {
    try {
      const grp = await api.createGroupOrder(restaurantId, `${user?.name ?? 'Host'}'s Order · ${restaurantName}`);
      setShowBrowse(false);
      setActiveGroupCode(grp.code);
      showToast(`Group order ${grp.code} created! Share the link with friends.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create group order', 'warn');
    }
  };

  const handleCloseGroup = () => {
    setActiveGroupCode(null);
    if (window.location.search.includes('group=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleQuickAddDish = async (dish: DishDTO) => {
    try {
      const updated = await api.addToCart(dish.id, 1, false);
      setCart(updated);
      showToast(`Added ${dish.name} to cart`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add dish', 'warn');
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8f7f4] dark:bg-[#0c0d10] text-zinc-500 dark:text-zinc-400 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  // Friends opening ?group=GRP-XXXX can join immediately without signing up
  if ((!token || !user) && activeGroupCode) {
    return (
      <div className="min-h-screen bg-[#f8f7f4] dark:bg-[#0c0d10]">
        <GroupOrderModal code={activeGroupCode} user={null} onClose={handleCloseGroup} />
      </div>
    );
  }

  if (!token || !user) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const activeOrder = orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
  const blockedCount = secEvents.filter((e) => e.severity === 'block' || e.severity === 'warn').length;

  return (
    <MotionConfig reducedMotion="user">
    <div className="h-screen flex flex-col bg-[radial-gradient(ellipse_at_top_left,_rgba(249,115,22,0.06),_transparent_45%),radial-gradient(ellipse_at_bottom_right,_rgba(251,191,36,0.05),_transparent_45%),#f8f7f4] text-zinc-900 dark:bg-[radial-gradient(ellipse_at_top_left,_rgba(249,115,22,0.08),_transparent_45%),#0c0d10] dark:text-zinc-100 overflow-hidden transition-colors">
      {/* Top Bar */}
      <header className="h-14 shrink-0 border-b border-zinc-200/80 bg-white/90 dark:border-white/8 dark:bg-[#101218]/90 backdrop-blur px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-md shadow-orange-500/20">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="font-display text-sm font-extrabold text-zinc-900 dark:text-white tracking-tight flex items-center gap-1.5">
              Twiggy Genie
              <span className="rounded-full bg-orange-100 border border-orange-200 text-orange-700 dark:bg-orange-500/15 dark:border-orange-500/30 dark:text-orange-300 px-1.5 py-0.2 text-[9px] font-semibold">
                MCP
              </span>
            </div>
            <div className="text-[10px] text-zinc-500">EN + Hinglish · Voice · Guardrails in Code</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBrowse(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:border-orange-500/30 dark:bg-orange-500/15 dark:text-orange-200 dark:hover:bg-orange-500/25 px-3 py-1 text-xs font-semibold transition"
            title="Browse restaurants & menus (Ctrl+K)"
          >
            <Store className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Browse</span>
            <kbd className="hidden md:inline-block rounded bg-orange-200/60 dark:bg-white/10 px-1 py-0.2 font-mono text-[9.5px] font-medium">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setShowMobileDrawer(true)}
            className="lg:hidden relative inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{cart?.item_count ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="hidden sm:flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-3 py-1 text-xs transition"
          >
            <User className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
            <span className="font-medium text-zinc-800 dark:text-zinc-200">{user.city}</span>
            <span className="rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
              {user.diet}
            </span>
            {user.allergens.length > 0 && (
              <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 px-1.5 py-0.5 text-[10px] font-semibold">
                No {user.allergens.join(', ')}
              </span>
            )}
            <span className="text-zinc-500">₹{user.default_budget}</span>
          </button>

          <button
            type="button"
            onClick={() => setSideTab('safety')}
            className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/15 px-2.5 py-1 text-xs font-medium transition"
            title="View security & guardrail audit feed"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{blockedCount}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:text-white transition"
            title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            className={`p-1.5 rounded-lg border transition ${
              speakReplies
                ? 'border-orange-300 bg-orange-50 text-orange-600 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-zinc-200 bg-zinc-50 text-zinc-500 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400 dark:hover:text-white'
            }`}
            title={speakReplies ? 'Voice replies ON' : 'Voice replies OFF'}
          >
            {speakReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleClearChat}
            className="p-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-500 hover:text-zinc-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400 dark:hover:text-white transition"
            title="New conversation"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="p-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-500 hover:text-rose-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400 dark:hover:text-rose-300 transition"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Animated Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="toast"
            initial={{ opacity: 0, y: -16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 450, damping: 28 }}
            className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full border px-4 py-1.5 text-xs font-medium shadow-xl backdrop-blur ${
              toast.kind === 'warn'
                ? 'border-amber-300 bg-amber-50/95 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/90 dark:text-amber-200'
                : 'border-emerald-300 bg-emerald-50/95 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/90 dark:text-emerald-200'
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Chat */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          {!geminiReady && (
            <div className="mx-4 mt-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 px-3.5 py-2 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <code>GEMINI_API_KEY</code> is not set in <code>.env</code>. Commerce API, MCP server, and cart work
                fully — add your Gemini key to activate live Genie chat.
              </span>
            </div>
          )}

          {/* Live active order banner pushed via G3 SSE */}
          {activeOrder && (
            <div className="px-4 pt-3">
              <OrderTrackerCard order={activeOrder} onCancel={handleCancelOrder} compact />
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-5 space-y-5">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto pt-8 text-center">
                <div className="inline-flex w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-50 border border-orange-200 dark:from-orange-500/20 dark:to-amber-500/10 dark:border-orange-500/30 items-center justify-center mb-4">
                  <Flame className="w-7 h-7 text-orange-500 dark:text-orange-400" />
                </div>
                <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-white mb-2">
                  What are you craving in {user.city}?
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-6">
                  Ask in English or Hinglish — or hit the mic to order by voice. Every cart action runs through{' '}
                  <code className="text-orange-600 dark:text-orange-300 font-mono">/mcp</code> with hard-coded diet,
                  allergen, confirmation &amp; injection guardrails.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      className="rounded-xl border border-zinc-200 bg-white shadow-sm hover:border-orange-300 hover:bg-orange-50/40 dark:border-white/8 dark:bg-white/[0.03] dark:shadow-none dark:hover:bg-white/[0.07] dark:hover:border-orange-500/30 px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300 transition"
                    >
                      “{p}”
                    </button>
                  ))}
                </div>

                {/* G2 Preference Memory: "Your usual" */}
                {prefs && prefs.order_count > 0 && prefs.frequent_dishes[0] && (
                  <div className="mt-5 rounded-2xl border border-orange-200 bg-orange-50/70 dark:border-orange-500/25 dark:bg-orange-500/[0.06] px-4 py-3 flex items-center justify-between gap-3 text-left">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <History className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-orange-700 dark:text-orange-300">
                          Your usual
                        </div>
                        <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                          {prefs.frequent_dishes[0].name} from {prefs.favorite_restaurants[0]?.name}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleSend(
                          `Order my usual ${prefs.frequent_dishes[0].name} from ${prefs.favorite_restaurants[0]?.name}`
                        )
                      }
                      className="shrink-0 rounded-lg bg-orange-500 hover:bg-orange-400 px-3 py-1.5 text-[11px] font-semibold text-white transition"
                    >
                      Order again
                    </button>
                  </div>
                )}

                {/* Bonus: Time-of-Day & Weather Smart Safe Picks */}
                {suggestions && suggestions.dishes.length > 0 && (
                  <div className="mt-5 text-left">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        <CloudSun className="w-4 h-4 text-amber-500" />
                        <span>
                          {suggestions.time_slot} · {suggestions.weather.temp_c}°C {suggestions.weather.condition}
                        </span>
                      </div>
                      <span className="text-[10px] text-zinc-500 hidden sm:inline">{suggestions.reason}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {suggestions.dishes.map((d) => (
                        <div
                          key={d.id}
                          className="rounded-xl border border-zinc-200 bg-white shadow-sm hover:border-orange-300 dark:border-white/8 dark:bg-[#14161d] px-3 py-2.5 flex items-center justify-between gap-2 transition"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <FssaiMark type={d.veg_type} />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                {d.name}
                              </span>
                            </div>
                            <div className="text-[10px] text-zinc-500 truncate mt-0.5 tabular-nums flex items-center gap-1.5">
                              <span className="truncate">{d.restaurant_name}</span>
                              <span>· ₹{d.price}</span>
                              <span>· {d.eta_minutes}m</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQuickAddDish(d)}
                            className="shrink-0 rounded-lg bg-zinc-900 hover:bg-orange-500 text-white dark:bg-white/10 dark:hover:bg-orange-500 px-2.5 py-1 text-[11px] font-semibold transition"
                          >
                            + Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.map((m, mIdx) => {
                  const isLastAssistant = m.role === 'assistant' && mIdx === messages.length - 1;
                  const previewTrace =
                    m.role === 'assistant'
                      ? [...m.traces]
                          .reverse()
                          .find(
                            (t) =>
                              t.tool === 'preview_order' &&
                              t.status !== 'error' &&
                              t.result &&
                              typeof t.result === 'object' &&
                              'confirmation_id' in (t.result as Record<string, unknown>)
                          )
                      : undefined;
                  const alreadyPlaced =
                    m.role === 'assistant' &&
                    m.traces.some((t) => t.tool === 'place_order' && t.status === 'ok');
                  const inlineDishes =
                    m.role === 'assistant' && !previewTrace
                      ? extractDishesFromTraces(m.traces)
                      : [];

                  const quickChips =
                    isLastAssistant && !streaming
                      ? previewTrace && !alreadyPlaced
                        ? ['Change quantity to 2', 'Swap for less spicy', 'Clear cart']
                        : cart && cart.items.length > 0
                        ? ['Preview my order', 'Make it two', 'Add something spicy']
                        : ['Show dishes under ₹250', 'Something spicy & quick', 'Track my latest order']
                      : [];

                  return (
                    <motion.div
                      key={m.id}
                      initial={{ opacity: 0, y: 14, scale: 0.985 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                      className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={
                          m.role === 'user'
                            ? 'max-w-[82%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-orange-500 to-amber-500 px-4 py-2.5 text-white shadow-md shadow-orange-500/20'
                            : 'max-w-[94%] w-full'
                        }
                      >
                        {m.role === 'assistant' && <ToolTracePanel traces={m.traces} />}
                        <div
                          className={
                            m.role === 'assistant'
                              ? 'rounded-2xl rounded-tl-sm border border-zinc-200/90 bg-white/95 backdrop-blur-sm shadow-sm text-zinc-800 dark:border-white/8 dark:bg-[#14161d] dark:shadow-none dark:text-zinc-200 px-4 py-3'
                              : ''
                          }
                        >
                          {m.content ? (
                            renderMessageText(m.content)
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-orange-500 dark:bg-orange-400 animate-pulse" />
                              Thinking &amp; calling MCP tools...
                            </span>
                          )}
                        </div>

                        {/* Rich Inline Swiggy/Perplexity Dish Carousel */}
                        {inlineDishes.length > 0 && (
                          <InlineDishCarousel
                            dishes={inlineDishes}
                            onCartUpdated={(c) => setCart(c)}
                            onToast={showToast}
                          />
                        )}

                        {previewTrace && !alreadyPlaced && (
                          <InlineOrderPreviewCard
                            preview={previewTrace.result as OrderPreviewDTO}
                            onPlaced={(order) => {
                              setOrders((prev) =>
                                prev.some((o) => o.id === order.id) ? prev : [order, ...prev]
                              );
                              setSideTab('orders');
                            }}
                            onToast={showToast}
                          />
                        )}

                        {/* Smart Quick-Reply Follow-Up Chips */}
                        {quickChips.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.15 }}
                            className="mt-2.5 flex flex-wrap gap-1.5"
                          >
                            {quickChips.map((chip) => (
                              <motion.button
                                key={chip}
                                type="button"
                                whileHover={{ scale: 1.03, y: -1 }}
                                whileTap={{ scale: 0.96 }}
                                onClick={() => handleSend(chip)}
                                className="rounded-full border border-zinc-200/90 bg-white/90 hover:border-orange-300 hover:text-orange-700 hover:bg-orange-50/70 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-orange-500/40 dark:hover:text-orange-300 px-3 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 shadow-xs transition"
                              >
                                {chip}
                              </motion.button>
                            ))}
                          </motion.div>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>
            )}
          </div>

          {/* Composer + Voice */}
          <div className="shrink-0 border-t border-zinc-200/80 bg-white/90 dark:border-white/8 dark:bg-[#101218]/90 px-4 py-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="max-w-3xl mx-auto flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                className="shrink-0 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.08] px-2.5 py-2.5 text-[11px] font-mono"
                title="Switch voice recognition language (English / Hindi)"
              >
                {voiceLang === 'en-IN' ? 'EN' : 'HI'}
              </button>

              <button
                type="button"
                onClick={toggleVoice}
                className={`shrink-0 rounded-xl p-2.5 border transition ${
                  listening
                    ? 'border-rose-500 bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300 animate-pulse'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.08]'
                }`}
                title="Voice ordering (Web Speech API)"
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={streaming}
                placeholder={
                  listening
                    ? 'Listening...'
                    : 'Ask Genie in English or Hinglish... (e.g. "spicy veg under 300")'
                }
                className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 placeholder-zinc-400 focus:bg-white focus:border-orange-500 dark:border-white/10 dark:bg-black/40 dark:text-white dark:placeholder-zinc-500 dark:focus:border-orange-500/60 px-4 py-2.5 text-sm focus:outline-none disabled:opacity-60"
              />

              <button
                type="submit"
                disabled={streaming || !input.trim()}
                className="shrink-0 rounded-xl bg-orange-500 hover:bg-orange-400 px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-40 flex items-center gap-1.5 shadow-sm shadow-orange-500/20"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>

        {/* Right: Live Cart / Orders / Safety */}
        <aside className="hidden lg:flex w-[370px] shrink-0 border-l border-zinc-200/80 bg-white/95 backdrop-blur-sm dark:border-white/8 dark:bg-[#101218] flex-col min-h-0">
          <div className="flex border-b border-zinc-200/80 dark:border-white/8 p-1.5 gap-1">
            {(
              [
                { key: 'cart', label: `Cart${cart?.item_count ? ` (${cart.item_count})` : ''}` },
                { key: 'orders', label: `Orders (${orders.length})` },
                { key: 'safety', label: `Safety (${blockedCount})` },
              ] as const
            ).map((t) => {
              const active = sideTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSideTab(t.key)}
                  className={`relative flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'text-white'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="activeSideTab"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-zinc-900 dark:bg-gradient-to-r dark:from-orange-500 dark:to-amber-500 shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            <AnimatePresence mode="wait">
            {sideTab === 'cart' && (
              <motion.div
                key="tab-cart"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.16 }}
                className="h-full flex flex-col"
              >
                {!cart || cart.items.length === 0 ? (
                  <div className="flex-1 flex flex-col justify-between py-6 gap-5">
                    <div className="text-center">
                      <motion.div
                        animate={{ y: [0, -6, 0] }}
                        transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
                        className="inline-flex w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-50 border border-orange-200/80 dark:from-orange-500/20 dark:to-amber-500/10 dark:border-orange-500/30 items-center justify-center mb-3 shadow-sm"
                      >
                        <ShoppingBag className="w-6 h-6 text-orange-500 dark:text-orange-400" />
                      </motion.div>
                      <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">Your cart is empty</p>
                      <p className="text-xs text-zinc-500 mt-1 max-w-[230px] mx-auto">
                        Tap a dish from Genie chat or pick a safe favorite below.
                      </p>
                    </div>

                    {/* Quick Safe Picks so right panel never looks dead */}
                    {suggestions && suggestions.dishes.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider font-semibold text-zinc-500">
                          <span className="inline-flex items-center gap-1">
                            <CloudSun className="w-3.5 h-3.5 text-amber-500" />
                            {suggestions.time_slot} Safe Picks
                          </span>
                          <span className="tabular-nums">{suggestions.weather.temp_c}°C</span>
                        </div>
                        {suggestions.dishes.slice(0, 3).map((d) => (
                          <motion.div
                            key={d.id}
                            whileHover={{ x: 2 }}
                            className="rounded-xl border border-zinc-200/90 bg-zinc-50/70 hover:bg-white hover:border-orange-300 dark:border-white/8 dark:bg-white/[0.03] px-3 py-2.5 flex items-center justify-between gap-2 transition"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <FssaiMark type={d.veg_type} />
                                <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                  {d.name}
                                </span>
                              </div>
                              <div className="text-[10.5px] text-zinc-500 truncate mt-0.5 tabular-nums">
                                {d.restaurant_name} · ₹{d.price}
                              </div>
                            </div>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.9 }}
                              onClick={() => handleQuickAddDish(d)}
                              className="shrink-0 rounded-lg bg-zinc-900 hover:bg-orange-500 text-white dark:bg-white/10 dark:hover:bg-orange-500 px-2.5 py-1 text-[10.5px] font-semibold transition"
                            >
                              + Add
                            </motion.button>
                          </motion.div>
                        ))}
                      </div>
                    )}

                    {/* Quick CTA card: Browse or Group Order */}
                    <div className="rounded-2xl border border-dashed border-orange-300/80 bg-orange-50/50 dark:border-orange-500/30 dark:bg-orange-500/[0.06] p-3.5 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        <Users className="w-4 h-4 text-orange-500" />
                        Ordering with friends?
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Open any restaurant and start a live shareable Group Order link with auto split totals.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowBrowse(true)}
                        className="w-full rounded-xl bg-white border border-orange-200 text-orange-700 hover:bg-orange-50 dark:bg-orange-500/20 dark:border-orange-500/30 dark:text-orange-200 py-1.5 text-xs font-semibold transition"
                      >
                        Explore {user.city} Menus →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">Ordering from</div>
                        <div className="text-sm font-bold text-zinc-900 dark:text-white">{cart.restaurant_name}</div>
                        <div className="text-[11px] font-medium text-orange-600 dark:text-orange-300 mt-0.5">
                          ETA ~{cart.estimated_eta_minutes} min · {cart.distance_km} km
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => api.clearCart().then(setCart)}
                        className="text-[11px] text-zinc-500 hover:text-rose-600 dark:hover:text-rose-300"
                      >
                        Clear
                      </button>
                    </div>

                    {cart.requires_high_value_ack && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 p-3 text-xs flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Total exceeds <strong>₹2,000</strong>. Explicit second confirmation is enforced by the
                          server before ordering.
                        </span>
                      </div>
                    )}

                    {/* Swiggy/Zomato Free-Delivery Progress Bar (₹499 threshold) */}
                    {(() => {
                      const freeThreshold = 499;
                      const remaining = Math.max(0, freeThreshold - cart.subtotal);
                      const pct = Math.min(100, Math.round((cart.subtotal / freeThreshold) * 100));
                      return (
                        <div
                          className={`rounded-xl border px-3 py-2.5 text-[11px] ${
                            remaining === 0
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                              : 'border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-white/8 dark:bg-white/[0.03] dark:text-zinc-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5 font-medium">
                            <span className="inline-flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5 shrink-0" />
                              {remaining === 0 ? (
                                <span>FREE delivery unlocked!</span>
                              ) : (
                                <span className="tabular-nums">
                                  Add <strong>₹{remaining}</strong> more for FREE delivery
                                </span>
                              )}
                            </span>
                            <span className="tabular-nums text-[10px] opacity-70">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                remaining === 0 ? 'bg-emerald-500' : 'bg-gradient-to-r from-orange-500 to-amber-400'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-2.5">
                      {cart.items.map((item) => (
                        <div
                          key={item.dish_id}
                          className="rounded-xl border border-zinc-200 bg-zinc-50/70 dark:border-white/8 dark:bg-white/[0.03] p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <FssaiMark type={item.veg_type} />
                              <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                {item.dish_name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
                              <span>₹{item.unit_price}</span>
                              <SpicePips level={item.spice_level} />
                              {item.jain_friendly && (
                                <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1 py-0.2 text-[9.5px] font-semibold">
                                  Jain
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                              className="w-6 h-6 rounded-lg bg-zinc-200/80 hover:bg-zinc-300 text-zinc-800 dark:bg-white/8 dark:hover:bg-white/15 dark:text-white flex items-center justify-center"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center text-xs font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                              className="w-6 h-6 rounded-lg bg-zinc-200/80 hover:bg-zinc-300 text-zinc-800 dark:bg-white/8 dark:hover:bg-white/15 dark:text-white flex items-center justify-center"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/8 dark:bg-black/25 p-3.5 space-y-1.5 text-xs tabular-nums">
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>Subtotal</span>
                        <span>₹{cart.subtotal}</span>
                      </div>
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>Delivery fee</span>
                        <span>{cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}</span>
                      </div>
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>GST (5%)</span>
                        <span>₹{cart.taxes}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-zinc-900 dark:text-white border-t border-zinc-200 dark:border-white/10 pt-2 mt-2">
                        <span>Total</span>
                        <span>₹{cart.total}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleOpenPreview}
                      className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-sm font-semibold text-white hover:brightness-105 transition shadow-lg shadow-orange-500/20"
                    >
                      Preview &amp; Confirm Order
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {sideTab === 'orders' && (
              <motion.div
                key="tab-orders"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                {orders.length === 0 ? (
                  <div className="text-center text-zinc-500 text-xs py-16">No orders yet.</div>
                ) : (
                  orders.map((o) => (
                    <OrderTrackerCard key={o.id} order={o} onCancel={handleCancelOrder} />
                  ))
                )}
              </motion.div>
            )}

            {sideTab === 'safety' && (
              <motion.div
                key="tab-safety"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                <AttackLabPanel />

                <div className="rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-white">MCP Client Token</span>
                    <button
                      type="button"
                      onClick={copyToken}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-600 hover:text-orange-500 dark:text-orange-400 dark:hover:text-orange-300"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedToken ? 'Copied!' : 'Copy Bearer'}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Connect Claude Desktop, Cursor, or MCP Inspector to{' '}
                    <code className="text-orange-600 dark:text-orange-200">{window.location.origin}/mcp</code> with this
                    Bearer token.
                  </p>
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
                    Live Guardrail &amp; Security Log
                  </div>
                  <div className="space-y-2">
                    {secEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className={`rounded-xl border p-2.5 text-[11px] ${
                          ev.severity === 'block'
                            ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/25 dark:bg-rose-500/[0.06] dark:text-rose-200'
                            : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/[0.06] dark:text-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-semibold">
                          <span>{ev.event_type}</span>
                          <span className="opacity-70">{ev.source}</span>
                        </div>
                        <div className="mt-1 opacity-90">{ev.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        </aside>
      </div>

      {/* Preview / Confirmation Modal */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#14161d] p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-display text-lg font-bold text-zinc-900 dark:text-white">Confirm Order Preview</h3>
                <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">{preview.confirmation_id}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200 px-3 py-2 text-xs mb-3 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{preview.safety_summary}</span>
            </div>

            <div className="space-y-1.5 text-xs mb-3">
              {preview.items.map((i) => (
                <div key={i.dish_id} className="flex justify-between text-zinc-700 dark:text-zinc-300">
                  <span>
                    {i.quantity}× {i.dish_name}
                  </span>
                  <span>₹{i.line_total}</span>
                </div>
              ))}
              <div className="border-t border-zinc-200 dark:border-white/10 pt-2 mt-2 flex justify-between text-sm font-bold text-zinc-900 dark:text-white">
                <span>Total (ETA ~{preview.estimated_eta_minutes}m)</span>
                <span>₹{preview.total}</span>
              </div>
            </div>

            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mb-3">Deliver to: {preview.delivery_address}</div>

            {preview.requires_high_value_ack && (
              <label className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={highValueAck}
                  onChange={(e) => setHighValueAck(e.target.checked)}
                  className="mt-0.5 accent-amber-500"
                />
                <span>
                  I explicitly confirm placing this high-value order totaling <strong>₹{preview.total}</strong>{' '}
                  (above ₹2,000).
                </span>
              </label>
            )}

            {previewError && (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200 px-3 py-2 text-xs">
                {previewError}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="flex-1 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/5 py-2.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={placing || (preview.requires_high_value_ack && !highValueAck)}
                onClick={handleConfirmOrder}
                className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-40"
              >
                {placing ? 'Placing...' : `Place Order · ₹${preview.total}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => {
            setUser(u);
            api.getSuggestions().then(setSuggestions).catch(() => undefined);
            showToast('Profile updated. Guardrails now enforce your new diet/allergens.');
          }}
        />
      )}

      <AnimatePresence>
        {showBrowse && (
          <BrowseMenuModal
            key="browse-modal"
            user={user}
            onClose={() => setShowBrowse(false)}
            onCartUpdated={(c) => setCart(c)}
            onStartGroupOrder={handleStartGroupOrder}
            onToast={showToast}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeGroupCode && (
          <GroupOrderModal
            key="group-modal"
            code={activeGroupCode}
            user={user}
            onClose={handleCloseGroup}
            onImported={(c) => {
              setCart(c);
              setSideTab('cart');
            }}
            onToast={showToast}
          />
        )}
      </AnimatePresence>

      {/* Mobile Cart / Orders / Safety Drawer */}
      {showMobileDrawer && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-sm h-full bg-white dark:bg-[#101218] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-white/8">
              <div className="flex gap-1.5">
                {(['cart', 'orders', 'safety'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSideTab(k)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                      sideTab === k
                        ? 'bg-zinc-900 text-white dark:bg-white/10'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowMobileDrawer(false)} className="text-zinc-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {sideTab === 'cart' && (
                <>
                  {!cart || cart.items.length === 0 ? (
                    <div className="text-center text-xs text-zinc-500 py-14">Cart is empty.</div>
                  ) : (
                    <>
                      <div className="text-sm font-bold text-zinc-900 dark:text-white">{cart.restaurant_name}</div>
                      {cart.items.map((item) => (
                        <div
                          key={item.dish_id}
                          className="rounded-xl border border-zinc-200 dark:border-white/8 p-3 flex items-center justify-between text-xs"
                        >
                          <span>
                            {item.quantity}× {item.dish_name}
                          </span>
                          <span className="font-semibold">₹{item.line_total}</span>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setShowMobileDrawer(false);
                          void handleOpenPreview();
                        }}
                        className="w-full rounded-xl bg-orange-500 py-2.5 text-xs font-semibold text-white"
                      >
                        Preview &amp; Confirm · ₹{cart.total}
                      </button>
                    </>
                  )}
                </>
              )}
              {sideTab === 'orders' &&
                orders.map((o) => <OrderTrackerCard key={o.id} order={o} onCancel={handleCancelOrder} compact />)}
              {sideTab === 'safety' &&
                secEvents.slice(0, 12).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-500/25 dark:bg-amber-500/10 p-2.5 text-[11px]"
                  >
                    <div className="font-mono font-semibold">{ev.event_type}</div>
                    <div>{ev.detail}</div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
    </MotionConfig>
  );
}

export default App;
