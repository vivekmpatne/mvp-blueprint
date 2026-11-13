import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/jobs/probe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runCycle } = await import("@/lib/nexus/engine.server");
        const n = await runCycle();
        return Response.json({ success: true, probed: n });
      },
    },
  },
});
