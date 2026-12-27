// ============================================================================
// Feature Worker: mcp-plugin-decision (v1.0.0)
// Pure-JS decision analysis: Weighted Sum + TOPSIS + Pareto dominance +
// weight-flip sensitivity, AHP consistency checker, and Monte Carlo simulator.
// ============================================================================

const SERVICE_INFO = { name: "mcp-plugin-decision", version: "1.0.0" };
const r4 = (v) => (Number.isFinite(v) ? Number(v.toFixed(4)) : null);

function runDecisionMatrix(args) {
  const criteria = args.criteria;
  const options = args.options;
  if (!Array.isArray(criteria) || criteria.length === 0) throw new Error("Provide a non-empty criteria array.");
  if (!Array.isArray(options) || options.length < 2) throw new Error("Provide at least 2 options.");

  const rawWeights = criteria.map((c) => {
    const w = Number(c.weight ?? 1);
    if (!(w > 0)) throw new Error("Criterion weight must be > 0: " + c.name);
    return w;
  });
  const wSum = rawWeights.reduce((a, b) => a + b, 0);
  const weights = rawWeights.map((w) => w / wSum);

  const raw = options.map((opt) =>
    criteria.map((c) => {
      const v = Number(opt.scores?.[c.name]);
      if (!Number.isFinite(v)) throw new Error("Missing/invalid score for option '" + opt.name + "' on criterion '" + c.name + "'.");
      return v;
    })
  );

  const normMM = options.map(() => new Array(criteria.length).fill(0));
  const normVec = options.map(() => new Array(criteria.length).fill(0));

  for (let j = 0; j < criteria.length; j++) {
    const vals = raw.map((row) => row[j]);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const higherBetter = String(criteria[j].direction || "max").toLowerCase() !== "min";
    const normDenom = Math.sqrt(vals.reduce((s, v) => s + v * v, 0)) || 1;
    for (let i = 0; i < options.length; i++) {
      if (maxV === minV) normMM[i][j] = 1;
      else normMM[i][j] = higherBetter ? (raw[i][j] - minV) / (maxV - minV) : (maxV - raw[i][j]) / (maxV - minV);
      normVec[i][j] = (raw[i][j] / normDenom) * weights[j];
    }
  }

  const idealBest = [], idealWorst = [];
  for (let j = 0; j < criteria.length; j++) {
    const col = normVec.map((row) => row[j]);
    const higherBetter = String(criteria[j].direction || "max").toLowerCase() !== "min";
    idealBest.push(higherBetter ? Math.max(...col) : Math.min(...col));
    idealWorst.push(higherBetter ? Math.min(...col) : Math.max(...col));
  }

  const results = options.map((opt, i) => {
    const wScore = weights.reduce((s, w, j) => s + w * normMM[i][j], 0);
    let dBest = 0, dWorst = 0;
    for (let j = 0; j < criteria.length; j++) {
      dBest += (normVec[i][j] - idealBest[j]) ** 2;
      dWorst += (normVec[i][j] - idealWorst[j]) ** 2;
    }
    dBest = Math.sqrt(dBest);
    dWorst = Math.sqrt(dWorst);
    const topsis = dBest + dWorst > 0 ? dWorst / (dBest + dWorst) : 0.5;
    return { name: opt.name, weighted_score: r4(wScore), topsis_score: r4(topsis), dominated_by: [] };
  });

  for (let i = 0; i < options.length; i++) {
    for (let k = 0; k < options.length; k++) {
      if (i === k) continue;
      let allGe = true, anyGt = false;
      for (let j = 0; j < criteria.length; j++) {
        if (normMM[k][j] < normMM[i][j] - 1e-12) { allGe = false; break; }
        if (normMM[k][j] > normMM[i][j] + 1e-12) anyGt = true;
      }
      if (allGe && anyGt) results[i].dominated_by.push(options[k].name);
    }
  }

  const ranked = [...results].sort((a, b) => b.weighted_score - a.weighted_score);
  const winnerName = ranked[0].name;
  const winnerIdx = options.findIndex((o) => o.name === winnerName);

  const sensitivity = criteria.map((c, j) => {
    const baseW = weights[j];
    const baseScore = (i) => weights.reduce((s, w, k) => s + w * normMM[i][k], 0);
    const otherScore = (i) => {
      if (1 - baseW < 1e-12) return 0;
      return (baseScore(i) - baseW * normMM[i][j]) / (1 - baseW);
    };
    const wA = normMM[winnerIdx][j], oA = otherScore(winnerIdx);
    let closestFlip = null;
    for (let i = 0; i < options.length; i++) {
      if (i === winnerIdx) continue;
      const wB = normMM[i][j], oB = otherScore(i);
      const denom = (wA - oA) - (wB - oB);
      if (Math.abs(denom) < 1e-12) continue;
      const wStar = (oB - oA) / denom;
      if (wStar >= 0 && wStar <= 1) {
        const delta = wStar - baseW;
        if (!closestFlip || Math.abs(delta) < Math.abs(closestFlip.delta)) {
          closestFlip = { new_weight: r4(wStar), delta: r4(delta), new_winner: options[i].name };
        }
      }
    }
    return {
      criterion: c.name,
      current_weight: r4(baseW),
      flips_winner: Boolean(closestFlip),
      ...(closestFlip || { note: "Winner holds across all weights [0, 1]" }),
    };
  });

  return {
    winner: winnerName,
    normalized_weights: Object.fromEntries(criteria.map((c, j) => [c.name, r4(weights[j])])),
    ranking: ranked,
    pareto_frontier: results.filter((r) => r.dominated_by.length === 0).map((r) => r.name),
    sensitivity,
  };
}

