import type Database from 'better-sqlite3';
import type { DishDTO, UserProfile } from '../../shared/types.js';
import { searchRestaurants } from './commerce.js';

export interface SmartSuggestionsDTO {
  time_slot: string;
  greeting: string;
  weather: {
    temp_c: number;
    condition: string;
    source: 'live' | 'fallback';
  };
  reason: string;
  dishes: Array<DishDTO & { restaurant_name: string }>;
}

const CITY_FALLBACK_TEMP: Record<string, { temp_c: number; condition: string }> = {
  Bengaluru: { temp_c: 24, condition: 'Pleasant & breezy' },
  Mumbai: { temp_c: 29, condition: 'Warm & coastal' },
  Delhi: { temp_c: 19, condition: 'Cool & crisp' },
  Hyderabad: { temp_c: 27, condition: 'Warm & clear' },
  Chennai: { temp_c: 30, condition: 'Sunny & humid' },
  Pune: { temp_c: 25, condition: 'Mild & sunny' },
};

function weatherCodeLabel(code: number): string {
  if (code === 0) return 'Clear skies';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Misty';
  if (code <= 67) return 'Light rain';
  if (code <= 82) return 'Rainy';
  return 'Stormy';
}

function getIstHour(): number {
  const istStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(new Date());
  return Number(istStr) % 24;
}

const weatherCache = new Map<string, { data: SmartSuggestionsDTO['weather']; expiresAt: number }>();

async function getWeather(city: string, lat: number, lng: number): Promise<SmartSuggestionsDTO['weather']> {
  const cached = weatherCache.get(city);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      if (typeof json.current?.temperature_2m === 'number') {
        const data: SmartSuggestionsDTO['weather'] = {
          temp_c: Math.round(json.current.temperature_2m),
          condition: weatherCodeLabel(json.current.weather_code ?? 0),
          source: 'live',
        };
        weatherCache.set(city, { data, expiresAt: Date.now() + 10 * 60 * 1000 });
        return data;
      }
    }
  } catch {
    // Graceful fallback when offline or blocked
  }

  const fb = CITY_FALLBACK_TEMP[city] ?? { temp_c: 26, condition: 'Pleasant' };
  return { ...fb, source: 'fallback' };
}

export async function getSmartSuggestions(
  db: Database.Database,
  user: UserProfile
): Promise<SmartSuggestionsDTO> {
  const hour = getIstHour();
  const weather = await getWeather(user.city, user.lat, user.lng);

  let time_slot = 'Dinner';
  let greeting = 'Good evening';
  let cuisine: string | undefined;
  let min_spice: number | undefined;
  let max_spice: number | undefined;
  let reason = 'Top-rated safe comfort picks for tonight';

  if (hour >= 6 && hour < 11) {
    time_slot = 'Breakfast';
    greeting = 'Good morning';
    cuisine = 'South Indian';
    max_spice = 3;
    reason = 'Warm, quick South Indian breakfast picks';
  } else if (hour >= 11 && hour < 15) {
    time_slot = 'Lunch';
    greeting = 'Lunchtime';
    cuisine = undefined;
    max_spice = 4;
    reason = 'Fast midday meals under your budget';
  } else if (hour >= 15 && hour < 18) {
    time_slot = 'Evening Bites';
    greeting = 'Chai-time';
    cuisine = 'Street Food';
    reason = 'Crispy evening snacks to pair with chai';
  } else if (hour >= 18 && hour < 22) {
    time_slot = 'Dinner';
    greeting = 'Dinner time';
    reason =
      weather.temp_c <= 22 || /rain/i.test(weather.condition)
        ? `Cozy warm dishes for ${weather.temp_c}°C ${weather.condition.toLowerCase()} weather`
        : 'Popular safe dinner picks arriving fast';
    if (weather.temp_c <= 22 || /rain/i.test(weather.condition)) {
      min_spice = 2;
    }
  } else {
    time_slot = 'Late Night';
    greeting = 'Late-night craving';
    cuisine = 'Biryani';
    reason = 'Satisfying late-night picks open right now';
  }

  let res = searchRestaurants(db, user, {
    city: user.city,
    cuisine,
    min_spice,
    max_spice,
    open_only: true,
    max_price: Math.max(user.default_budget, 350),
    limit: 6,
  });

  if (res.restaurants.length === 0) {
    res = searchRestaurants(db, user, {
      city: user.city,
      open_only: true,
      limit: 6,
    });
  }

  const dishes: SmartSuggestionsDTO['dishes'] = [];
  for (const r of res.restaurants) {
    const topDish = r.matching_dishes[0];
    if (!topDish) continue;
    dishes.push({ ...topDish, restaurant_name: r.name });
    if (dishes.length >= 4) break;
  }

  return { time_slot, greeting, weather, reason, dishes };
}
