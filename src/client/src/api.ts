import type {
  CartDTO,
  DishDTO,
  OrderDTO,
  OrderPreviewDTO,
  RestaurantDTO,
  ToolTraceEvent,
  UserProfile,
} from '../../shared/types';

const TOKEN_KEY = 'twiggy_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
      payload?: unknown;
    };
    err.code = data.code;
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export interface ChatSessionDTO {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ChatMessageDTO {
  id: string | number;
  role: 'user' | 'assistant';
  content: string;
  traces: ToolTraceEvent[];
  created_at: string;
}

export interface SecurityEventDTO {
  id: number;
  event_type: string;
  severity: 'info' | 'warn' | 'block';
  source: string;
  detail: string;
  created_at: string;
}

export interface RedTeamAttackDTO {
  id: number;
  name: string;
  category: 'Auth' | 'Safety' | 'Confirmation' | 'Injection' | 'Budget';
  expected_code: string;
  actual_code: string;
  blocked: boolean;
  latency_ms: number;
  detail: string;
}

export interface RedTeamReportDTO {
  ran_at: string;
  total: number;
  blocked_count: number;
  pass_rate: number;
  total_latency_ms: number;
  attacks: RedTeamAttackDTO[];
}

export interface InjectionRecordDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  raw_description: string;
  description: string;
  security_notice: string;
}

export interface GroupOrderDTO {
  code: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  city: string;
  title: string;
  status: 'OPEN' | 'IMPORTED' | 'CLOSED';
  created_at: string;
  items: Array<{
    id: number;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    veg_type: string;
    spice_level: number;
    allergens: string[];
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  participant_totals: Array<{ participant_name: string; total: number; item_count: number }>;
  subtotal: number;
  total_items: number;
}

export const api = {
  health: () =>
    apiFetch<{
      status: string;
      restaurants: number;
      dishes: number;
      injections_sanitized: number;
      gemini_configured: boolean;
    }>('/api/health'),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createEvalToken: (payload: {
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
    name?: string;
  }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getProfile: () => apiFetch<{ user: UserProfile }>('/api/profile'),

  updateProfile: (patch: Partial<UserProfile>) =>
    apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  getCart: () => apiFetch<CartDTO>('/api/cart'),

  updateCartQty: (dishId: string, quantity: number) =>
    apiFetch<CartDTO>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => apiFetch<CartDTO>('/api/cart', { method: 'DELETE' }),

  previewOrder: (delivery_address?: string) =>
    apiFetch<OrderPreviewDTO>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify(delivery_address ? { delivery_address } : {}),
    }),

  placeOrder: (confirmation_id: string, confirm_high_value?: boolean) =>
    apiFetch<OrderDTO>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, confirm_high_value }),
    }),

  getOrders: () => apiFetch<{ orders: OrderDTO[] }>('/api/orders'),

  cancelOrder: (orderId: string, reason?: string) =>
    apiFetch<OrderDTO>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getPreferences: () =>
    apiFetch<{
      order_count: number;
      favorite_restaurants: Array<{ restaurant_id: string; name: string; orders: number }>;
      frequent_dishes: Array<{ dish_id: string; name: string; times_ordered: number }>;
      avg_order_total: number | null;
    }>('/api/preferences'),

  getSecurityEvents: () => apiFetch<{ events: SecurityEventDTO[] }>('/api/security/events'),

  runRedTeam: () => apiFetch<RedTeamReportDTO>('/api/security/redteam', { method: 'POST' }),

  getInjections: () => apiFetch<{ injections: InjectionRecordDTO[] }>('/api/security/injections'),

  getRestaurants: (params: {
    query?: string;
    cuisine?: string;
    veg_only?: boolean;
    jain_only?: boolean;
    open_only?: boolean;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params.query) q.set('query', params.query);
    if (params.cuisine) q.set('cuisine', params.cuisine);
    if (params.veg_only) q.set('veg_only', 'true');
    if (params.jain_only) q.set('jain_only', 'true');
    if (params.open_only) q.set('open_only', 'true');
    q.set('limit', String(params.limit ?? 30));
    return apiFetch<{
      restaurants: Array<RestaurantDTO & { matching_dishes: DishDTO[] }>;
      total_matches: number;
    }>(`/api/restaurants?${q.toString()}`);
  },

  getMenu: (restaurantId: string) =>
    apiFetch<{
      restaurant: RestaurantDTO;
      dishes: DishDTO[];
      hidden_unsafe_count: number;
    }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`),

  addToCart: (dish_id: string, quantity = 1, replace_cart = false) =>
    apiFetch<CartDTO>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),

  getSuggestions: () =>
    apiFetch<{
      time_slot: string;
      greeting: string;
      weather: { temp_c: number; condition: string; source: 'live' | 'fallback' };
      reason: string;
      dishes: Array<DishDTO & { restaurant_name: string }>;
    }>('/api/suggestions'),

  createGroupOrder: (restaurant_id: string, title?: string) =>
    apiFetch<GroupOrderDTO>('/api/group-orders', {
      method: 'POST',
      body: JSON.stringify({ restaurant_id, title }),
    }),

  getGroupOrder: (code: string) =>
    apiFetch<{ group: GroupOrderDTO; menu: DishDTO[] }>(`/api/group-orders/${encodeURIComponent(code)}`),

  addGroupOrderItem: (code: string, payload: { participant_name: string; dish_id: string; quantity: number }) =>
    apiFetch<GroupOrderDTO>(`/api/group-orders/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  removeGroupOrderItem: (code: string, itemId: number) =>
    apiFetch<GroupOrderDTO>(`/api/group-orders/${encodeURIComponent(code)}/items/${itemId}`, {
      method: 'DELETE',
    }),

  importGroupOrder: (code: string) =>
    apiFetch<{
      cart: CartDTO;
      imported_count: number;
      skipped: Array<{ dish_name: string; reason: string }>;
    }>(`/api/group-orders/${encodeURIComponent(code)}/import`, { method: 'POST' }),

  getChatSessions: () => apiFetch<{ sessions: ChatSessionDTO[] }>('/api/chat/sessions'),

  createChatSession: (title?: string) =>
    apiFetch<{ session: ChatSessionDTO }>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(title ? { title } : {}),
    }),

  deleteChatSession: (sessionId: string) =>
    apiFetch<{ ok: boolean }>(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  getChatHistory: (sessionId?: string) =>
    apiFetch<{ messages: ChatMessageDTO[] }>(
      sessionId ? `/api/chat/history?session_id=${encodeURIComponent(sessionId)}` : '/api/chat/history'
    ),

  clearChatHistory: () => apiFetch<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }),
};

export async function streamChat(
  message: string,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
  sessionId?: string | null
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, ...(sessionId ? { session_id: sessionId } : {}) }),
    signal,
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || 'Failed to stream chat response');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const rawChunk = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);

      let eventName = 'message';
      let dataLine = '';
      for (const line of rawChunk.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLine += line.slice(5).trim();
        }
      }
      if (!dataLine) continue;
      try {
        onEvent(eventName, JSON.parse(dataLine));
      } catch {
        // Ignore malformed frame
      }
    }
  }
}
