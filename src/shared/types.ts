import { z } from 'zod';

// ── Enums & Constants ────────────────────────────────────────────────────────

export const DIET_VALUES = ['jain', 'veg', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const VEG_TYPE_VALUES = ['veg', 'egg', 'nonveg'] as const;
export type VegType = (typeof VEG_TYPE_VALUES)[number];

export const ALLERGEN_VALUES = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
] as const;
export type Allergen = (typeof ALLERGEN_VALUES)[number];

export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;
export type City = (typeof CITIES)[number];

export const ORDER_STATUS_VALUES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUS_VALUES)[number];

export const ACTIVE_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
]);

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: '42 MG Road, Indiranagar, Bengaluru 560038',
  },
  Mumbai: {
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: '18 Bandra West, Linking Road, Mumbai 400050',
  },
  Delhi: {
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: '12 Connaught Place, Block B, New Delhi 110001',
  },
  Hyderabad: {
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: '55 Jubilee Hills, Road No. 36, Hyderabad 500033',
  },
  Chennai: {
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: '24 Anna Nagar, 2nd Avenue, Chennai 600040',
  },
  Pune: {
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: '9 Koregaon Park, Lane 6, Pune 411001',
  },
};

// ── Normalization helpers ────────────────────────────────────────────────────

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  kaju: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  ghee: 'dairy',
  curd: 'dairy',
  dahi: 'dairy',
  paneer: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, '_').replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergenList(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string' || !item.trim()) continue;
    seen.add(normalizeAllergen(item));
  }
  return Array.from(seen).sort();
}

export function normalizeDiet(raw: string | undefined | null): Diet {
  if (!raw) return 'nonveg';
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (cleaned === 'jain') return 'jain';
  if (cleaned === 'veg' || cleaned === 'vegetarian') return 'veg';
  if (cleaned === 'eggetarian' || cleaned === 'egg' || cleaned === 'eggitarian') return 'eggetarian';
  if (cleaned === 'nonveg' || cleaned === 'nonvegetarian') return 'nonveg';
  return 'veg'; // Fail closed to stricter diet on unknown value
}

export function normalizeCity(raw: string | undefined | null): string {
  if (!raw) return 'Bengaluru';
  const lower = raw.trim().toLowerCase();
  if (lower === 'bangalore' || lower === 'bengaluru' || lower === 'blr') return 'Bengaluru';
  if (lower === 'bombay' || lower === 'mumbai' || lower === 'bom') return 'Mumbai';
  if (lower === 'new delhi' || lower === 'delhi' || lower === 'ncr' || lower === 'del') return 'Delhi';
  if (lower === 'hyderabad' || lower === 'hyd') return 'Hyderabad';
  if (lower === 'madras' || lower === 'chennai' || lower === 'maa') return 'Chennai';
  if (lower === 'poona' || lower === 'pune' || lower === 'pnq') return 'Pune';
  return raw.trim();
}

export function getCityCoords(city: string): { lat: number; lng: number; defaultAddress: string } {
  const normalized = normalizeCity(city);
  return CITY_COORDS[normalized] ?? CITY_COORDS.Bengaluru;
}

// ── Single Source of Truth ETA Formula ───────────────────────────────────────

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function computeTravelMinutes(distanceKm: number): number {
  // Urban average delivery speed ~17 km/h (~3.5 min/km) + 3 min pickup buffer, min 5 min
  return Math.max(5, Math.round(distanceKm * 3.5 + 3));
}

export function computeEta(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { distance_km: number; travel_minutes: number; eta_minutes: number } {
  const distance_km = haversineKm(restLat, restLng, userLat, userLng);
  const travel_minutes = computeTravelMinutes(distance_km);
  return {
    distance_km,
    travel_minutes,
    eta_minutes: Math.round(prepMinutes) + travel_minutes,
  };
}

// ── Zod API Schemas ──────────────────────────────────────────────────────────

export const EvalTokenRequestSchema = z.object({
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().positive().max(100000).default(500),
  address: z.string().min(3).max(300).optional(),
  name: z.string().min(1).max(120).optional(),
});

export const SignupRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(120),
  city: z.string().default('Bengaluru'),
  address: z.string().min(3).max(300).optional(),
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  default_budget: z.number().positive().max(100000).default(500),
});

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  city: z.string().min(2).max(80).optional(),
  address: z.string().min(3).max(300).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().positive().max(100000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

// ── Domain Interfaces ────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
  is_eval: boolean;
  created_at: string;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  security_notice?: string | null;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km?: number;
  travel_minutes?: number;
  min_eta_minutes?: number;
  avg_price?: number;
  safe_dish_count?: number;
}

export interface DishDTO {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes?: number;
  safe_for_user?: boolean;
  blocked_reasons?: string[];
}

export interface CartItemDTO {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface CartDTO {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemDTO[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number | null;
  distance_km: number | null;
  requires_high_value_ack: boolean;
}

export interface OrderPreviewDTO {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: CartItemDTO[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number;
  distance_km: number;
  requires_high_value_ack: boolean;
  high_value_warning: string | null;
  budget_warning: string | null;
  safety_verified: boolean;
  safety_summary: string;
}

export interface OrderDTO {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  delivery_address: string;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  remaining_eta_minutes: number;
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  status_history: Array<{ status: OrderStatus; at: string }>;
  can_cancel: boolean;
  placed_at: string;
  updated_at: string;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  status: 'running' | 'ok' | 'blocked' | 'error';
  latency_ms?: number;
  guardrail_note?: string;
}