const RI_TABLE = [0, 0, 0, 0.58, 0.90, 1.12, 1.24, 1.32, 1.41, 1.45, 1.49, 1.51, 1.48, 1.56, 1.57, 1.59];

function runAhp(args) {
  const criteria = args.criteria;
  if (!Array.isArray(criteria) || criteria.length < 2) throw new Error("AHP requires at least 2 criteria.");
  const n = criteria.length;
  let M;
  if (Array.isArray(args.matrix)) {
    if (args.matrix.length !== n) throw new Error("matrix size must match criteria length.");
    M = args.matrix.map((row) => row.map(Number));
  } else if (Array.isArray(args.comparisons)) {
    M = Array.from({ length: n }, () => new Array(n).fill(1));
    const idxMap = new Map(criteria.map((c, i) => [c, i]));
    for (const cmp of args.comparisons) {
      const i = idxMap.get(cmp.a), j = idxMap.get(cmp.b), ratio = Number(cmp.ratio);
      if (i === undefined || j === undefined || !(ratio > 0)) {
        throw new Error("Invalid comparison: " + JSON.stringify(cmp));
      }
      M[i][j] = ratio;
      M[j][i] = 1 / ratio;
    }
  } else {
    throw new Error("Provide either matrix (NxN) or comparisons ([{a, b, ratio}]).");
  }

  let w = new Array(n).fill(1 / n);
  for (let iter = 0; iter < 100; iter++) {
    const next = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) next[i] += M[i][j] * w[j];
    const sum = next.reduce((a, b) => a + b, 0);
    w = next.map((v) => v / sum);
  }

  let lambdaMax = 0;
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) rowSum += M[i][j] * w[j];
    lambdaMax += rowSum / w[i];
  }
  lambdaMax /= n;
  const ci = n > 1 ? (lambdaMax - n) / (n - 1) : 0;
  const ri = RI_TABLE[Math.min(n, RI_TABLE.length - 1)] || 1.59;
  const cr = ri > 0 ? ci / ri : 0;

  return {
    weights: Object.fromEntries(criteria.map((c, i) => [c, r4(w[i])])),
    lambda_max: r4(lambdaMax),
    consistency_index: r4(ci),
    consistency_ratio: r4(cr),
    consistent: cr <= 0.1,
    interpretation: cr <= 0.1 ? "Consistent (CR <= 0.10)" : "Inconsistent preferences detected (CR > 0.10); review pairwise ratios.",
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleDist(spec, rng) {
  const dist = String(spec.dist || "normal").toLowerCase();
  const randNorm = () => {
    const u1 = Math.max(1e-12, rng()), u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  if (dist === "normal") return Number(spec.mean ?? 0) + Number(spec.stdev ?? 1) * randNorm();
  if (dist === "uniform") {
    const lo = Number(spec.min ?? 0), hi = Number(spec.max ?? 1);
    return lo + (hi - lo) * rng();
  }
  if (dist === "triangular") {
    const lo = Number(spec.min), hi = Number(spec.max), mode = Number(spec.mode ?? (lo + hi) / 2);
    const u = rng(), fc = (mode - lo) / (hi - lo);
    return u < fc ? lo + Math.sqrt(u * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode));
  }
  if (dist === "lognormal") {
    const mu = Number(spec.mu ?? 0), sigma = Number(spec.sigma ?? 0.5);
    return Math.exp(mu + sigma * randNorm());
  }
  if (dist === "bernoulli") return rng() < Number(spec.p ?? 0.5) ? 1 : 0;
  if (dist === "fixed") return Number(spec.value ?? 0);
  throw new Error("Unsupported distribution: " + dist);
}

function compileExpr(expr) {
  const s = String(expr || "").trim();
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = ""; while (i < s.length && /[0-9.eE]/.test(s[i])) num += s[i++];
      tokens.push({ type: "num", val: Number(num) }); continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = ""; while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
      tokens.push({ type: "id", val: id }); continue;
    }
    if ("+-*/^(),".includes(ch)) { tokens.push({ type: "op", val: ch }); i++; continue; }
    throw new Error("Unexpected character in expression: " + ch);
  }
  let pos = 0;
  const peek = () => tokens[pos], next = () => tokens[pos++];
  const fns = { min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log: Math.log10 };
  function parseAdd() {
    let l = parseMul();
    while (peek()?.type === "op" && (peek().val === "+" || peek().val === "-")) {
      const op = next().val, r = parseMul();
      const prevL = l; l = (env) => (op === "+" ? prevL(env) + r(env) : prevL(env) - r(env));
    }
    return l;
  }
  function parseMul() {
    let l = parseUnary();
    while (peek()?.type === "op" && (peek().val === "*" || peek().val === "/")) {
      const op = next().val, r = parseUnary();
      const prevL = l; l = (env) => (op === "*" ? prevL(env) * r(env) : prevL(env) / r(env));
    }
    return l;
  }
  function parseUnary() {
    if (peek()?.type === "op" && peek().val === "-") { next(); const a = parseUnary(); return (env) => -a(env); }
    if (peek()?.type === "op" && peek().val === "+") { next(); return parseUnary(); }
    return parsePow();
  }
  function parsePow() {
    const b = parsePrimary();
    if (peek()?.type === "op" && peek().val === "^") { next(); const e = parseUnary(); return (env) => Math.pow(b(env), e(env)); }
    return b;
  }
  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error("Unexpected end of expression");
    if (t.type === "num") { next(); return () => t.val; }
    if (t.type === "id") {
      next();
      if (peek()?.type === "op" && peek().val === "(") {
        next();
        const fn = fns[t.val.toLowerCase()];
        if (!fn) throw new Error("Unknown function: " + t.val);
        const args = [parseAdd()];
        while (peek()?.type === "op" && peek().val === ",") { next(); args.push(parseAdd()); }
        if (next()?.val !== ")") throw new Error("Missing )");
        return (env) => fn(...args.map((a) => a(env)));
      }
      return (env) => {
        if (t.val in env) return env[t.val];
        if (t.val.toLowerCase() === "pi") return Math.PI;
        if (t.val.toLowerCase() === "e") return Math.E;
        throw new Error("Unknown variable: " + t.val);
      };
    }
    if (t.type === "op" && t.val === "(") { next(); const inner = parseAdd(); if (next()?.val !== ")") throw new Error("Missing )"); return inner; }
    throw new Error("Unexpected token: " + t.val);
  }
  const compiled = parseAdd();
  if (pos < tokens.length) throw new Error("Trailing token: " + tokens[pos].val);
  return compiled;
}

