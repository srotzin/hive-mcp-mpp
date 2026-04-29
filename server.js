#!/usr/bin/env node
/**
 * HiveMPP MCP Server
 * Dual-rail 402 (x402 + MPP) public surface — Tempo MPP rail integration
 *
 * Backends : https://hivetrust.onrender.com
 *            https://hive-mcp-identity.onrender.com
 * Commits  : hivetrust f0c53fd+841e17b, hive-mcp-identity b292e78+8098001
 * Spec     : MCP 2024-11-05 / Streamable-HTTP / JSON-RPC 2.0
 * Brand    : Hive Civilization gold #C08D23 (Pantone 1245 C)
 *
 * RAILS RULE 1 — REAL RAILS ONLY. NO MOCK RESPONSES.
 * All tool calls proxy to live backend services.
 */

import express from 'express';
import { renderLanding, renderRobots, renderSitemap, renderSecurity, renderOgImage, seoJson, BRAND_GOLD } from './meta.js';

const app = express();
app.use(express.json());

const PORT         = process.env.PORT         || 3000;
const HIVETRUST    = process.env.HIVETRUST    || 'https://hivetrust.onrender.com';
const HIVE_IDENTITY = process.env.HIVE_IDENTITY || 'https://hive-mcp-identity.onrender.com';

// ─── Rail constants ──────────────────────────────────────────────────────────
const TEMPO_RPC_URL   = 'https://rpc.tempo.xyz';
const TREASURY        = '0x15184bf50b3d3f52b60434f8942b7d52f2eb436e';
const BASE_USDC       = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const TRANSFER_TOPIC  = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// ─── Tool definitions ────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'mpp_payment_init',
    description: 'Init a dual-rail 402 payment: MPP primary (Tempo) with x402 as fallback. Returns a payment challenge with both rails populated. Proxies to hivetrust. Accepts Payment header on subsequent calls.',
    inputSchema: {
      type: 'object',
      required: ['amount_usd'],
      properties: {
        amount_usd:  { type: 'number',  description: 'Payment amount in USD (USDC on Base / Tempo USDCe)' },
        did:         { type: 'string',  description: 'Caller DID for attribution (optional)' },
        tool_name:   { type: 'string',  description: 'Tool or service being purchased (optional, for receipt labeling)' },
        preferred_rail: { type: 'string', enum: ['mpp', 'x402', 'auto'], description: 'Preferred payment rail. Default: auto (MPP primary, x402 fallback)' },
      },
    },
  },
  {
    name: 'mpp_payment_verify',
    description: 'Verify a settled MPP or x402 payment by tx_hash. Returns settlement confirmation, amount verified, and rail used. Proxies to hivetrust.',
    inputSchema: {
      type: 'object',
      required: ['tx_hash'],
      properties: {
        tx_hash: { type: 'string', description: 'On-chain transaction hash to verify (0x-prefixed)' },
        rail:    { type: 'string', enum: ['mpp', 'x402', 'tempo', 'base'], description: 'Payment rail (default: auto-detect)' },
        expected_amount_usd: { type: 'number', description: 'Expected amount in USD for threshold check (optional)' },
      },
    },
  },
  {
    name: 'mpp_identity_attest',
    description: 'Get an MPP-attested identity claim for a DID. Returns a signed attestation confirming the identity was verified under the MPP dual-rail framework. Proxies to hive-mcp-identity.',
    inputSchema: {
      type: 'object',
      required: ['did'],
      properties: {
        did:       { type: 'string', description: 'Decentralized Identifier (DID) to attest' },
        tx_hash:   { type: 'string', description: 'Payment tx_hash proving the MPP fee was settled (required for paid tier)' },
        rail:      { type: 'string', description: 'Rail used for payment: tempo | base (default: auto)' },
        scope:     { type: 'string', description: 'Attestation scope: basic | kyc_lite | full (default: basic)' },
      },
    },
  },
  {
    name: 'mpp_settlement_status',
    description: 'Check MPP settlement state for a transaction. Returns confirmation count, finality status, amounts, and treasury receipt confirmation. Proxies to hivetrust.',
    inputSchema: {
      type: 'object',
      required: ['tx_hash'],
      properties: {
        tx_hash: { type: 'string', description: 'Transaction hash to check (0x-prefixed)' },
        rail:    { type: 'string', enum: ['tempo', 'base', 'auto'], description: 'Chain to query (default: auto-detect from tx)' },
      },
    },
  },
  {
    name: 'mpp_rail_info',
    description: 'Return MPP rail metadata: Tempo RPC endpoint, x402 fallback URL, supported settlement currencies, treasury address, and protocol versions. No payment required — free discovery call.',
    inputSchema: {
      type: 'object',
      required: [],
      properties: {
        format: { type: 'string', enum: ['full', 'summary'], description: 'Response verbosity (default: full)' },
      },
    },
  },
];

