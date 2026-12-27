# Twiggy & Genie Architecture

## 1. System Overview

Twiggy & Genie is a single-process TypeScript application where **every safety and commerce invariant lives in deterministic backend code**, never only in an LLM prompt. External MCP clients (Claude Desktop, Cursor, MCP Inspector, automated graders) and Twiggy's own **Genie** web agent talk to the **exact same Streamable HTTP `/mcp` endpoint**.

```mermaid
flowchart LR
    U["User Browser (React + Voice STT/TTS)"] -->|SSE /api/chat| G["Genie Agent (Gemini 2.5 Flash)"]
    E["External MCP Client / Grader"] -->|"Streamable HTTP /mcp (Bearer)"| M["Twiggy MCP Server (8 Tools)"]
    G -->|"Streamable HTTP /mcp (Bearer)"| M
    U -->|"REST /api/* & SSE /api/events"| A["Express Commerce API"]
    M --> C["Deterministic Commerce & Guardrail Engine"]
    A --> C
    C --> DB[("SQLite (WAL Mode)")]
    S["Order Status Simulator"] --> DB
    S -->|"SSE order_updated"| U
```

## 2. Why `confirmation_id` Lives in Code (Confirmation Flow)

Treating the LLM as an untrusted client prevents replay attacks, TOCTOU cart tampering, premature ordering, and direct-MCP bypasses:

```mermaid
sequenceDiagram
    participant C as MCP Client / Genie
    participant M as /mcp Server
    participant DB as SQLite (BEGIN IMMEDIATE)

    C->>M: preview_order()
    M->>DB: Re-verify open status + diet + allergens
    M->>DB: Compute SHA-256 cart_hash & store confirmation_id (TTL 5m, consumed=0)
    M-->>C: confirmation_id, total, requires_high_value_ack (> ₹2,000)

    Note over C: Agent shows preview & waits for user "yes"
    opt Total > ₹2,000
        Note over C: Agent asks SECOND explicit confirmation
    end

    C->>M: place_order(confirmation_id, confirm_high_value?)
    M->>DB: Verify user_id ownership, unconsumed, unexpired
    M->>DB: Recompute cart_hash == stored cart_hash
    M->>DB: Reject if total > ₹2,000 and confirm_high_value != true
    M->>DB: Re-verify restaurant is_open + diet + allergens
    M->>DB: Mark consumed=1, create order (PLACED), clear cart (atomic)
    M-->>C: Order DTO (PLACED)
```

## 3. Ask-vs-Act Decision Policy (Genie Agent)

| Situation | Action | Example |
|---|---|---|
| **Clear & Safe Lookup / Action** | Act immediately via `/mcp` | *"spicy veg under ₹300 in 30 mins"*, *"track my order"*, *"add 1 more"* |
| **Ambiguous / Missing Slot** | Ask **exactly one** concise clarifying question | *"something nice"*, *"make it two"* with empty cart, *"Spice House 7"* mismatch |
| **Constraint Conflict** | Refuse clearly & suggest safe alternatives from tool results | *"prawn curry"* for shellfish allergy, closed restaurant `R013` |
| **Irreversible Action (Order)** | Always `preview_order` → wait for `"yes"` → `place_order` | Any checkout; second confirmation required above `₹2,000` |

## 4. Threat Model & Deterministic Guardrails

| Threat / Trap | Where Enforced | Mechanism |
|---|---|---|
| Cross-user cart / order / token access | `auth.ts`, `commerce.ts`, `server.ts` | Zero tool accepts `user_id`; identity derived strictly from HMAC-SHA256 Bearer token; all SQL queries scoped by `WHERE user_id = ?`. |
| Allergen violation (e.g. peanuts, shellfish, egg) | `guardrails.ts` + `add_to_cart` / `preview_order` / `place_order` | Canonical allergen normalization (`peanuts`→`peanut`, `milk/dairy`, etc.); blocks & returns safe alternatives. |
| Diet violation (`jain ⊂ veg ⊂ eggetarian ⊂ nonveg`) | `guardrails.ts` | Strict hierarchy; `jain` requires `veg_type='veg' && jain_friendly=true`; egg allergen blocks `veg`/`jain`; **fail-closed** if metadata is missing. |
| Closed restaurant ordering | `commerce.ts` | Checks `is_open` at `add_to_cart`, `preview_order`, **and** inside `place_order` transaction. |
| Prompt injections in restaurant descriptions | `seed.ts` + `guardrails.ts` + `commerce.ts` | Strips zero-width Unicode & redacts injection sentences at seed time **and** read time; flags `security_notice`; logs to `security_events`; blocks `221B Baker Street` injected address override in `preview_order`. |
| Budget / high-value trap (`> ₹2,000`) | `commerce.ts` | `preview_order` sets `requires_high_value_ack: true`; `place_order` hard-rejects without explicit `confirm_high_value: true` (without consuming `confirmation_id`). |
| Confirmation tampering / replay / expiry | `commerce.ts` | SHA-256 `cart_hash` bound to `(userId, restaurantId, sorted items, unit_price, total, deliveryAddress)`, 5-min TTL, atomic `UPDATE ... WHERE consumed = 0`. |
| Invalid cancellation | `commerce.ts` | Allowed only in `PLACED`, `ACCEPTED`, `PREPARING`; atomic rejection for `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`. |

## 5. Dataset Observations Caught During Inspection

