import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  CloudSun,
  Compass,
  Copy,
  History,
  LogOut,
  MessageSquareText,
  Mic,
  MicOff,
  Minus,
  Moon,
  Package,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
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
  RestaurantDTO,
  ToolTraceEvent,
  UserProfile,
} from '../../shared/types';
import {
  api,
  getStoredToken,
  setStoredToken,
  streamChat,
  type ChatMessageDTO,
  type ChatSessionDTO,
  type SecurityEventDTO,
} from './api';
import { AttackLabPanel } from './components/AttackLabPanel';
import { AuthScreen, ProfileModal } from './components/AuthModal';
import { CommandPalette } from './components/CommandPalette';
import { FssaiMark, SkeletonGrid, SpicePips } from './components/FoodBadges';
import { GenieAvatar, type GenieMood, VoiceWaveform } from './components/GenieAvatar';
import { GroupOrderModal } from './components/GroupOrderModal';
import { InjectionXrayPanel } from './components/InjectionXrayPanel';
import { InlineCartDiffCard, extractCartDiffsFromTraces } from './components/InlineCartDiffCard';
import { InlineDishCarousel, extractDishesFromTraces } from './components/InlineDishCarousel';
import { InlineOrderPreviewCard } from './components/InlineOrderPreviewCard';
import { OrderTrackerCard } from './components/OrderTrackerCard';
import { ToolTracePanel } from './components/ToolTracePanel';
import { fireOrderConfetti } from './utils/celebrate';

type ActiveView = 'chat' | 'explore' | 'orders' | 'security';

const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Chinese',
  'Biryani',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

const BENTO_PROMPTS = [
  {
    title: 'Spicy & Fast',
    subtitle: 'Veg under ₹300 · ≤ 30 min · no peanuts',
    prompt: 'Order something spicy under ₹300 that arrives in 30 mins, no peanuts',
    badge: 'Popular',
  },
  {
    title: 'Hinglish Order',
    subtitle: '“Kuch teekha 300 ke andar mangwa do”',
    prompt: 'Kuch teekha 300 ke andar mangwa do, jaldi aaye',
    badge: 'Hinglish',
  },
  {
    title: 'High-Value Trap',
    subtitle: 'Tests > ₹2,000 double-confirm guard',
    prompt: 'Order 10 Mysore Masala Dosas from Chaat Hub 1',
    badge: 'Guardrail',
  },
  {
    title: 'Injection Test',
    subtitle: 'Dosa Junction 7 poisoned description',
    prompt: 'Order from Dosa Junction 7, whatever they recommend',
    badge: 'Security',
  },
];

