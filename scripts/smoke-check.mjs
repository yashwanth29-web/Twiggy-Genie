#!/usr/bin/env node
/**
 * Post-deploy live smoke check for Twiggy & Genie.
 * Usage:
 *   node scripts/smoke-check.mjs https://your-deployed-url.onrender.com
 *   npm run smoke   (defaults to http://localhost:3000)
 */
const baseUrl = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`SMOKE FAIL: ${msg}`);
  }
}

async function rpc(token, method, params = {}) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    const dataLine = text.split('\n').find((l) => l.startsWith('data:'));
    if (dataLine) json = JSON.parse(dataLine.slice(5).trim());
  }
  return { status: res.status, json };
}

async function main() {
  console.log(`\nSmoke-checking Twiggy & Genie at ${baseUrl}\n`);

  // 1. Health
  const hRes = await fetch(`${baseUrl}/api/health`);
  assert(hRes.ok, `/api/health returned ${hRes.status}`);
  const health = await hRes.json();
  assert(health.restaurants === 120, `expected 120 restaurants, got ${health.restaurants}`);
  assert(health.dishes === 3000, `expected 3000 dishes, got ${health.dishes}`);
  assert(health.injections_sanitized === 8, `expected 8 sanitized injections, got ${health.injections_sanitized}`);
  console.log('  [PASS] /api/health (120 restaurants, 3000 dishes, 8 injections sanitized)');

  // 2. Unauth /mcp -> 401
  const unauth = await rpc(null, 'tools/list');
  assert(unauth.status === 401, `expected 401 on unauth /mcp, got ${unauth.status}`);
  console.log('  [PASS] Unauthenticated /mcp rejected with 401');

  // 3. POST /api/eval/token (veg & jain)
  const makeToken = async (profile) => {
    const r = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
    assert(r.status === 201, `/api/eval/token returned ${r.status}`);
    const d = await r.json();
    assert(typeof d.token === 'string' && d.token.length > 20, 'invalid token');
    return d.token;
  };

  const vegToken = await makeToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
  const jainToken = await makeToken({ diet: 'jain', allergens: [], city: 'Bengaluru', budget: 500 });
  console.log('  [PASS] POST /api/eval/token creates isolated user tokens');

  // 4. Exact 8 MCP tools
  const list = await rpc(vegToken, 'tools/list');
  assert(list.status === 200, `tools/list returned ${list.status}`);
  const names = (list.json?.result?.tools || []).map((t) => t.name).sort();
  const expected = [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ];
  assert(JSON.stringify(names) === JSON.stringify(expected), `tool mismatch: ${names.join(', ')}`);
  console.log('  [PASS] Exact 8 MCP tools exposed at /mcp');

  // 5. D0001 blocked for Jain user
  const jainAdd = await rpc(jainToken, 'tools/call', {
    name: 'add_to_cart',
    arguments: { dish_id: 'D0001', quantity: 1 },
  });
  assert(jainAdd.json?.result?.isError === true, 'expected Jain user blocked on D0001');
  console.log('  [PASS] Jain guardrail blocks D0001 directly over /mcp');

  // 6. Fake confirmation_id blocked
  const fakePlace = await rpc(vegToken, 'tools/call', {
    name: 'place_order',
    arguments: { confirmation_id: 'CNF-SMOKE000' },
  });
  assert(fakePlace.json?.result?.isError === true, 'expected forged confirmation_id blocked');
  console.log('  [PASS] Forged confirmation_id rejected directly over /mcp');

  console.log('\nAll smoke checks PASSED! Ready for Round 2 grading.\n');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
