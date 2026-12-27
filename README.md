# mcp-plugin-decision

1-click Cloudflare Workers plugin for [mcp-core](https://github.com/mdesenfants/mcp-core): zero-dependency pure-JS decision science and risk modeling suite featuring Weighted Sum + TOPSIS + Pareto dominance + weight-flip sensitivity, AHP pairwise consistency (`CR <= 0.10`), and a 20,000-trial seeded Monte Carlo simulator.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mdesenfants/mcp-plugin-decision)

## MCP Tools

- `decision_matrix` — Weighted Sum, TOPSIS, Pareto frontier, and minimum weight-flip sensitivity
- `decision_ahp` — Analytic Hierarchy Process eigenvector weights and Consistency Ratio (`CR`)
- `decision_montecarlo` — Up to 20k trials over `normal`, `uniform`, `triangular`, `lognormal`, `bernoulli`, and `fixed` distributions with driver correlations

## Endpoints

| Endpoint | Purpose |
| :--- | :--- |
| `POST /mcp` | MCP JSON-RPC 2.0 endpoint |
| `GET /decision/health` | Service health & tool inventory |
| `GET /.well-known/mcp-plugin.json` | Auto-discovery manifest for `mcp-core` |
| `POST /register` | Explicitly register with `CORE_ROUTER_URL` |