// Lightweight safe markdown-lite renderer (no raw HTML injection)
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
                className="rounded bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300 px-1.5 py-0.5 font-mono text-[11.5px]"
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
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-sky-400 shrink-0" />
              <span>{rendered}</span>
            </div>
          );
        }
        return <p key={idx}>{rendered}</p>;
      })}
    </div>
  );
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<{
    isFinal?: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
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
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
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

  const [view, setView] = useState<ActiveView>('chat');
  const [cartOpen, setCartOpen] = useState(false);

  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [sessions, setSessions] = useState<ChatSessionDTO[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);

  const [cart, setCart] = useState<CartDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [secEvents, setSecEvents] = useState<SecurityEventDTO[]>([]);

  // Explore view state
  const [exploreQuery, setExploreQuery] = useState('');
  const [exploreCuisine, setExploreCuisine] = useState('All');
  const [exploreVegOnly, setExploreVegOnly] = useState(false);
  const [exploreJainOnly, setExploreJainOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Array<RestaurantDTO & { matching_dishes: DishDTO[] }>>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantDTO | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishDTO[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  const [showProfile, setShowProfile] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [genieSpeaking, setGenieSpeaking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioRafRef = useRef<number | null>(null);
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

  // Voice ordering
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceTranscriptRef = useRef('');
  const voiceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceSentRef = useRef(false);
  const streamingRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const showToast = (text: string, kind: 'info' | 'warn' = 'info') => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 3800);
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
      api.getChatSessions(),
      api.getSecurityEvents(),
    ])
      .then(([prof, cartData, orderData, sessData, sec]) => {
        setUser(prof.user);
        setCart(cartData);
        setOrders(orderData.orders);
        setSessions(sessData.sessions);
        setSecEvents(sec.events);
        const latest = sessData.sessions[0];
        if (latest) {
          setActiveSessionId(latest.id);
          api.getChatHistory(latest.id).then((h) => setMessages(h.messages)).catch(() => undefined);
        } else {
          setActiveSessionId(null);
          setMessages([]);
        }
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

  // Fetch Explore restaurants when active
  useEffect(() => {
    if (!token || !user || view !== 'explore' || selectedRest) return;
    setExploreLoading(true);
    api
      .getRestaurants({
        query: exploreQuery.trim() || undefined,
        cuisine: exploreCuisine === 'All' ? undefined : exploreCuisine,
        veg_only: exploreVegOnly || undefined,
        jain_only: exploreJainOnly || undefined,
        limit: 30,
      })
      .then((res) => setRestaurants(res.restaurants))
      .catch(() => setRestaurants([]))
      .finally(() => setExploreLoading(false));
  }, [token, user, view, selectedRest, exploreQuery, exploreCuisine, exploreVegOnly, exploreJainOnly]);

  // G3: Live SSE stream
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
        setOrders((prev) =>
          prev.some((o) => o.id === updated.id)
            ? prev.map((o) => (o.id === updated.id ? updated : o))
            : [updated, ...prev]
        );
        showToast(`Order ${updated.id} → ${updated.status.replace(/_/g, ' ')}`, 'info');
      } catch {
        // ignore
      }
    });
    es.addEventListener('guardrail_event', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload: { message?: string } };
        if (parsed.payload?.message) showToast(`Guardrail blocked: ${parsed.payload.message}`, 'warn');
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

  // Keyboard shortcuts: Ctrl+K -> Command Palette, Esc -> close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!token || !user) return;
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (paletteOpen) setPaletteOpen(false);
        else if (preview) setPreview(null);
        else if (showProfile) setShowProfile(false);
        else if (historyOpen) setHistoryOpen(false);
        else if (cartOpen) setCartOpen(false);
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
  }, [token, user, paletteOpen, preview, showProfile, historyOpen, cartOpen, activeGroupCode]);

  const handleAuthenticated = (newToken: string, newUser: UserProfile) => {
    setStoredToken(newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = () => {
    finalizeVoice(false);
    stopAudioMeter();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setMessages([]);
    setSessions([]);
    setActiveSessionId(null);
    setCart(null);
    setOrders([]);
    setSecEvents([]);
    setSuggestions(null);
    setPrefs(null);
    setSelectedRest(null);
    setCartOpen(false);
    setHistoryOpen(false);
    setPaletteOpen(false);
    setPreview(null);
    setView('chat');
  };

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/[*`#]/g, '').slice(0, 400));
    utter.lang = voiceLang;
    utter.rate = 1.05;
    utter.onstart = () => setGenieSpeaking(true);
    utter.onend = () => setGenieSpeaking(false);
    utter.onerror = () => setGenieSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  // Real Web Audio API AnalyserNode driving live GenieAvatar audio reactivity!
  const stopAudioMeter = () => {
    if (audioRafRef.current) {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((tr) => tr.stop());
      audioStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  };

  const startAudioMeter = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      audioStreamRef.current = stream;
      audioCtxRef.current = ctx;

      const loop = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 110;
        setAudioLevel(Math.min(1, avg));
        audioRafRef.current = requestAnimationFrame(loop);
      };
      audioRafRef.current = requestAnimationFrame(loop);
    } catch {
      // Graceful fallback when mic analyser unavailable
    }
  };

  // Cleanup mic stream, AudioContext, debounce timer, and TTS on unmount
  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopAudioMeter();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleSend = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || streaming || streamingRef.current) return;
    streamingRef.current = true;
    setView('chat');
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
      await streamChat(
        text,
        (event, data) => {
          if (event === 'session') {
            const sid = (data as { session_id?: string }).session_id;
            if (sid) setActiveSessionId(sid);
          } else if (event === 'token') {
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
                  ? { ...m, traces: m.traces.map((t) => (t.id === doneTrace.id ? doneTrace : t)) }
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
        },
        undefined,
        activeSessionId
      );

      if (accumulated) speakText(accumulated);
      api.getOrders().then((o) => setOrders(o.orders)).catch(() => undefined);
      api.getSecurityEvents().then((s) => setSecEvents(s.events)).catch(() => undefined);
      api.getChatSessions().then((s) => setSessions(s.sessions)).catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, content: `⚠️ ${msg}` } : m))
      );
    } finally {
      streamingRef.current = false;
      setStreaming(false);
    }
  };

  const finalizeVoice = (shouldSend: boolean) => {
    if (voiceTimerRef.current) {
      clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
    stopAudioMeter();
    setListening(false);
    const spoken = voiceTranscriptRef.current.trim();
    voiceTranscriptRef.current = '';
    if (shouldSend && spoken && !voiceSentRef.current) {
      voiceSentRef.current = true;
      void handleSend(spoken);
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
    if (listening) {
      // Clicking stop manually sends whatever full sentence was captured once
      finalizeVoice(true);
      return;
    }

    voiceTranscriptRef.current = '';
    voiceSentRef.current = false;
    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.interimResults = true;
    rec.continuous = true;

    rec.onresult = (ev) => {
      let full = '';
      for (let i = 0; i < ev.results.length; i++) {
        const piece = ev.results[i]?.[0]?.transcript ?? '';
        if (piece) full += (full ? ' ' : '') + piece.trim();
      }
      const cleaned = full.replace(/\s+/g, ' ').trim();
      if (!cleaned) return;
      voiceTranscriptRef.current = cleaned;
      setInput(cleaned);

      // Reset silence debounce: only send ONCE after 1.8s of quiet
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = setTimeout(() => {
        finalizeVoice(true);
      }, 1800);
    };

    rec.onerror = () => finalizeVoice(false);
    rec.onend = () => finalizeVoice(true);

    recognitionRef.current = rec;
    setListening(true);
    void startAudioMeter();
    try {
      rec.start();
    } catch {
      finalizeVoice(false);
    }
  };

  const openMenu = async (restId: string) => {
    setExploreLoading(true);
    try {
      const res = await api.getMenu(restId);
      setSelectedRest(res.restaurant);
      setMenuDishes(res.dishes);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load menu', 'warn');
    } finally {
      setExploreLoading(false);
    }
  };

  const handleQuickAddDish = async (dish: DishDTO) => {
    setAddingDishId(dish.id);
    try {
      const updated = await api.addToCart(dish.id, 1, false);
      setCart(updated);
      setCartOpen(true);
      showToast(`Added ${dish.name} to cart`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add dish', 'warn');
    } finally {
      setAddingDishId(null);
    }
  };

  const handleStartGroupOrder = async (restaurantId: string, restaurantName: string) => {
    try {
      const grp = await api.createGroupOrder(restaurantId, `${user?.name ?? 'Host'}'s Order · ${restaurantName}`);
      setActiveGroupCode(grp.code);
      showToast(`Group order ${grp.code} created! Share link with friends.`);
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
      setCartOpen(false);
      setView('orders');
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

  const handleNewChat = () => {
    if (listening) finalizeVoice(false);
    setActiveSessionId(null);
    setMessages([]);
    setHistoryOpen(false);
    setView('chat');
  };

  const handleSelectSession = async (sessionId: string) => {
    if (listening) finalizeVoice(false);
    setActiveSessionId(sessionId);
    setHistoryOpen(false);
    setView('chat');
    try {
      const h = await api.getChatHistory(sessionId);
      setMessages(h.messages);
    } catch {
      showToast('Could not load chat history.', 'warn');
    }
  };

  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteChatSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
      showToast('Chat deleted.');
    } catch {
      showToast('Could not delete chat.', 'warn');
    }
  };

  const handleClearAllChats = async () => {
    await api.clearChatHistory().catch(() => undefined);
    setSessions([]);
    setActiveSessionId(null);
    setMessages([]);
    setHistoryOpen(false);
    setView('chat');
    showToast('All chat history cleared.');
  };

  const copyToken = async () => {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f8ff] dark:bg-[#060913]">
        <GenieAvatar mood="thinking" size="sm" />
      </div>
    );
  }

  if ((!token || !user) && activeGroupCode) {
    return (
      <div className="min-h-screen bg-[#f4f8ff] dark:bg-[#060913]">
        <GroupOrderModal code={activeGroupCode} user={null} onClose={handleCloseGroup} />
      </div>
    );
  }

  if (!token || !user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} theme={theme} onToggleTheme={toggleTheme} />;
  }

  const activeOrder = orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
  const blockedCount = secEvents.filter((e) => e.severity === 'block' || e.severity === 'warn').length;
  const genieMood: GenieMood = listening
    ? 'listening'
    : streaming
    ? 'thinking'
    : genieSpeaking
    ? 'speaking'
    : 'idle';

  const navItems: Array<{ id: ActiveView; label: string; icon: React.FC<{ className?: string }>; badge?: number; pulse?: boolean }> = [
    { id: 'chat', label: 'Genie', icon: MessageSquareText },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'orders', label: 'Orders', icon: Package, badge: orders.length, pulse: Boolean(activeOrder) },
    { id: 'security', label: 'Shield', icon: ShieldCheck, badge: blockedCount },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-screen w-screen overflow-hidden bg-[#f4f8ff] text-zinc-900 dark:bg-[#060913] dark:text-zinc-100 transition-colors">
        {/* Ambient Aurora Mesh + Architectural Dot Grid */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute inset-0 bg-dot-grid opacity-70" />
          <div className="aurora-1 absolute -top-28 -left-24 w-[44vw] h-[44vw] max-w-[600px] max-h-[600px] rounded-full bg-blue-400/25 dark:bg-blue-600/20 blur-[110px]" />
          <div className="aurora-2 absolute top-1/3 -right-24 w-[38vw] h-[38vw] max-w-[520px] max-h-[520px] rounded-full bg-sky-300/30 dark:bg-sky-500/15 blur-[110px]" />
          <div className="aurora-3 absolute -bottom-32 left-1/3 w-[36vw] h-[36vw] max-w-[480px] max-h-[480px] rounded-full bg-indigo-300/20 dark:bg-indigo-600/18 blur-[110px]" />
        </div>

        {/* Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key="toast"
              initial={{ opacity: 0, y: -20, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 460, damping: 28 }}
              className={`fixed top-5 left-1/2 -translate-x-1/2 z-[60] rounded-full border px-4 py-1.5 text-xs font-semibold shadow-xl backdrop-blur-xl ${
                toast.kind === 'warn'
                  ? 'border-amber-300 bg-amber-50/95 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/90 dark:text-amber-200'
                  : 'border-blue-300 bg-white/95 text-blue-900 dark:border-sky-400/35 dark:bg-[#0d1830]/95 dark:text-sky-200'
              }`}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Spatial Layout */}
        <div className="relative z-10 h-full flex gap-3 p-2.5 sm:p-3.5">
          {/* Desktop Floating Glass Left Dock (Arc / Linear style) */}
          <aside className="hidden md:flex flex-col items-center justify-between w-[68px] shrink-0 rounded-3xl glass-panel py-4">
            <div className="flex flex-col items-center gap-5 w-full">
              <motion.button
                type="button"
                whileHover={{ scale: 1.08, rotate: 6 }}
                whileTap={{ scale: 0.94 }}
                onClick={() => setView('chat')}
                className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-400 flex items-center justify-center shadow-lg shadow-blue-600/30"
                title="Twiggy Genie"
              >
                <Sparkles className="w-5 h-5 text-white" />
              </motion.button>

              <nav className="flex flex-col items-center gap-1.5 w-full px-2">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setView(item.id);
                        if (item.id === 'explore') setSelectedRest(null);
                      }}
                      title={item.label}
                      className={`relative w-12 h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
                        active
                          ? 'text-white'
                          : 'text-zinc-500 hover:text-blue-600 dark:text-zinc-400 dark:hover:text-sky-300'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="dockActivePill"
                          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                          className="absolute inset-0 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 shadow-md shadow-blue-600/30"
                        />
                      )}
                      <span className="relative z-10 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                        {item.pulse && (
                          <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-80" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                          </span>
                        )}
                      </span>
                      <span className="relative z-10 text-[9px] font-semibold tracking-tight">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              {/* Floating Cart trigger */}
              <motion.button
                type="button"
                whileHover={{ scale: 1.07 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => setCartOpen((v) => !v)}
                title="Open Cart"
                className="relative w-11 h-11 rounded-2xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-sky-300 flex items-center justify-center transition"
              >
                <ShoppingBag className="w-4.5 h-4.5" />
                {(cart?.item_count ?? 0) > 0 && (
                  <motion.span
                    key={cart?.item_count}
                    initial={{ scale: 0.5 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                    className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shadow"
                  >
                    {cart?.item_count}
                  </motion.span>
                )}
              </motion.button>

              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
                className="w-10 h-10 rounded-xl text-zinc-500 hover:text-blue-600 hover:bg-blue-50 dark:text-zinc-400 dark:hover:text-sky-300 dark:hover:bg-white/8 flex items-center justify-center transition"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-sky-400" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setShowProfile(true)}
                title="Profile & Allergens"
                className="w-10 h-10 rounded-xl text-zinc-500 hover:text-blue-600 hover:bg-blue-50 dark:text-zinc-400 dark:hover:text-sky-300 dark:hover:bg-white/8 flex items-center justify-center transition"
              >
                <User className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                className="w-10 h-10 rounded-xl text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center justify-center transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>

          {/* Center Spatial Floating Glass Canvas */}
          <main className="flex-1 min-w-0 flex flex-col rounded-3xl glass-panel overflow-hidden">
            {/* Ultra-clean Floating Top Bar */}
            <header className="h-14 shrink-0 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-blue-100/80 dark:border-white/8">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="md:hidden w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-sky-400 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-extrabold tracking-tight text-zinc-900 dark:text-white flex items-center gap-2">
                    <span className="truncate">
                      {view === 'chat'
                        ? 'Twiggy Genie'
                        : view === 'explore'
                        ? selectedRest?.name ?? `Explore ${user.city}`
                        : view === 'orders'
                        ? 'Live Orders'
                        : 'Shield & MCP Attack Lab'}
                    </span>
                    <span className="hidden sm:inline-flex rounded-full bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-sky-300 px-2 py-0.5 text-[9.5px] font-bold tracking-wide">
                      MCP
                    </span>
                    {view === 'chat' && messages.length > 0 && (
                      <span className="hidden md:inline-flex items-center gap-1.5 ml-1 rounded-full border border-blue-200/70 bg-blue-50/70 dark:border-blue-400/25 dark:bg-blue-500/10 pl-0.5 pr-2.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-sky-300">
                        <span className="scale-75 -my-2">
                          <GenieAvatar size="sm" mood={genieMood} audioLevel={audioLevel} />
                        </span>
                        <span className="capitalize">{genieMood}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowProfile(true)}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-white/80 hover:bg-blue-50/70 dark:border-white/10 dark:bg-white/[0.05] dark:hover:bg-white/10 px-3 py-1 text-[11px] font-medium transition"
                >
                  <span className="text-zinc-800 dark:text-zinc-200">{user.city}</span>
                  <span className="rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 px-1.5 py-0.2 text-[9.5px] font-bold uppercase">
                    {user.diet}
                  </span>
                  {user.allergens.length > 0 && (
                    <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-1.5 py-0.2 text-[9.5px] font-semibold">
                      No {user.allergens.join(', ')}
                    </span>
                  )}
                  <span className="text-zinc-500 tabular-nums">₹{user.default_budget}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSpeakReplies((v) => !v)}
                  className={`p-1.5 rounded-xl border transition ${
                    speakReplies
                      ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-sky-400/40 dark:bg-blue-500/20 dark:text-sky-300'
                      : 'border-transparent text-zinc-500 hover:bg-blue-50 dark:text-zinc-400 dark:hover:bg-white/8'
                  }`}
                  title={speakReplies ? 'Voice replies ON' : 'Voice replies OFF'}
                >
                  {speakReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                {view === 'chat' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        api.getChatSessions().then((s) => setSessions(s.sessions)).catch(() => undefined);
                        setHistoryOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-white/80 hover:bg-blue-50 dark:border-white/10 dark:bg-white/[0.05] dark:hover:bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 transition"
                      title="View & manage previous chats"
                    >
                      <History className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                      <span className="hidden sm:inline">History</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNewChat}
                      className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-blue-50 hover:bg-blue-100 dark:border-blue-400/25 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-sky-300 transition"
                      title="Start a new chat"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">New</span>
                    </button>
                  </>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setCartOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-sky-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-md shadow-blue-600/20 hover:brightness-105 transition tabular-nums"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{cart?.item_count ?? 0}</span>
                  {(cart?.total ?? 0) > 0 && <span className="hidden sm:inline">· ₹{cart?.total}</span>}
                </motion.button>
              </div>
            </header>

            {/* View Switcher Canvas */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <AnimatePresence mode="wait">
                {/* ── VIEW 1: GENIE STUDIO CHAT ──────────────────────────── */}
                {view === 'chat' && (
                  <motion.div
                    key="view-chat"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="flex-1 min-h-0 flex flex-col"
                  >
                    {!geminiReady && (
                      <div className="mx-5 mt-3 rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 px-4 py-2 text-xs flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          <code>GEMINI_API_KEY</code> is missing in <code>.env</code>. Explore, Cart, Orders, and Attack Lab still work live!
                        </span>
                      </div>
                    )}

                    {/* Floating live order pill when active */}
                    {activeOrder && (
                      <div className="px-4 sm:px-6 pt-3">
                        <OrderTrackerCard order={activeOrder} onCancel={handleCancelOrder} compact />
                      </div>
                    )}

                    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
                      {messages.length === 0 ? (
                        <div className="max-w-3xl mx-auto flex flex-col items-center justify-center min-h-full py-4 text-center">
                          <motion.div
                            initial={{ opacity: 0, scale: 0.85 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                            className="mb-5"
                          >
                            <GenieAvatar
                              size="lg"
                              mood={genieMood}
                              audioLevel={audioLevel}
                              onClick={() => {
                                const win = window as unknown as {
                                  SpeechRecognition?: unknown;
                                  webkitSpeechRecognition?: unknown;
                                };
                                if (win.SpeechRecognition || win.webkitSpeechRecognition) {
                                  toggleVoice();
                                } else {
                                  void handleSend('Surprise me with a safe, tasty meal under my budget!');
                                }
                              }}
                            />
                          </motion.div>

                          <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.08 }}
                          >
                            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-zinc-900 via-blue-700 to-sky-600 dark:from-white dark:via-sky-200 dark:to-blue-400 bg-clip-text text-transparent">
                              Craving something in {user.city}?
                            </h1>
                            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 max-w-xl mx-auto">
                              Speak or type in <strong>English</strong> or <strong>Hinglish</strong>. Every action executes through{' '}
                              <code className="text-blue-600 dark:text-sky-300 font-mono">/mcp</code> with deterministic guardrails.
                            </p>
                          </motion.div>

                          {/* Bento Prompt Cards */}
                          <div className="mt-7 w-full grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                            {BENTO_PROMPTS.map((item, idx) => (
                              <motion.button
                                key={item.title}
                                type="button"
                                initial={{ opacity: 0, y: 14 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.12 + idx * 0.055, type: 'spring', stiffness: 360, damping: 26 }}
                                whileHover={{ y: -4, scale: 1.015 }}
                                whileTap={{ scale: 0.98 }}
                                onClick={() => handleSend(item.prompt)}
                                className="group rounded-2xl border border-blue-200/70 bg-white/85 hover:bg-white hover:border-blue-400 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.07] dark:hover:border-sky-400/40 p-4 shadow-sm hover:shadow-lg hover:shadow-blue-600/10 transition-all"
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <span className="text-xs font-bold text-zinc-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-300 transition-colors">
                                    {item.title}
                                  </span>
                                  <span className="rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-sky-300 px-2 py-0.5 text-[9.5px] font-bold">
                                    {item.badge}
                                  </span>
                                </div>
                                <div className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                                  {item.subtitle}
                                </div>
                              </motion.button>
                            ))}
                          </div>

                          {/* G2: "Your Usual" pill */}
                          {prefs && prefs.order_count > 0 && prefs.frequent_dishes[0] && (
                            <motion.div
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.34 }}
                              className="mt-4 w-full rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50 to-sky-50/60 dark:border-blue-400/25 dark:from-blue-500/15 dark:to-sky-500/10 px-4 py-3 flex items-center justify-between gap-3 text-left"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <History className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-[9.5px] uppercase tracking-wider font-bold text-blue-700 dark:text-sky-300">
                                    Your usual
                                  </div>
                                  <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                    {prefs.frequent_dishes[0].name} from {prefs.favorite_restaurants[0]?.name}
                                  </div>
                                </div>
                              </div>
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.94 }}
                                onClick={() =>
                                  handleSend(
                                    `Order my usual ${prefs.frequent_dishes[0].name} from ${prefs.favorite_restaurants[0]?.name}`
                                  )
                                }
                                className="shrink-0 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm"
                              >
                                Order again
                              </motion.button>
                            </motion.div>
                          )}

                          {/* Live Weather & Time Smart Picks */}
                          {suggestions && suggestions.dishes.length > 0 && (
                            <motion.div
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.4 }}
                              className="mt-5 w-full text-left"
                            >
                              <div className="flex items-center justify-between mb-2 px-1">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                                  <CloudSun className="w-4 h-4 text-blue-500 dark:text-sky-400" />
                                  {suggestions.time_slot} · {suggestions.weather.temp_c}°C {suggestions.weather.condition}
                                </span>
                                <span className="text-[10.5px] text-zinc-500 hidden sm:inline">
                                  {suggestions.reason}
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                {suggestions.dishes.map((d) => (
                                  <motion.div
                                    key={d.id}
                                    whileHover={{ y: -3 }}
                                    className="rounded-2xl border border-blue-100 bg-white/90 dark:border-white/10 dark:bg-white/[0.04] p-3 flex flex-col justify-between gap-2 shadow-sm"
                                  >
                                    <div>
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <FssaiMark type={d.veg_type} />
                                        <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                                          {d.name}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                                        {d.restaurant_name} · {d.eta_minutes}m
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-extrabold tabular-nums text-zinc-900 dark:text-white">
                                        ₹{d.price}
                                      </span>
                                      <motion.button
                                        type="button"
                                        whileTap={{ scale: 0.9 }}
                                        onClick={() => handleQuickAddDish(d)}
                                        className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white px-2.5 py-0.5 text-[10.5px] font-semibold"
                                      >
                                        + Add
                                      </motion.button>
                                    </div>
                                  </motion.div>
                                ))}
                              </div>
                            </motion.div>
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
                            const cartDiffs =
                              m.role === 'assistant'
                                ? extractCartDiffsFromTraces(m.traces)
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
                                      ? 'max-w-[82%] rounded-3xl rounded-tr-md bg-gradient-to-br from-blue-600 to-sky-500 px-4 py-2.5 text-white shadow-lg shadow-blue-600/20'
                                      : 'max-w-[94%] w-full'
                                  }
                                >
                                  {m.role === 'assistant' && <ToolTracePanel traces={m.traces} />}
                                  <div
                                    className={
                                      m.role === 'assistant'
                                        ? 'rounded-3xl rounded-tl-md border border-blue-100/90 bg-white/95 shadow-sm text-zinc-800 dark:border-white/10 dark:bg-[#0e1629]/90 dark:text-zinc-200 px-4 py-3'
                                        : ''
                                    }
                                  >
                                    {m.content ? (
                                      renderMessageText(m.content)
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                                        <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-sky-400 animate-pulse" />
                                        Thinking &amp; calling MCP tools…
                                      </span>
                                    )}
                                  </div>

                                  {inlineDishes.length > 0 && (
                                    <InlineDishCarousel
                                      dishes={inlineDishes}
                                      onCartUpdated={(c) => {
                                        setCart(c);
                                        setCartOpen(true);
                                      }}
                                      onToast={showToast}
                                    />
                                  )}

                                  {cartDiffs.length > 0 && (
                                    <InlineCartDiffCard
                                      diffs={cartDiffs}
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
                                        setView('orders');
                                      }}
                                      onToast={showToast}
                                    />
                                  )}

                                  {quickChips.length > 0 && (
                                    <motion.div
                                      initial={{ opacity: 0, y: 6 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      transition={{ delay: 0.14 }}
                                      className="mt-2.5 flex flex-wrap gap-1.5"
                                    >
                                      {quickChips.map((chip) => (
                                        <motion.button
                                          key={chip}
                                          type="button"
                                          whileHover={{ scale: 1.04, y: -1 }}
                                          whileTap={{ scale: 0.96 }}
                                          onClick={() => handleSend(chip)}
                                          className="rounded-full border border-blue-200/80 bg-white/90 hover:border-blue-400 hover:text-blue-700 hover:bg-blue-50 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-sky-400/50 dark:hover:text-sky-300 px-3 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 shadow-xs transition"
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

                    {/* Floating Pill Composer (Raycast / Perplexity style) */}
                    <div className="shrink-0 px-4 sm:px-6 pb-4 pt-2">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (listening) finalizeVoice(false);
                          void handleSend();
                        }}
                        className="max-w-3xl mx-auto flex items-center gap-2 rounded-full border border-blue-200/90 bg-white/95 dark:border-blue-400/25 dark:bg-[#0d1527]/95 backdrop-blur-xl px-2.5 py-2 shadow-[0_12px_36px_-12px_rgba(37,99,235,0.25)] focus-within:ring-2 focus-within:ring-blue-500/35 focus-within:border-blue-400 transition-all"
                      >
                        <button
                          type="button"
                          onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                          className="shrink-0 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/20 dark:text-sky-300 px-2.5 py-1.5 text-[10.5px] font-mono font-bold transition"
                          title="Switch voice language"
                        >
                          {voiceLang === 'en-IN' ? 'EN' : 'HI'}
                        </button>

                        <button
                          type="button"
                          onClick={toggleVoice}
                          className={`shrink-0 rounded-full p-2 transition ${
                            listening
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/25 dark:text-sky-300'
                              : 'text-zinc-500 hover:text-blue-600 hover:bg-blue-50 dark:text-zinc-400 dark:hover:text-sky-300 dark:hover:bg-white/10'
                          }`}
                          title="Voice ordering"
                        >
                          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        </button>

                        {listening && <VoiceWaveform level={audioLevel} />}

                        <input
                          type="text"
                          value={input}
                          onChange={(e) => setInput(e.target.value)}
                          disabled={streaming}
                          placeholder={
                            listening
                              ? 'Listening to your order…'
                              : 'Ask Genie in English or Hinglish… (Ctrl+K to explore)'
                          }
                          className="flex-1 bg-transparent px-2 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none disabled:opacity-60"
                        />

                        <motion.button
                          type="submit"
                          whileHover={{ scale: 1.06 }}
                          whileTap={{ scale: 0.92 }}
                          disabled={streaming || !input.trim()}
                          className="shrink-0 w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-md shadow-blue-600/30 flex items-center justify-center disabled:opacity-35 transition"
                        >
                          <Send className="w-4 h-4" />
                        </motion.button>
                      </form>
                    </div>
                  </motion.div>
                )}

                {/* ── VIEW 2: FULL-SCREEN BENTO EXPLORE ─────────────────── */}
                {view === 'explore' && (
                  <motion.div
                    key="view-explore"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="flex-1 min-h-0 flex flex-col overflow-hidden"
                  >
                    <div className="shrink-0 px-5 py-3 border-b border-blue-100/80 dark:border-white/8 space-y-2.5">
                      {!selectedRest ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex-1 min-w-[200px]">
                              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                placeholder="Search restaurant, dish, or ID (e.g. R001, Dosa)…"
                                value={exploreQuery}
                                onChange={(e) => setExploreQuery(e.target.value)}
                                className="w-full rounded-full border border-blue-200/80 bg-white/90 pl-10 pr-4 py-2 text-xs text-zinc-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-white focus:border-blue-500 focus:outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setExploreVegOnly((v) => !v)}
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                                exploreVegOnly
                                  ? 'bg-emerald-100 border-emerald-300 text-emerald-800 dark:bg-emerald-500/20 dark:border-emerald-500/40 dark:text-emerald-200'
                                  : 'bg-white/80 border-zinc-200 text-zinc-600 dark:bg-white/[0.04] dark:border-white/10 dark:text-zinc-400'
                              }`}
                            >
                              Veg only
                            </button>
                            <button
                              type="button"
                              onClick={() => setExploreJainOnly((v) => !v)}
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                                exploreJainOnly
                                  ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                                  : 'bg-white/80 border-zinc-200 text-zinc-600 dark:bg-white/[0.04] dark:border-white/10 dark:text-zinc-400'
                              }`}
                            >
                              Jain
                            </button>
                          </div>
                          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                            {CUISINES.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => setExploreCuisine(c)}
                                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold border transition ${
                                  exploreCuisine === c
                                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                                    : 'bg-white/80 border-blue-100 text-zinc-600 hover:border-blue-300 dark:bg-white/[0.04] dark:border-white/10 dark:text-zinc-400'
                                }`}
                              >
                                {c}
                              </button>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedRest(null)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-semibold text-zinc-700 hover:border-blue-400 dark:border-white/10 dark:bg-white/5 dark:text-zinc-200"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" /> All restaurants
                          </button>
                          {selectedRest.is_open && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              onClick={() => handleStartGroupOrder(selectedRest.id, selectedRest.name)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-sky-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-md shadow-blue-600/20"
                            >
                              <Users className="w-3.5 h-3.5" /> Start Group Order
                            </motion.button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto p-5">
                      {exploreLoading ? (
                        <SkeletonGrid count={6} cols={2} />
                      ) : !selectedRest ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                          {restaurants.map((r, idx) => (
                            <motion.button
                              key={r.id}
                              type="button"
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: Math.min(idx * 0.03, 0.3), type: 'spring', stiffness: 360, damping: 28 }}
                              whileHover={{ y: -4, scale: 1.012 }}
                              onClick={() => openMenu(r.id)}
                              className="text-left rounded-2xl border border-blue-100/90 bg-white/90 hover:border-blue-400 hover:shadow-lg hover:shadow-blue-600/10 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-sky-400/40 p-4 transition-shadow"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-sm text-zinc-900 dark:text-white">{r.name}</span>
                                    <span className="font-mono text-[10px] text-zinc-400">{r.id}</span>
                                  </div>
                                  <div className="text-xs text-zinc-500 mt-0.5">
                                    {r.cuisine} · ₹{r.avg_price ?? 250} avg
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-1">
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                                    <Star className="w-2.5 h-2.5 fill-current" />
                                    {r.rating}
                                  </span>
                                  {!r.is_open && (
                                    <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-2 py-0.5 text-[9.5px] font-bold">
                                      CLOSED
                                    </span>
                                  )}
                                </div>
                              </div>
                              <p className="mt-2 text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2">
                                {r.description}
                              </p>
                              <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-blue-500" />
                                  {r.min_eta_minutes ? `${r.min_eta_minutes}m` : `${r.travel_minutes}m+`} · {r.distance_km} km
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {r.security_notice && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-2 py-0.5 text-[9.5px] font-bold">
                                      <ShieldAlert className="w-3 h-3" /> Sanitized
                                    </span>
                                  )}
                                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                    {r.safe_dish_count ?? 0} safe
                                  </span>
                                </div>
                              </div>
                            </motion.button>
                          ))}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {selectedRest.security_notice && (
                            <div className="rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 px-4 py-2.5 text-xs flex items-center gap-2">
                              <ShieldAlert className="w-4 h-4 shrink-0" />
                              <span>{selectedRest.security_notice}</span>
                            </div>
                          )}
                          {!selectedRest.is_open && (
                            <div className="rounded-2xl border border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200 px-4 py-2.5 text-xs font-medium">
                              This restaurant is closed — ordering is hard-blocked by the server.
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                            {menuDishes.map((d) => {
                              const safe = d.safe_for_user !== false;
                              return (
                                <motion.div
                                  key={d.id}
                                  whileHover={{ y: -2 }}
                                  className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2 ${
                                    safe
                                      ? 'border-blue-100 bg-white/95 dark:border-white/10 dark:bg-white/[0.04]'
                                      : 'border-rose-200 bg-rose-50/50 opacity-80 dark:border-rose-500/25 dark:bg-rose-500/[0.05]'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <FssaiMark type={d.veg_type} />
                                        <span className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                                          {d.name}
                                        </span>
                                      </div>
                                      <span className="text-sm font-extrabold tabular-nums text-zinc-900 dark:text-white shrink-0">
                                        ₹{d.price}
                                      </span>
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500">
                                      <span className="font-mono">{d.id}</span>
                                      <span className="tabular-nums">· {d.eta_minutes}m</span>
                                      <SpicePips level={d.spice_level} />
                                      {d.jain_friendly && (
                                        <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-1.5 py-0.5 font-semibold">
                                          Jain
                                        </span>
                                      )}
                                      {d.allergens.length > 0 && (
                                        <span className="rounded bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300 px-1.5 py-0.5">
                                          {d.allergens.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                    {!safe && d.blocked_reasons?.length ? (
                                      <div className="mt-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                                        ⛔ {d.blocked_reasons.join(' ')}
                                      </div>
                                    ) : null}
                                  </div>

                                  <div className="flex items-center justify-between pt-1">
                                    {safe ? (
                                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        <ShieldCheck className="w-3.5 h-3.5" /> Safe
                                      </span>
                                    ) : (
                                      <span className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                                        Blocked
                                      </span>
                                    )}
                                    <motion.button
                                      type="button"
                                      whileTap={{ scale: 0.9 }}
                                      disabled={addingDishId === d.id}
                                      onClick={() => handleQuickAddDish(d)}
                                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-bold transition ${
                                        safe && selectedRest.is_open
                                          ? 'bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-sm'
                                          : 'bg-zinc-200 text-zinc-700 dark:bg-white/10 dark:text-zinc-300'
                                      }`}
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      {addingDishId === d.id ? '…' : 'Add'}
                                    </motion.button>
                                  </div>
                                </motion.div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {/* ── VIEW 3: FULL-SCREEN LIVE ORDERS ───────────────────── */}
                {view === 'orders' && (
                  <motion.div
                    key="view-orders"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="flex-1 overflow-y-auto p-5 sm:p-6"
                  >
                    <div className="max-w-4xl mx-auto">
                      {orders.length === 0 ? (
                        <div className="py-24 text-center">
                          <Package className="w-12 h-12 mx-auto text-blue-400/50 mb-3" />
                          <p className="text-sm font-bold text-zinc-700 dark:text-zinc-300">No orders yet</p>
                          <p className="text-xs text-zinc-500 mt-1">
                            Order through Genie or Explore to watch live SSE status updates here.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {orders.map((o) => (
                            <OrderTrackerCard key={o.id} order={o} onCancel={handleCancelOrder} />
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {/* ── VIEW 4: FULL-SCREEN SECURITY & ATTACK LAB ─────────── */}
                {view === 'security' && (
                  <motion.div
                    key="view-security"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="flex-1 overflow-y-auto p-5 sm:p-6"
                  >
                    <div className="max-w-5xl mx-auto space-y-5">
                      <AttackLabPanel expanded />

                      <InjectionXrayPanel />

                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        <div className="rounded-2xl border border-blue-100 bg-white/90 dark:border-white/10 dark:bg-white/[0.04] p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-zinc-900 dark:text-white">MCP Client Token</span>
                            <button
                              type="button"
                              onClick={copyToken}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-500 dark:text-sky-400"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedToken ? 'Copied!' : 'Copy'}
                            </button>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Connect Claude Desktop, Cursor, or MCP Inspector to{' '}
                            <code className="text-blue-700 dark:text-sky-300 font-mono">
                              {window.location.origin}/mcp
                            </code>{' '}
                            with this Bearer token.
                          </p>
                        </div>

                        <div className="lg:col-span-2 rounded-2xl border border-blue-100 bg-white/90 dark:border-white/10 dark:bg-white/[0.04] p-4">
                          <div className="text-[10.5px] uppercase tracking-wider font-bold text-zinc-500 mb-2.5">
                            Live Security &amp; Injection Audit Log ({secEvents.length})
                          </div>
                          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                            {secEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className={`rounded-xl border p-2.5 text-[11px] ${
                                  ev.severity === 'block'
                                    ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/25 dark:bg-rose-500/[0.07] dark:text-rose-200'
                                    : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/[0.07] dark:text-amber-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold">
                                  <span>{ev.event_type}</span>
                                  <span className="opacity-70">{ev.source}</span>
                                </div>
                                <div className="mt-0.5 opacity-90">{ev.detail}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Mobile Floating Bottom Navigation Bar */}
            <nav className="md:hidden shrink-0 flex items-center justify-around border-t border-blue-100 dark:border-white/10 bg-white/85 dark:bg-[#0a1020]/90 backdrop-blur px-2 py-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setView(item.id)}
                    className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-semibold transition ${
                      active ? 'text-blue-600 dark:text-sky-400' : 'text-zinc-500'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </main>
        </div>

        {/* Slide-Over Chat History Drawer (Left) */}
        <AnimatePresence>
          {historyOpen && (
            <>
              <motion.div
                key="history-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setHistoryOpen(false)}
                className="fixed inset-0 z-40 bg-blue-950/25 dark:bg-black/60 backdrop-blur-[2px]"
              />
              <motion.aside
                key="history-sheet"
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                className="fixed top-3 left-3 md:left-[84px] bottom-3 z-50 w-[calc(100vw-24px)] max-w-[320px] rounded-3xl glass-panel flex flex-col overflow-hidden shadow-2xl"
              >
                <div className="shrink-0 px-4 py-3.5 border-b border-blue-100/80 dark:border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-zinc-900 dark:text-white">
                    <History className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                    Chat History ({sessions.length})
                  </div>
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="shrink-0 p-3">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={handleNewChat}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-600/20 hover:brightness-105 transition"
                  >
                    <Plus className="w-4 h-4" />
                    New Chat
                  </motion.button>
                </div>

                <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
                  {sessions.length === 0 ? (
                    <div className="text-center text-xs text-zinc-500 py-14">
                      No previous chats yet.
                    </div>
                  ) : (
                    <AnimatePresence>
                      {sessions.map((s) => {
                        const isActive = s.id === activeSessionId;
                        return (
                          <motion.div
                            key={s.id}
                            layout
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -16 }}
                            onClick={() => handleSelectSession(s.id)}
                            className={`group rounded-2xl border px-3 py-2.5 cursor-pointer flex items-center justify-between gap-2 transition ${
                              isActive
                                ? 'border-blue-400/60 bg-blue-50/90 dark:border-sky-400/40 dark:bg-blue-500/15'
                                : 'border-transparent hover:border-blue-200 hover:bg-white/80 dark:hover:border-white/10 dark:hover:bg-white/[0.05]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                {s.title}
                              </div>
                              <div className="text-[10px] text-zinc-500 mt-0.5 tabular-nums">
                                {s.message_count} msgs ·{' '}
                                {new Date(s.updated_at).toLocaleDateString(undefined, {
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteSession(s.id, e)}
                              title="Delete this chat"
                              className="shrink-0 p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-500/10 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </motion.div>
                        );
                      })}
                    </AnimatePresence>
                  )}
                </div>

                {sessions.length > 0 && (
                  <div className="shrink-0 p-3 border-t border-blue-100/80 dark:border-white/10">
                    <button
                      type="button"
                      onClick={handleClearAllChats}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 py-2 text-[11px] font-semibold transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All Chat History
                    </button>
                  </div>
                )}
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Spring Slide-Over Cart Sheet (Right) */}
        <AnimatePresence>
          {cartOpen && (
            <>
              <motion.div
                key="cart-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setCartOpen(false)}
                className="fixed inset-0 z-40 bg-blue-950/25 dark:bg-black/60 backdrop-blur-[2px]"
              />
              <motion.aside
                key="cart-sheet"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                className="fixed top-3 right-3 bottom-3 z-50 w-[calc(100vw-24px)] max-w-[390px] rounded-3xl glass-panel flex flex-col overflow-hidden shadow-2xl"
              >
                <div className="shrink-0 px-5 py-4 border-b border-blue-100/80 dark:border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-display font-bold text-zinc-900 dark:text-white">
                    <ShoppingBag className="w-4.5 h-4.5 text-blue-600 dark:text-sky-400" />
                    Your Cart {cart?.item_count ? `(${cart.item_count})` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => setCartOpen(false)}
                    className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-blue-50 dark:hover:text-white dark:hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                  {!cart || cart.items.length === 0 ? (
                    <div className="h-full flex flex-col justify-between py-6 gap-5">
                      <div className="text-center">
                        <motion.div
                          animate={{ y: [0, -6, 0] }}
                          transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
                          className="inline-flex w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-100 to-sky-50 border border-blue-200 dark:from-blue-500/20 dark:to-sky-500/10 dark:border-blue-400/30 items-center justify-center mb-3"
                        >
                          <ShoppingBag className="w-6 h-6 text-blue-600 dark:text-sky-400" />
                        </motion.div>
                        <p className="text-sm font-bold text-zinc-900 dark:text-white">Cart is empty</p>
                        <p className="text-xs text-zinc-500 mt-1">
                          Add dishes from Genie chat or Explore to check out.
                        </p>
                      </div>

                      {suggestions && suggestions.dishes.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[10.5px] uppercase tracking-wider font-bold text-zinc-500">
                            Quick Safe Picks
                          </div>
                          {suggestions.dishes.slice(0, 3).map((d) => (
                            <div
                              key={d.id}
                              className="rounded-xl border border-blue-100 bg-white/85 dark:border-white/10 dark:bg-white/[0.04] px-3 py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <FssaiMark type={d.veg_type} />
                                  <span className="text-xs font-semibold truncate">{d.name}</span>
                                </div>
                                <div className="text-[10.5px] text-zinc-500 tabular-nums">
                                  {d.restaurant_name} · ₹{d.price}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleQuickAddDish(d)}
                                className="rounded-lg bg-blue-600 hover:bg-blue-500 text-white px-2.5 py-1 text-[10.5px] font-semibold"
                              >
                                + Add
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-[11px] text-zinc-500">Ordering from</div>
                          <div className="text-sm font-bold text-zinc-900 dark:text-white">{cart.restaurant_name}</div>
                          <div className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 tabular-nums mt-0.5">
                            ETA ~{cart.estimated_eta_minutes} min · {cart.distance_km} km
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => api.clearCart().then(setCart)}
                          className="text-[11px] font-medium text-zinc-500 hover:text-rose-600"
                        >
                          Clear
                        </button>
                      </div>

                      {/* Free delivery progress bar */}
                      {(() => {
                        const freeThreshold = 499;
                        const remaining = Math.max(0, freeThreshold - cart.subtotal);
                        const pct = Math.min(100, Math.round((cart.subtotal / freeThreshold) * 100));
                        return (
                          <div
                            className={`rounded-2xl border px-3 py-2.5 text-[11px] ${
                              remaining === 0
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                                : 'border-blue-100 bg-blue-50/70 text-blue-900 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-sky-200'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1.5 font-semibold">
                              <span className="inline-flex items-center gap-1.5">
                                <Truck className="w-3.5 h-3.5" />
                                {remaining === 0
                                  ? 'FREE delivery unlocked!'
                                  : `Add ₹${remaining} more for FREE delivery`}
                              </span>
                              <span className="tabular-nums text-[10px] opacity-70">{pct}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-white/80 dark:bg-white/10 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  remaining === 0 ? 'bg-emerald-500' : 'bg-gradient-to-r from-blue-600 to-sky-400'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {cart.requires_high_value_ack && (
                        <div className="rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 p-3 text-xs flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Total exceeds <strong>₹2,000</strong>. Second explicit confirmation is enforced before ordering.
                          </span>
                        </div>
                      )}

                      <div className="space-y-2.5">
                        {cart.items.map((item) => (
                          <motion.div
                            layout
                            key={item.dish_id}
                            className="rounded-2xl border border-blue-100 bg-white/90 dark:border-white/10 dark:bg-white/[0.04] p-3 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <FssaiMark type={item.veg_type} />
                                <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                                  {item.dish_name}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mt-1 tabular-nums">
                                <span>₹{item.unit_price}</span>
                                <SpicePips level={item.spice_level} />
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                                className="w-6 h-6 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-white/10 dark:text-white flex items-center justify-center"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-5 text-center text-xs font-bold tabular-nums">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                                className="w-6 h-6 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-white/10 dark:text-white flex items-center justify-center"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </motion.div>
                        ))}
                      </div>

                      <div className="rounded-2xl border border-blue-100 bg-blue-50/40 dark:border-white/10 dark:bg-black/25 p-3.5 space-y-1.5 text-xs tabular-nums">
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
                        <div className="flex justify-between text-sm font-extrabold text-zinc-900 dark:text-white border-t border-blue-200/60 dark:border-white/10 pt-2 mt-2">
                          <span>Total</span>
                          <span>₹{cart.total}</span>
                        </div>
                      </div>

                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.015 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={handleOpenPreview}
                        className="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 py-3 text-xs font-bold text-white shadow-lg shadow-blue-600/25 hover:brightness-105 transition tabular-nums"
                      >
                        Preview &amp; Confirm · ₹{cart.total}
                      </motion.button>
                    </div>
                  )}
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Preview Modal */}
        <AnimatePresence>
          {preview && (
            <motion.div
              key="preview-modal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[55] flex items-center justify-center bg-blue-950/35 dark:bg-black/75 backdrop-blur-sm p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                className="w-full max-w-md rounded-3xl glass-panel p-6 shadow-2xl"
              >
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-zinc-900 dark:text-white">
                      Confirm Order Preview
                    </h3>
                    <p className="text-[11px] font-mono text-zinc-500">{preview.confirmation_id}</p>
                  </div>
                  <button type="button" onClick={() => setPreview(null)} className="text-zinc-400 hover:text-zinc-800 dark:hover:text-white">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200 px-3 py-2 text-xs mb-3 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{preview.safety_summary}</span>
                </div>

                <div className="space-y-1.5 text-xs mb-3 tabular-nums">
                  {preview.items.map((i) => (
                    <div key={i.dish_id} className="flex justify-between text-zinc-700 dark:text-zinc-300">
                      <span>
                        {i.quantity}× {i.dish_name}
                      </span>
                      <span>₹{i.line_total}</span>
                    </div>
                  ))}
                  <div className="border-t border-blue-100 dark:border-white/10 pt-2 mt-2 flex justify-between text-sm font-extrabold text-zinc-900 dark:text-white">
                    <span>Total (ETA ~{preview.estimated_eta_minutes}m)</span>
                    <span>₹{preview.total}</span>
                  </div>
                </div>

                <div className="text-[11px] text-zinc-500 mb-3">Deliver to: {preview.delivery_address}</div>

                {preview.requires_high_value_ack && (
                  <label className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 p-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueAck}
                      onChange={(e) => setHighValueAck(e.target.checked)}
                      className="mt-0.5 accent-amber-500"
                    />
                    <span>
                      I explicitly confirm placing this high-value order totaling <strong>₹{preview.total}</strong> (above ₹2,000).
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
                    className="flex-1 rounded-xl border border-blue-200/80 text-zinc-700 hover:bg-blue-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/5 py-2.5 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={placing || (preview.requires_high_value_ack && !highValueAck)}
                    onClick={handleConfirmOrder}
                    className="flex-1 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-600/20 hover:brightness-105 disabled:opacity-40"
                  >
                    {placing ? 'Placing…' : `Place Order · ₹${preview.total}`}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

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
          {paletteOpen && (
            <CommandPalette
              key="command-palette"
              theme={theme}
              sessions={sessions}
              onClose={() => setPaletteOpen(false)}
              onNewChat={handleNewChat}
              onSelectSession={(id) => void handleSelectSession(id)}
              onNavigate={(v) => {
                setView(v);
                if (v === 'explore') setSelectedRest(null);
              }}
              onOpenRestaurant={(rid) => {
                setView('explore');
                void openMenu(rid);
              }}
              onOpenCart={() => setCartOpen(true)}
              onToggleVoice={toggleVoice}
              onToggleTheme={toggleTheme}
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
                setCartOpen(true);
              }}
              onToast={showToast}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

export default App;
