import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { endpointInput } from "./validation";

const db = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export const getDashboard = createServerFn({ method: "GET" })
  .inputValidator(z.object({ window: z.enum(["1h", "24h", "7d"]) }))
  .handler(async ({ data }) => {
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