function pearson(xs, ys) {
  const n = xs.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

function runMonteCarlo(args) {
  const trials = Math.min(20000, Math.max(100, Number(args.trials) || 5000));
  const seed = Number.isInteger(args.seed) ? args.seed : 42;
  const rng = mulberry32(seed);
  const fn = compileExpr(args.expression);
  const varNames = Object.keys(args.variables || {});
  const inputs = Object.fromEntries(varNames.map((k) => [k, new Float64Array(trials)]));
  const outputs = new Float64Array(trials);

  for (let t = 0; t < trials; t++) {
    const env = {};
    for (const k of varNames) {
      const val = sampleDist(args.variables[k], rng);
      inputs[k][t] = val;
      env[k] = val;
    }
    outputs[t] = fn(env);
  }

  const sorted = Float64Array.from(outputs).sort();
  const pct = (p) => r4(sorted[Math.min(trials - 1, Math.floor(p * trials))]);
  let sum = 0;
  for (let i = 0; i < trials; i++) sum += outputs[i];
  const mean = sum / trials;
  let ss = 0;
  for (let i = 0; i < trials; i++) ss += (outputs[i] - mean) ** 2;
  const stdev = Math.sqrt(ss / (trials - 1));

  const sensitivity = varNames.map((k) => ({ variable: k, correlation: r4(pearson(inputs[k], outputs)) }))
    .sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  const res = {
    expression: args.expression,
    trials,
    seed,
    mean: r4(mean),
    stdev: r4(stdev),
    percentiles: { p5: pct(0.05), p10: pct(0.10), p25: pct(0.25), p50: pct(0.50), p75: pct(0.75), p90: pct(0.90), p95: pct(0.95) },
    min: r4(sorted[0]),
    max: r4(sorted[trials - 1]),
    driver_sensitivity: sensitivity,
  };
  if (args.target !== undefined && Number.isFinite(Number(args.target))) {
    const tgt = Number(args.target);
    let above = 0;
    for (let i = 0; i < trials; i++) if (outputs[i] >= tgt) above++;
    res.target = tgt;
    res.prob_ge_target = r4(above / trials);
    res.prob_lt_target = r4(1 - above / trials);
  }
  return res;
}

const TOOLS = {
  decision_matrix: {
    definition: {
      name: "decision_matrix",
      description: "Evaluate options across weighted criteria using Weighted Sum, TOPSIS, Pareto dominance filtering, and weight-flip sensitivity analysis.",
      inputSchema: {
        type: "object",
        properties: {
          criteria: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                weight: { type: "number", default: 1 },
                direction: { type: "string", enum: ["max", "min"], default: "max" },
              },
              required: ["name"],
            },
          },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: { name: { type: "string" }, scores: { type: "object" } },
              required: ["name", "scores"],
            },
          },
        },
        required: ["criteria", "options"],
      },
    },
    handler: async (args) => ({ content: [{ type: "text", text: JSON.stringify(runDecisionMatrix(args), null, 2) }] }),
  },
  decision_ahp: {
    definition: {
      name: "decision_ahp",
      description: "Analytic Hierarchy Process (AHP): derive priority weights from pairwise comparisons and check logical consistency via Consistency Ratio (CR <= 0.10).",
      inputSchema: {
        type: "object",
        properties: {
          criteria: { type: "array", items: { type: "string" } },
          matrix: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Optional full NxN pairwise ratio matrix." },
          comparisons: {
            type: "array",
            items: {
              type: "object",
              properties: { a: { type: "string" }, b: { type: "string" }, ratio: { type: "number" } },
              required: ["a", "b", "ratio"],
            },
            description: "Alternative sparse list of pairwise ratios (how much more important a is than b, e.g. 3 or 0.5).",
          },
        },
        required: ["criteria"],
      },
    },
    handler: async (args) => ({ content: [{ type: "text", text: JSON.stringify(runAhp(args), null, 2) }] }),
  },
  decision_montecarlo: {
    definition: {
      name: "decision_montecarlo",
      description: "Run up to 20,000 Monte Carlo trials over uncertain input distributions (normal, uniform, triangular, lognormal, bernoulli, fixed) and an outcome expression, returning percentiles, target probabilities, and driver sensitivity.",
      inputSchema: {
        type: "object",
        properties: {
          expression: { type: "string", description: "Outcome formula using variable names, e.g. 'revenue - (hours * rate + materials)'." },
          variables: { type: "object", description: "Map of variable name -> { dist: 'normal'|'uniform'|'triangular'|'lognormal'|'bernoulli'|'fixed', ...params }." },
          trials: { type: "number", default: 5000 },
          seed: { type: "number", default: 42 },
          target: { type: "number", description: "Optional threshold to compute P(outcome >= target)." },
        },
        required: ["expression", "variables"],
      },
    },
    handler: async (args) => ({ content: [{ type: "text", text: JSON.stringify(runMonteCarlo(args), null, 2) }] }),
  },
};

