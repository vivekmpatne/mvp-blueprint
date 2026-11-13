import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { backfillSimulation, checkEndpoint } from "./engine.server";
import { SYNTHETIC_50_FLEET } from "./seedCatalog";

export async function seedFleet() {
  const { data: current, error } = await supabaseAdmin.from("endpoints").select("host");
  if (error) throw new Error(error.message);
  const existingHosts = new Set((current ?? []).map((item) => item.host));
  const toInsert = SYNTHETIC_50_FLEET.filter((endpoint) => !existingHosts.has(endpoint.host));
  let seeded = 0;
  for (const endpoint of toInsert) {
    const { data, error: insertError } = await supabaseAdmin.from("endpoints").insert(endpoint).select().single();
    if (insertError) throw new Error(`Could not seed ${endpoint.name}: ${insertError.message}`);
    await backfillSimulation(data, 24);
    await checkEndpoint(data);
    seeded++;
  }
  return { seeded, total: (current?.length ?? 0) + seeded };
}

if (import.meta.main) seedFleet().then(console.log).catch((error) => { console.error(error); process.exitCode = 1; });
