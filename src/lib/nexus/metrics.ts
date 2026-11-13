export type CheckType = "icmp" | "tcp" | "http";
export type Measurement = {
  timestamp: string;
  check_type: string;
  success: boolean;
  latency_ms: number | null;
  packets_sent: number | null;
  packets_received: number | null;
  packets_lost: number | null;
  error_code: string | null;
  source_mode: string;
};
export type Window = "1h" | "24h" | "7d";
export const WINDOW_MS: Record<Window, number> = { "1h": 3600e3, "24h": 86400e3, "7d": 7 * 86400e3 };

/** Availability % = successful / total checks in window. null => N/A. */
export function availability(ms: Measurement[]): number | null {
  if (ms.length === 0) return null;
  return (ms.filter((m) => m.success).length / ms.length) * 100;
}

/** Latency stats over successful probes only. */
export function latencyStats(ms: Measurement[]) {
  const vals = ms.filter((m) => m.success && m.latency_ms != null).map((m) => m.latency_ms as number);
  if (vals.length === 0) return { avg: null, min: null, max: null };
  return {
    avg: vals.reduce((a, b) => a + b, 0) / vals.length,
    min: Math.min(...vals),
    max: Math.max(...vals),
  };
}

/** ICMP-only packet loss % from sent/received counts. Non-ICMP returns null. */
export function packetLoss(ms: Measurement[]): number | null {
  const icmp = ms.filter((m) => m.check_type === "icmp" && m.packets_sent != null && m.packets_sent > 0);
  if (icmp.length === 0) return null;
  const sent = icmp.reduce((a, m) => a + (m.packets_sent ?? 0), 0);
  const lost = icmp.reduce((a, m) => a + (m.packets_sent! - (m.packets_received ?? 0)), 0);
  return (lost / sent) * 100;
}

/** TCP/HTTP request failure rate (never called packet loss). */
export function failureRate(ms: Measurement[]): number | null {
  const req = ms.filter((m) => m.check_type !== "icmp");
  if (req.length === 0) return null;
  return (req.filter((m) => !m.success).length / req.length) * 100;
}

export type Status = "online" | "offline" | "unknown" | "paused";
export function classify(enabled: boolean, latest: Measurement | undefined): Status {
  if (!enabled) return "paused";
  if (!latest) return "unknown";
  return latest.success ? "online" : "offline";
}

export function fmt(n: number | null | undefined, digits = 1, unit = "") {
  return n == null ? "N/A" : `${n.toFixed(digits)}${unit}`;
}
