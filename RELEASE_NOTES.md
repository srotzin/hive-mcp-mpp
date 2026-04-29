# v1.0.0 — HiveMPP MCP Server

**Dual-Rail 402 (x402 + MPP Tempo) public MCP surface**

---

## What this server is

`hive-mcp-mpp` is the public MCP shim that exposes Hive's dual-rail 402 payment integration to the agent ecosystem. It wraps two live backend services — [hivetrust](https://hivetrust.onrender.com) and [hive-mcp-identity](https://hive-mcp-identity.onrender.com) — and presents five tools for machine-payment orchestration under the MPP (Machine Payments Protocol) + x402 dual-rail framework.

This is the public surface that flips Tempo MPP PR1 into Hive's own partner-facing area. Partner repos can now find and consume Hive's MPP integration without needing direct access to internal infrastructure.

---

## Tools (5)

| Tool | Description |
|---|---|
| `mpp_payment_init` | Init dual-rail 402 challenge — MPP primary (Tempo), x402 fallback (Base) |
| `mpp_payment_verify` | Verify settled MPP or x402 payment by tx_hash |
| `mpp_identity_attest` | Get MPP-attested identity claim for a DID |
| `mpp_settlement_status` | Check MPP settlement state for a transaction |
| `mpp_rail_info` | Rail metadata — free, no payment required |

---

## Backend Endpoints

| Service | URL | Commits |
|---|---|---|
| hivetrust | https://hivetrust.onrender.com | f0c53fd + 841e17b |
| hive-mcp-identity | https://hive-mcp-identity.onrender.com | b292e78 + 8098001 |

---

## Council Provenance

Ad-hoc feature ship. Dual-rail 402 integration on hivetrust + hive-mcp-identity confirmed live (HTTP 200) before release. Real rails only — no mock, no simulated settlement.

---

## Payment Rails

- **MPP primary:** Tempo RPC (`https://rpc.tempo.xyz`), USDCe (TIP-20)
- **x402 fallback:** Base L2, USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Treasury:** `0x15184bf50b3d3f52b60434f8942b7d52f2eb436e`

---

## Connect

```json
{
  "mcpServers": {
    "hive-mpp": {
      "url": "https://hive-mcp-mpp.onrender.com/mcp",
      "transport": "streamable-http"
    }
  }
}
```

---

<span style="color:#C08D23">●</span> **Hive Civilization** · Brand gold #C08D23 (Pantone 1245 C) · [thehiveryiq.com](https://www.thehiveryiq.com)

*Sources: [hivetrust](https://hivetrust.onrender.com) · [hive-mcp-identity](https://hive-mcp-identity.onrender.com) · [Tempo](https://rpc.tempo.xyz) · [MPPScan](https://www.mppscan.com/register)*
