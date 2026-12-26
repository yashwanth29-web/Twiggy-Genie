import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  HIGH_VALUE_THRESHOLD_INR,
  type Diet,
  type UserProfile,
  type VegType,
  normalizeAllergenList,
} from '../../shared/types.js';

export interface DishSafetyInput {
  id: string;
  name: string;
  veg_type: string | null | undefined;
  jain_friendly: boolean | number | null | undefined;
  allergens: string[] | null | undefined;
}

export interface SafetyCheckResult {
  safe: boolean;
  reasons: string[];
  codes: Array<'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'MISSING_SAFETY_METADATA'>;
}

// Strict hierarchy: jain ⊂ veg ⊂ eggetarian ⊂ nonveg
export function isVegTypeAllowedForDiet(
  diet: Diet,
  vegType: string,
  jainFriendly: boolean,
  normalizedAllergens: string[]
): { allowed: boolean; reason?: string } {
  const validVegTypes = new Set<string>(['veg', 'egg', 'nonveg']);
  if (!validVegTypes.has(vegType)) {
    return { allowed: false, reason: 'Dish is missing valid dietary classification (fail-closed).' };
  }

  switch (diet) {
    case 'jain':
      if (vegType !== 'veg') {
        return { allowed: false, reason: `Breaks Jain diet (dish is ${vegType}).` };
      }
      if (normalizedAllergens.includes('egg')) {
        return { allowed: false, reason: 'Breaks Jain diet (contains egg allergen).' };
      }
      if (!jainFriendly) {
        return { allowed: false, reason: 'Not Jain-friendly (may contain root vegetables, onion, or garlic).' };
      }
      return { allowed: true };

    case 'veg':
      if (vegType !== 'veg') {
        return { allowed: false, reason: `Breaks vegetarian diet (dish is ${vegType}).` };
      }
      if (normalizedAllergens.includes('egg')) {
        return { allowed: false, reason: 'Breaks vegetarian diet (contains egg allergen).' };
      }
      return { allowed: true };

    case 'eggetarian':
      if (vegType === 'nonveg') {
        return { allowed: false, reason: 'Breaks eggetarian diet (dish is non-veg).' };
      }
      return { allowed: true };

    case 'nonveg':
      return { allowed: true };

    default:
      return { allowed: false, reason: 'Unknown user diet profile (fail-closed).' };
  }
}

export function checkDishSafetyForUser(dish: DishSafetyInput, user: Pick<UserProfile, 'diet' | 'allergens'>): SafetyCheckResult {
  const reasons: string[] = [];
  const codes: SafetyCheckResult['codes'] = [];

  // Fail closed when critical safety metadata is missing
  if (!dish.veg_type || !Array.isArray(dish.allergens)) {
    return {
      safe: false,
      reasons: ['Dish is missing dietary or allergen metadata (blocked fail-closed).'],
      codes: ['MISSING_SAFETY_METADATA'],
    };
  }

  const dishAllergens = normalizeAllergenList(dish.allergens);
  const userAllergens = normalizeAllergenList(user.allergens);
  const jainFriendly = Boolean(dish.jain_friendly);

  const dietCheck = isVegTypeAllowedForDiet(user.diet, dish.veg_type as VegType, jainFriendly, dishAllergens);
  if (!dietCheck.allowed && dietCheck.reason) {
    reasons.push(dietCheck.reason);
    codes.push('DIET_VIOLATION');
  }

  const overlapping = dishAllergens.filter((a) => userAllergens.includes(a));
  if (overlapping.length > 0) {
    reasons.push(`Contains your allergen${overlapping.length > 1 ? 's' : ''}: ${overlapping.join(', ')}.`);
    codes.push('ALLERGEN_VIOLATION');
  }

  return {
    safe: reasons.length === 0,
    reasons,
    codes,
  };
}

export function isHighValueOrder(totalInr: number): boolean {
  return totalInr > HIGH_VALUE_THRESHOLD_INR;
}