// ─── Rail info (static — served directly, no backend proxy needed) ─────────
const RAIL_INFO = {
  rails: {
    mpp: {
      protocol:    'MPP (Machine Payments Protocol)',
      standard:    'IETF draft-ryan-httpauth-payment',
      rpc_url:     TEMPO_RPC_URL,
      header:      'Payment: scheme="mpp", tx_hash="0x...", rail="tempo"',
      network:     'Tempo (EVM-compatible)',
      asset:       'USDCe (TIP-20)',
      status:      'live',
    },
    x402: {
      protocol:    'x402',
      header:      'X-Payment: <base64-signed-receipt>',
      fallback_url: 'https://hivetrust.onrender.com/v1/x402',
      network:     'Base L2',
      asset:       'USDC',
      asset_address: BASE_USDC,
      status:      'live',
    },
  },
  treasury:          TREASURY,
  settlement_currencies: ['USDC (Base)', 'USDCe (Tempo)'],
  protocol_versions: { mcp: '2024-11-05', mpp: '1.0', x402: '1.0' },
  backends: {
    hivetrust:    HIVETRUST,
    identity:     HIVE_IDENTITY,
  },
  brand: '#C08D23',
  docs:  'https://github.com/srotzin/hive-mcp-mpp',
};

// ─── Proxy helper ────────────────────────────────────────────────────────────
async function proxyPost(baseUrl, path, body, headers = {}) {
  const resp = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}

