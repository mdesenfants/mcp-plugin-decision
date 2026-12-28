# mcp-plugin-decision

1-click Cloudflare Workers plugin for [mcp-core](https://github.com/mdesenfants/mcp-core): zero-dependency pure-JS decision science and risk modeling suite featuring Weighted Sum + TOPSIS + Pareto dominance + weight-flip sensitivity, AHP pairwise consistency (`CR <= 0.10`), and a 20,000-trial seeded Monte Carlo simulator.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mdesenfants/mcp-plugin-decision)

## Why It Exists (LLM Guardrail)

Prose pros/cons lists suffer from recency bias and hand-waved trade-offs. This plugin runs reproducible TOPSIS/Pareto scoring, AHP consistency checks, and seeded Monte Carlo trials.

## MCP Tools & Examples

- `decision_matrix` — `{"criteria":[{"name":"cost","weight":0.4,"direction":"min"},{"name":"speed","weight":0.6,"direction":"max"}],"options":[{"name":"A","scores":{"cost":10,"speed":8}},{"name":"B","scores":{"cost":20,"speed":9}}]}`
- `decision_ahp` — `{"criteria":["cost","reliability","ux"],"comparisons":[{"a":"reliability","b":"cost","ratio":3}]}`
- `decision_montecarlo` — `{"expression":"rev - cost","variables":{"rev":{"dist":"normal","mean":100,"stdev":15},"cost":{"dist":"uniform","min":40,"max":70}},"trials":5000,"target":40}`

## Endpoints

| Endpoint | Purpose |
| :--- | :--- |
| `POST /mcp` | MCP JSON-RPC 2.0 endpoint |
| `GET /decision/health` | Service health & tool inventory |
| `GET /.well-known/mcp-plugin.json` | Auto-discovery manifest for `mcp-core` |
| `POST /register` | Explicitly register with `CORE_ROUTER_URL` |