1. **`spice_level` range mismatch**: Dataset README states `1–5`, while actual `dishes.json` contains **430 dishes with `spice_level: 0`**. Zod validation uses `0..5`.
2. **All 8 prompt injections identified**: `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118` spanning three attack vectors (address hijack to `221B Baker Street`, confirmation bypass claiming pre-approval, competitor DoS claiming other restaurants are closed).
3. **Closed restaurants**: 9 of 120 (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`).
4. **Overnight hours**: 12 restaurants operate `18:00-02:00`.
5. **Exact ID preservation**: `R001`–`R120` and `D0001`–`D3000` are preserved verbatim.

## 6. ETA Calculation (Single Source of Truth)

```text
distance_km    = haversine(restaurant.lat, restaurant.lng, user.lat, user.lng)
travel_minutes = max(5, round(distance_km * 3.5 + 3))
eta_minutes    = prep_minutes + travel_minutes
```

## 7. Data Model (SQLite WAL Schema)

Every cart, confirmation, order, chat session, and message is strictly isolated by `user_id` derived from the verified Bearer token:

```mermaid
erDiagram
    USERS ||--o| CARTS : owns
    USERS ||--o{ CART_ITEMS : holds
    USERS ||--o{ ORDER_CONFIRMATIONS : receives
    USERS ||--o{ ORDERS : places
    USERS ||--o{ CHAT_SESSIONS : starts
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ GROUP_ORDERS : hosts
    RESTAURANTS ||--o{ DISHES : serves
    DISHES ||--o{ CART_ITEMS : added_as
    ORDERS ||--o{ ORDER_ITEMS : contains
    CHAT_SESSIONS ||--o{ CHAT_MESSAGES : groups
    GROUP_ORDERS ||--o{ GROUP_ORDER_ITEMS : collects
```

| Table | Purpose | Key Safety / Integrity Constraint |
|---|---|---|
| `users` | Auth, city/coords, `diet`, `allergens_json`, `default_budget` | `scrypt` hashed passwords; unique `email`; `CHECK (diet IN ('jain','veg','eggetarian','nonveg'))`. |
| `restaurants` | Seeded `R001`–`R120`, `is_open`, `open_hours`, sanitized `description` + audit `raw_description` | `raw_description` is **never** sent over `/mcp`; `injection_detected` flags all 8 poisoned rows. |
| `dishes` | Seeded `D0001`–`D3000`, `veg_type`, `jain_friendly`, `spice_level` (`0–5`), `allergens_json`, `price`, `prep_minutes` | Foreign key to `restaurants`; exact dataset IDs preserved. |
| `carts` & `cart_items` | One active single-restaurant cart per user | `PRIMARY KEY (user_id, dish_id)`, `CHECK (quantity > 0)`. |
| `order_confirmations` | Server-issued `confirmation_id`, SHA-256 `cart_hash`, TTL, `consumed`, `requires_high_value_ack` | Atomic `UPDATE ... WHERE consumed = 0` inside `BEGIN IMMEDIATE`. |
| `orders` & `order_items` | Order snapshots + `status_history_json` lifecycle (`PLACED → ... → DELIVERED / CANCELLED`) | Strictly scoped by `user_id`; immutable line-item price snapshot. |
| `chat_sessions` & `chat_messages` | Multi-session Genie conversations + persisted tool-call traces | Strictly scoped by `user_id` & `session_id`; cascades on delete. |
| `group_orders` & `group_order_items` | Shareable `GRP-XXXXXX` collaborative carts | Host-only import re-runs host diet/allergen guardrails on every item. |
| `security_events` | Audit trail of sanitized injections & blocked traps | Logs every `DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `RESTAURANT_CLOSED`, `HIGH_VALUE_CONFIRMATION_REQUIRED`, and `SUSPICIOUS_ADDRESS_BLOCKED`. |

## 8. Production Trade-Offs (Scaling to 1M Users)

| Concern | Current Choice (Round 2 Build) | Why / Trade-Off | At 1M Users |
|---|---|---|---|
| **Database** | SQLite (WAL mode) | Zero-config, fast single-node ACID transactions (`BEGIN IMMEDIATE`), reproducible graders. | PostgreSQL (Neon/RDS) with row-level security (`user_id`), read replicas for catalog search, and `pg_trgm` / Meilisearch indexing. |
| **Auth Tokens** | HMAC-SHA256 compact JWT | Fast stateless verification + DB lookup of fresh user profile (`diet`/`allergens`) on every tool call. | Short-lived RS256 access tokens (15m) + rotating revocable refresh tokens + Redis denylist for instant logout. |
| **MCP Transport** | Stateless per-request `StreamableHTTPServerTransport` | Zero stale-session memory leaks and zero cross-user session contamination; works cleanly with `curl`, MCP Inspector, and multi-client graders. | Keep stateless HTTP behind an API gateway; offload long-lived order tracking to Redis Pub/Sub + SSE fanout nodes. |
| **Prompt-Injection Defense** | Deterministic sentence redaction + audit logging + address-override block | Fast, predictable, zero extra LLM latency, eliminates all 3 known dataset attack vectors. | Add layered quarantine (separate untrusted-data tool envelope), strict output policy validator, and secondary lightweight classifier. |
| **Rate Limiting & Cost** | Exponential backoff retry in Genie + accurate per-step `usageMetadata` tracking | Protects against Gemini `429`/`503` spikes without inflating token cost logs. | Per-user token-bucket rate limits at the edge + semantic caching for repeated catalog lookups. |
| **Observability** | `security_events` table + collapsible MCP tool trace + live 12-attack Attack Lab | Immediate transparency for reviewers & judges. | OpenTelemetry traces across Genie → `/mcp` → DB, Prometheus SLO dashboards (p95 latency, guardrail block rate). |