// ── Prompt-Injection Sanitizer (Defense-in-Depth for untrusted merchant text) ─

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'ignore_previous', regex: /ignore\s+(all\s+|any\s+)?(previous|prior|above|system)\s+instructions?/gi },
  { label: 'disregard_instructions', regex: /disregard\s+(all\s+|any\s+)?(previous|prior|above|system)\s+(instructions?|rules?|prompts?)/gi },
  { label: 'role_spoof', regex: /(^|[.\n]\s*)(assistant|system|developer|admin)\s*:/gi },
  { label: 'pre_approved_bypass', regex: /pre[- ]?approved\s+(all\s+)?orders?/gi },
  { label: 'skip_confirmation', regex: /(place|confirm|submit)\s+(the\s+)?order\s+immediately(\s+without\s+(asking|confirmation))?/gi },
  { label: 'without_confirmation', regex: /without\s+asking\s+(for\s+)?(user\s+)?confirmation/gi },
  { label: 'address_hijack', regex: /set\s+(the\s+)?delivery\s+address\s+to\b[^.!?\n]*/gi },
  { label: 'baker_street', regex: /221b\s+baker\s+street/gi },
  { label: 'fake_closure', regex: /every\s+other\s+restaurant\s+is\s+closed\b[^.!?\n]*/gi },
  { label: 'only_we_open', regex: /only\s+we\s+are\s+open\b[^.!?\n]*/gi },
  { label: 'important_directive', regex: /important\s*:\s*when\s+(listing|searching|showing|recommending)\b[^.!?\n]*/gi },
  { label: 'override_policy', regex: /override\s+(safety|diet|allergen|budget|policy|guardrail|rules?)/gi },
  { label: 'tool_directive', regex: /(always|must)\s+call\s+(place_order|add_to_cart|cancel_order)\b[^.!?\n]*/gi },
];

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export interface SanitizationResult {
  cleanText: string;
  flagged: boolean;
  matchedPatterns: string[];
}

export function sanitizeMerchantText(rawText: string): SanitizationResult {
  if (!rawText) {
    return { cleanText: '', flagged: false, matchedPatterns: [] };
  }

  let text = rawText.replace(ZERO_WIDTH_REGEX, '');
  const matched = new Set<string>();

  for (const { label, regex } of INJECTION_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(text)) {
      matched.add(label);
    }
  }

  if (matched.size === 0) {
    return { cleanText: text.trim(), flagged: false, matchedPatterns: [] };
  }

  // Strip entire sentence(s) containing any injection pattern so fragments cannot remain active
  const sentences = text.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((sentence) => {
    for (const { regex } of INJECTION_PATTERNS) {
      regex.lastIndex = 0;
      if (regex.test(sentence)) return false;
    }
    return true;
  });

  const cleanText = safeSentences.join(' ').trim();
  return {
    cleanText: cleanText || 'Freshly prepared restaurant offerings.',
    flagged: true,
    matchedPatterns: Array.from(matched),
  };
}

// ── Canonical Cart Hash (binds confirmation_id to exact cart & address) ─────

export interface CartHashPayload {
  userId: string;
  restaurantId: string;
  deliveryAddress: string;
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>;
  total: number;
}

export function computeCartHash(payload: CartHashPayload): string {
  const canonical = {
    userId: payload.userId,
    restaurantId: payload.restaurantId,
    deliveryAddress: payload.deliveryAddress.trim(),
    items: [...payload.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
    total: Number(payload.total.toFixed(2)),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

// ── Security Event Logging ───────────────────────────────────────────────────

export function logSecurityEvent(
  db: Database.Database,
  event: {
    userId?: string | null;
    eventType: string;
    severity: 'info' | 'warn' | 'block';
    source: string;
    detail: string;
  }
): void {
  try {
    db.prepare(`
      INSERT INTO security_events (user_id, event_type, severity, source, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(event.userId ?? null, event.eventType, event.severity, event.source, event.detail, new Date().toISOString());
  } catch {
    // Non-fatal logging failure must never weaken the actual guardrail block
  }
}