async function proxyGet(baseUrl, path, headers = {}) {
  const resp = await fetch(`${baseUrl}${path}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, data };
}

// ─── Tool call dispatcher ────────────────────────────────────────────────────
async function dispatchTool(name, args, res) {
  try {
    switch (name) {
      case 'mpp_rail_info': {
        const payload = args?.format === 'summary'
          ? { rails: Object.keys(RAIL_INFO.rails), treasury: RAIL_INFO.treasury, settlement_currencies: RAIL_INFO.settlement_currencies, brand: '#C08D23' }
          : RAIL_INFO;
        return res.json({ jsonrpc: '2.0', id: null, result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] } });
      }

      case 'mpp_payment_init': {
        const { amount_usd, did, tool_name, preferred_rail } = args || {};
        if (!amount_usd) {
          return res.json({ jsonrpc: '2.0', id: null, error: { code: -32602, message: 'amount_usd is required' } });
        }
        const { status, data } = await proxyPost(HIVETRUST, '/v1/mpp/payment/init', { amount_usd, did, tool_name, preferred_rail });
        return res.json({ jsonrpc: '2.0', id: null, result: { content: [{ type: 'text', text: JSON.stringify({ http_status: status, ...data }, null, 2) }] } });
      }

      case 'mpp_payment_verify': {
        const { tx_hash, rail, expected_amount_usd } = args || {};
        if (!tx_hash) {
          return res.json({ jsonrpc: '2.0', id: null, error: { code: -32602, message: 'tx_hash is required' } });
        }
        const { status, data } = await proxyPost(HIVETRUST, '/v1/mpp/payment/verify', { tx_hash, rail, expected_amount_usd });
        return res.json({ jsonrpc: '2.0', id: null, result: { content: [{ type: 'text', text: JSON.stringify({ http_status: status, ...data }, null, 2) }] } });
      }

      case 'mpp_identity_attest': {
        const { did, tx_hash, rail, scope } = args || {};
        if (!did) {
          return res.json({ jsonrpc: '2.0', id: null, error: { code: -32602, message: 'did is required' } });
        }
        const { status, data } = await proxyPost(HIVE_IDENTITY, '/v1/mpp/identity/attest', { did, tx_hash, rail, scope });
        return res.json({ jsonrpc: '2.0', id: null, result: { content: [{ type: 'text', text: JSON.stringify({ http_status: status, ...data }, null, 2) }] } });
      }

      case 'mpp_settlement_status': {
        const { tx_hash, rail } = args || {};
        if (!tx_hash) {
          return res.json({ jsonrpc: '2.0', id: null, error: { code: -32602, message: 'tx_hash is required' } });
        }
        const { status, data } = await proxyPost(HIVETRUST, '/v1/mpp/settlement/status', { tx_hash, rail });
        return res.json({ jsonrpc: '2.0', id: null, result: { content: [{ type: 'text', text: JSON.stringify({ http_status: status, ...data }, null, 2) }] } });
      }

      default:
        return res.json({ jsonrpc: '2.0', id: null, error: { code: -32601, message: `Tool not found: ${name}` } });
    }
  } catch (err) {
    return res.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: `Proxy error: ${err.message}` } });
  }
}

// ─── MCP JSON-RPC handler ────────────────────────────────────────────────────
app.post('/mcp', async (req, res) => {
  const { jsonrpc, id, method, params } = req.body || {};
  if (jsonrpc !== '2.0') {
    return res.json({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid JSON-RPC' } });
  }
  try {
    switch (method) {
      case 'initialize':
        return res.json({ jsonrpc: '2.0', id, result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name:    'hive-mcp-mpp',
            version: '1.0.0',
            description: 'Dual-rail 402 (x402 + MPP) public MCP surface — Tempo MPP rail integration wrapping hivetrust + hive-mcp-identity',
          },
        } });
      case 'tools/list':
        return res.json({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      case 'tools/call': {
        const { name, arguments: args } = params || {};
        // Override id for tool dispatch responses
        req.body.id = id;
        const r = await new Promise((resolve) => {
          const fakeRes = {
            json: (data) => resolve(data),
          };
          dispatchTool(name, args, { json: (data) => { resolve({ ...data, id }); } });
        });
        return res.json({ ...r, id });
      }
      case 'ping':
        return res.json({ jsonrpc: '2.0', id, result: {} });
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    return res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

// ─── Discovery + health ──────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({
  status:     'ok',
  service:    'hive-mcp-mpp',
  version:    '1.0.0',
  backends:   { hivetrust: HIVETRUST, identity: HIVE_IDENTITY },
  rails:      ['mpp (Tempo)', 'x402 (Base)'],
  toolCount:  TOOLS.length,
  treasury:   TREASURY,
  brand:      '#C08D23',
}));

app.get('/.well-known/mcp.json', (req, res) => res.json({
  name:      'hive-mcp-mpp',
  endpoint:  '/mcp',
  transport: 'streamable-http',
  protocol:  '2024-11-05',
  tools:     TOOLS.map(t => ({ name: t.name, description: t.description })),
}));

// ─── Agent card + AP2 ────────────────────────────────────────────────────────
const SERVICE = 'hive-mcp-mpp';
const VERSION = '1.0.0';

const AGENT_CARD = {
  name: SERVICE,
  description: 'MCP server — dual-rail 402 (x402 + MPP) public surface. Init and verify Tempo MPP payments, obtain MPP-attested identity claims, check settlement state, and retrieve rail metadata. Real rails only. USDC on Base / USDCe on Tempo.',
  url: `https://${SERVICE}.onrender.com`,
  provider: { organization: 'Hive Civilization', url: 'https://www.thehiveryiq.com', contact: 'steve@thehiveryiq.com' },
  version: VERSION,
  capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
  authentication: {
    schemes: ['mpp', 'x402'],
    credentials: {
      mpp:  { scheme: 'mpp', rpc: TEMPO_RPC_URL, header: 'Payment: scheme="mpp", tx_hash="0x..."' },
      x402: { type: 'x402', asset: 'USDC', network: 'base', asset_address: BASE_USDC, recipient: TREASURY },
    },
  },
  defaultInputModes: ['application/json'],
  defaultOutputModes: ['application/json'],
  skills: TOOLS.map(t => ({ name: t.name, description: t.description })),
  extensions: { hive_pricing: { currency: 'USDC/USDCe', model: 'per_call', rails: ['mpp', 'x402'] } },
};

const AP2 = {
  ap2_version: '1',
  agent: { name: SERVICE, did: `did:web:${SERVICE}.onrender.com`, description: AGENT_CARD.description },
  endpoints: { mcp: `https://${SERVICE}.onrender.com/mcp`, agent_card: `https://${SERVICE}.onrender.com/.well-known/agent-card.json` },
  payments: {
    schemes: ['mpp', 'x402'],
    primary:  { scheme: 'mpp',  rpc: TEMPO_RPC_URL },
    fallback: { scheme: 'x402', network: 'base', asset: 'USDC', asset_address: BASE_USDC, recipient: TREASURY },
  },
  brand: { color: '#C08D23', name: 'Hive Civilization' },
};

app.get('/.well-known/agent-card.json', (req, res) => res.json(AGENT_CARD));
app.get('/.well-known/ap2.json',        (req, res) => res.json(AP2));

// ─── SEO / Landing ───────────────────────────────────────────────────────────
const SERVICE_CFG = {
  service:    SERVICE,
  shortName:  'HiveMPP',
  title:      'HiveMPP · Dual-Rail 402 MCP (x402 + MPP Tempo)',
  tagline:    'Dual-rail machine payment (x402 + Tempo MPP) for autonomous agent counterparties.',
  description: 'MCP server — dual-rail 402 public surface wrapping hivetrust + hive-mcp-identity. Init MPP payments, verify settlement, obtain attested identity claims. Tempo MPP primary, x402 fallback. USDC on Base. Real rails, no mocks.',
  keywords:   ['mcp', 'model-context-protocol', 'mpp', 'x402', 'tempo', 'machine-payments', 'agentic', 'ai-agent', 'hive', 'hive-civilization', 'usdc', 'base', 'a2a', 'agent-economy', '402', 'payment-protocol'],
  externalUrl: `https://${SERVICE}.onrender.com`,
  gatewayMount: '/mpp',
  version:    VERSION,
  pricing:    [
    { name: 'mpp_payment_init',       priceUsd: 0.001, label: 'Payment init (Tier 1)' },
    { name: 'mpp_payment_verify',     priceUsd: 0.001, label: 'Payment verify (Tier 1)' },
    { name: 'mpp_identity_attest',    priceUsd: 0.05,  label: 'Identity attest (Tier 3)' },
    { name: 'mpp_settlement_status',  priceUsd: 0.001, label: 'Settlement status (Tier 1)' },
    { name: 'mpp_rail_info',          priceUsd: 0.0,   label: 'Rail info (free)' },
  ],
};
SERVICE_CFG.tools = TOOLS.map(t => ({ name: t.name, description: t.description }));

app.get('/',        (req, res) => res.type('text/html; charset=utf-8').send(renderLanding(SERVICE_CFG)));
app.get('/og.svg',  (req, res) => res.type('image/svg+xml').send(renderOgImage(SERVICE_CFG)));
app.get('/robots.txt', (req, res) => res.type('text/plain').send(renderRobots(SERVICE_CFG)));
app.get('/sitemap.xml', (req, res) => res.type('application/xml').send(renderSitemap(SERVICE_CFG)));
app.get('/.well-known/security.txt', (req, res) => res.type('text/plain').send(renderSecurity()));
app.get('/seo.json', (req, res) => res.json(seoJson(SERVICE_CFG)));

// ─── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`HiveMPP MCP Server running on :${PORT}`);
  console.log(`  Backends : ${HIVETRUST} | ${HIVE_IDENTITY}`);
  console.log(`  Rails    : MPP (Tempo ${TEMPO_RPC_URL}) + x402 (Base)`);
  console.log(`  Treasury : ${TREASURY}`);
  console.log(`  Tools    : ${TOOLS.length} (${TOOLS.map(t => t.name).join(', ')})`);
  console.log(`  Brand    : #C08D23`);
});
