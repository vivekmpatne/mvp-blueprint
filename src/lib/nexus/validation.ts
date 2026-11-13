import { z } from "zod";

const FQDN = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/i;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** Blocks loopback, private, link-local/metadata and reserved targets (SSRF). */
export function isForbiddenHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local")) return true;
  if (IPV4.test(h)) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (h.includes(":")) {
    if (h === "::" || h === "::1" || h.startsWith("fe80") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff")) return true;
  }
  return false;
}

export function isValidHost(host: string) {
  const h = host.replace(/^\[|\]$/g, "");
  return FQDN.test(h) || IPV4.test(h) || (h.includes(":") && IPV6.test(h));
}

export const endpointInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    host: z.string().trim().min(1).max(253),
    check_type: z.enum(["icmp", "tcp", "http"]),
    check_target: z.string().trim().max(300).nullable(),
    interval_seconds: z.number().int().min(5).max(300),
    timeout_ms: z.number().int().min(500).max(10000),
    source_mode: z.enum(["live", "simulation"]),
    scenario: z.enum(["steady", "latency_spike", "packet_drop", "outage"]),
    latency_threshold_ms: z.number().int().min(1).max(60000),
    loss_threshold_pct: z.number().int().min(1).max(100),
  })
  .superRefine((v, ctx) => {
    if (!isValidHost(v.host)) ctx.addIssue({ code: "custom", path: ["host"], message: "Enter a valid hostname or IP address" });
    else if (v.source_mode === "live" && isForbiddenHost(v.host))
      ctx.addIssue({ code: "custom", path: ["host"], message: "Private, loopback and metadata addresses can't be probed" });
    if (v.check_type === "tcp") {
      const p = Number(v.check_target);
      if (!Number.isInteger(p) || p < 1 || p > 65535) ctx.addIssue({ code: "custom", path: ["check_target"], message: "Port must be 1–65535" });
    }
    if (v.check_type === "http" && v.check_target && !v.check_target.startsWith("/"))
      ctx.addIssue({ code: "custom", path: ["check_target"], message: "Path must start with /" });
    if (v.check_type === "icmp" && v.source_mode === "live")
      ctx.addIssue({ code: "custom", path: ["source_mode"], message: "Live ICMP isn't available on the hosted probe runner; use Simulation" });
  });
export type EndpointInput = z.infer<typeof endpointInput>;
