import type { CheckType } from "./metrics";

export type Scenario = "steady" | "latency_spike" | "packet_drop" | "outage";

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic: same endpoint + scenario + time bucket => same result. */
export function simulate(endpointId: string, type: CheckType, scenario: Scenario, at: Date, bucketSec = 10) {
  const bucket = Math.floor(at.getTime() / (bucketSec * 1000));
  const r = rng(hash(`${endpointId}:${scenario}:${bucket}`));
  const base = 18 + (hash(endpointId) % 40);
  const jitter = () => (r() - 0.5) * 6;
  let success = true;
  let latency: number | null = base + jitter();
  let sent: number | null = type === "icmp" ? 5 : null;
  let received: number | null = sent;
  let error: string | null = null;

  if (scenario === "latency_spike") {
    const phase = (bucket % 30) / 30;
    latency = base + Math.sin(phase * Math.PI) * 320 + jitter() * 4;
  }
  if (scenario === "packet_drop" && type === "icmp") {
    received = 5 - (r() < 0.8 ? 1 : 0) - (r() < 0.2 ? 1 : 0);
  } else if (scenario === "packet_drop" && r() < 0.2) {
    success = false;
  }
  if (scenario === "outage") success = false;

  if (type === "icmp" && received === 0) success = false;
  if (!success) {
    latency = null;
    if (type === "icmp") received = 0;
    error = type === "http" ? "HTTP_5XX" : "TIMEOUT";
  }
  return {
    success,
    latency_ms: latency == null ? null : Math.round(Math.max(1, latency) * 100) / 100,
    packets_sent: sent,
    packets_received: received,
    packets_lost: sent == null ? null : sent - (received ?? 0),
    error_code: error,
  };
}