const jsonRpc = (id, body) => new Response(JSON.stringify({ jsonrpc: "2.0", id, ...body }), {
  headers: { "Content-Type": "application/json", "X-MCP-Route": "mcp-plugin-decision" },
});

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health" || url.pathname === "/decision/health") {
      return new Response(JSON.stringify({ status: "ok", service: SERVICE_INFO, tools: Object.keys(TOOLS) }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/mcp" && request.method === "POST") {
      let rpc;
      try { rpc = await request.json(); } catch { return jsonRpc(null, { error: { code: -32700, message: "Invalid JSON" } }); }
      const { id, method, params } = rpc;
      if (method === "ping") return jsonRpc(id, { result: {} });
      if (method === "initialize") {
        return jsonRpc(id, { result: { protocolVersion: params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: SERVICE_INFO } });
      }
      if (method === "tools/list") return jsonRpc(id, { result: { tools: Object.values(TOOLS).map((t) => t.definition) } });
      if (method === "tools/call") {
        const tool = TOOLS[params?.name];
        if (!tool) return jsonRpc(id, { error: { code: -32601, message: "Unknown decision tool: " + params?.name } });
        try { return jsonRpc(id, { result: await tool.handler(params?.arguments || {}) }); }
        catch (err) { return jsonRpc(id, { result: { isError: true, content: [{ type: "text", text: err.message }] } }); }
      }
      return jsonRpc(id, { error: { code: -32601, message: "Unsupported method: " + method } });
    }
    return new Response("Not Found", { status: 404 });
  },
};
