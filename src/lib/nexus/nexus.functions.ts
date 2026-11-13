import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { endpointInput } from "./validation";

const db = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export const getDashboard = createServerFn({ method: "GET" })
  .inputValidator(z.object({ window: z.enum(["1h", "24h", "7d"]) }))
  .handler(async ({ data }) => {
    try {
      const s = await db();
      const ms = { "1h": 3600e3, "24h": 86400e3, "7d": 7 * 86400e3 }[data.window];
      const since = new Date(Date.now() - ms).toISOString();
      const [eps, meas, alerts] = await Promise.all([
        s.from("endpoints").select("*").order("created_at"),
        s.from("measurements").select("endpoint_id,timestamp,check_type,success,latency_ms,packets_sent,packets_received,packets_lost,error_code,source_mode").gte("timestamp", since).order("timestamp", { ascending: true }).limit(20000),
        s.from("alerts").select("*").order("created_at", { ascending: false }).limit(100),
      ]);
      if (eps.error) throw new Error(eps.error.message);
      return { endpoints: eps.data ?? [], measurements: meas.data ?? [], alerts: alerts.data ?? [], serverTime: new Date().toISOString() };
    } catch (error) {
      if (process.env.NODE_ENV !== "development" || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_URL) throw error;
      const now = new Date().toISOString();
      const endpoints = [
        { id: "demo-ep-1", name: "Core API (HTTP)", host: "api.nexus.sim", check_type: "http", check_target: "https://example.com", interval_seconds: 60, timeout_ms: 3000, enabled: true, source_mode: "simulation", scenario: "steady", latency_threshold_ms: 150, loss_threshold_pct: 10, last_checked_at: now, created_at: now },
        { id: "demo-ep-2", name: "Payments Cluster", host: "pay-core.nexus.sim", check_type: "tcp", check_target: "443", interval_seconds: 60, timeout_ms: 3000, enabled: true, source_mode: "simulation", scenario: "latency_spike", latency_threshold_ms: 150, loss_threshold_pct: 10, last_checked_at: now, created_at: now },
        { id: "demo-ep-3", name: "Legacy Mail Relay", host: "mx-legacy.nexus.sim", check_type: "tcp", check_target: "25", interval_seconds: 60, timeout_ms: 3000, enabled: true, source_mode: "simulation", scenario: "outage", latency_threshold_ms: 150, loss_threshold_pct: 10, last_checked_at: now, created_at: now },
      ];
      return { endpoints, measurements: [], alerts: [{ id: "demo-alert-1", endpoint_id: "demo-ep-3", type: "connectivity", severity: "critical", message: "Host unreachable: 0.0% availability", status: "active", created_at: now, resolved_at: null }], serverTime: now };
    }
  });

export const saveEndpoint = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string().uuid().nullable(), values: endpointInput }))
  .handler(async ({ data }) => {
    const s = await db();
    const { backfillSimulation, checkEndpoint } = await import("./engine.server");
    if (data.id) {
      const { data: ep, error } = await s.from("endpoints").update({ ...data.values, updated_at: new Date().toISOString() }).eq("id", data.id).select().single();
      if (error) throw new Error(error.message);
      return ep;
    }
    const { data: ep, error } = await s.from("endpoints").insert(data.values).select().single();
    if (error) throw new Error(error.message);
    if (ep.source_mode === "simulation") await backfillSimulation(ep);
    await checkEndpoint(ep);
    return ep;
  });

export const setEnabled = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string().uuid(), enabled: z.boolean() }))
  .handler(async ({ data }) => {
    const s = await db();
    await s.from("endpoints").update({ enabled: data.enabled, updated_at: new Date().toISOString() }).eq("id", data.id);
    return { ok: true };
  });

export const deleteEndpoint = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    const s = await db();
    await s.from("endpoints").delete().eq("id", data.id);
    return { ok: true };
  });

export const runNow = createServerFn({ method: "POST" }).handler(async () => {
  const { runCycle } = await import("./engine.server");
  return { probed: await runCycle(true) };
});

export const resolveAlert = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    const s = await db();
    await s.from("alerts").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", data.id);
    return { ok: true };
  });
