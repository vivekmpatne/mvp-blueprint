import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { simulate, type Scenario } from "./simulation";
import { isForbiddenHost } from "./validation";
import type { CheckType } from "./metrics";

type Endpoint = {
  id: string; name: string; host: string; check_type: string; check_target: string | null;
  interval_seconds: number; timeout_ms: number; enabled: boolean; source_mode: string; scenario: string;
  latency_threshold_ms: number; loss_threshold_pct: number; last_checked_at: string | null;
};
type ProbeResult = ReturnType<typeof simulate>;

async function probeHttp(ep: Endpoint): Promise<ProbeResult> {
  const fail = (code: string): ProbeResult => ({ success: false, latency_ms: null, packets_sent: null, packets_received: null, packets_lost: null, error_code: code });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ep.timeout_ms);
  const start = performance.now();
  try {
    const res = await fetch(`https://${ep.host}${ep.check_target || "/"}`, { method: "GET", redirect: "manual", signal: ctrl.signal });
    const ms = performance.now() - start;
    res.body?.cancel().catch(() => {});
    if (res.status >= 500) return fail("HTTP_5XX");
    if (res.status >= 400) return fail("HTTP_4XX");
    return { success: true, latency_ms: Math.round(ms * 100) / 100, packets_sent: null, packets_received: null, packets_lost: null, error_code: null };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).toLowerCase();
    if (ctrl.signal.aborted) return fail("TIMEOUT");
    if (msg.includes("dns") || msg.includes("not found") || msg.includes("enotfound")) return fail("DNS_FAILURE");
    if (msg.includes("refused")) return fail("CONNECTION_REFUSED");
    return fail("NETWORK_ERROR");
  } finally {
    clearTimeout(timer);
  }
}

async function probeTcp(ep: Endpoint): Promise<ProbeResult> {
  const fail = (code: string): ProbeResult => ({ success: false, latency_ms: null, packets_sent: null, packets_received: null, packets_lost: null, error_code: code });
  const port = Number(ep.check_target);
  const start = performance.now();
  const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ep.timeout_ms));
  try {
    const modName = "cloudflare:sockets";
    const { connect } = (await import(/* @vite-ignore */ modName)) as { connect: (a: { hostname: string; port: number }) => { opened: Promise<unknown>; close: () => Promise<void> } };
    const sock = connect({ hostname: ep.host, port });
    const r = await Promise.race([sock.opened.then(() => "ok" as const), timeout]);
    sock.close().catch(() => {});
    if (r === "timeout") return fail("TIMEOUT");
    return { success: true, latency_ms: Math.round((performance.now() - start) * 100) / 100, packets_sent: null, packets_received: null, packets_lost: null, error_code: null };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).toLowerCase();
    if (msg.includes("cloudflare:sockets") || msg.includes("cannot find")) return fail("TCP_UNSUPPORTED_RUNTIME");
    if (msg.includes("refused")) return fail("CONNECTION_REFUSED");
    return fail("NETWORK_ERROR");
  }
}

async function runProbe(ep: Endpoint, now: Date): Promise<ProbeResult & { source_mode: string }> {
  const type = ep.check_type as CheckType;
  if (ep.source_mode === "simulation") return { ...simulate(ep.id, type, ep.scenario as Scenario, now, ep.interval_seconds), source_mode: "simulation" };
  if (isForbiddenHost(ep.host)) return { success: false, latency_ms: null, packets_sent: null, packets_received: null, packets_lost: null, error_code: "FORBIDDEN_TARGET", source_mode: "live" };
  const r = type === "http" ? await probeHttp(ep) : type === "tcp" ? await probeTcp(ep) : { success: false, latency_ms: null, packets_sent: 5, packets_received: 0, packets_lost: 5, error_code: "ICMP_UNSUPPORTED" };
  return { ...r, source_mode: "live" };
}

async function upsertAlert(ep: Endpoint, type: string, breached: boolean, severity: string, message: string) {
  const db = supabaseAdmin;
  if (breached) {
    // Unique partial index dedupes: one active alert per endpoint+type.
    const { data } = await db.from("alerts").select("id").eq("endpoint_id", ep.id).eq("type", type).eq("status", "active").maybeSingle();
    if (!data) await db.from("alerts").insert({ endpoint_id: ep.id, type, severity, message });
  } else {
    await db.from("alerts").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("endpoint_id", ep.id).eq("type", type).eq("status", "active");
  }
}

async function evaluateAlerts(ep: Endpoint) {
  const { data: recent } = await supabaseAdmin.from("measurements").select("success,latency_ms,packets_sent,packets_lost").eq("endpoint_id", ep.id).order("timestamp", { ascending: false }).limit(3);
  if (!recent?.length) return;
  const last = recent[0]!;
  const consecutiveFails = recent.slice(0, 2).length === 2 && recent.slice(0, 2).every((m) => !m.success);
  if (consecutiveFails) await upsertAlert(ep, "connectivity", true, "critical", `${ep.name} is unreachable (2+ consecutive failed checks)`);
  else if (last.success) await upsertAlert(ep, "connectivity", false, "", "");

  if (last.success && last.latency_ms != null) {
    await upsertAlert(ep, "latency_threshold", last.latency_ms > ep.latency_threshold_ms, "warning", `${ep.name} latency ${last.latency_ms.toFixed(0)}ms exceeds ${ep.latency_threshold_ms}ms`);
  }
  if (ep.check_type === "icmp" && last.packets_sent) {
    const loss = ((last.packets_lost ?? 0) / last.packets_sent) * 100;
    if (last.success || loss < 100) await upsertAlert(ep, "packet_loss_threshold", loss >= ep.loss_threshold_pct, "warning", `${ep.name} packet loss ${loss.toFixed(0)}% ≥ ${ep.loss_threshold_pct}%`);
  }
}

export async function checkEndpoint(ep: Endpoint) {
  const now = new Date();
  try {
    const r = await runProbe(ep, now);
    await supabaseAdmin.from("measurements").insert({ endpoint_id: ep.id, check_type: ep.check_type, timestamp: now.toISOString(), ...r });
    await supabaseAdmin.from("endpoints").update({ last_checked_at: now.toISOString() }).eq("id", ep.id);
    await evaluateAlerts(ep);
  } catch (e) {
    console.error("probe failed", ep.id, e);
  }
}

/** Runs every due, enabled endpoint in parallel; each probe is isolated. */
export async function runCycle(force = false) {
  const { data: eps } = await supabaseAdmin.from("endpoints").select("*").eq("enabled", true);
  const now = Date.now();
  const due = (eps ?? []).filter((e) => force || !e.last_checked_at || now - new Date(e.last_checked_at).getTime() >= e.interval_seconds * 1000 - 2000);
  await Promise.allSettled(due.map((e) => checkEndpoint(e)));
  // Retention: keep 8 days.
  await supabaseAdmin.from("measurements").delete().lt("timestamp", new Date(now - 8 * 86400e3).toISOString());
  return due.length;
}

/** Backfill simulated history so charts have data on first view. */
export async function backfillSimulation(ep: Endpoint, hours = 24) {
  const rows = [];
  const step = 5 * 60e3;
  for (let t = Date.now() - hours * 3600e3; t < Date.now(); t += step) {
    rows.push({ endpoint_id: ep.id, check_type: ep.check_type, timestamp: new Date(t).toISOString(), source_mode: "simulation", ...simulate(ep.id, ep.check_type as CheckType, ep.scenario as Scenario, new Date(t), 300) });
  }
  await supabaseAdmin.from("measurements").insert(rows);
}
