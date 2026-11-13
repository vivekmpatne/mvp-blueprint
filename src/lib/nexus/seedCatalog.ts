import type { Scenario } from "./simulation";

export type SyntheticEndpointSeed = {
  name: string; host: string; check_type: "icmp" | "tcp" | "http"; check_target: string | null;
  interval_seconds: number; timeout_ms: number; enabled: boolean; source_mode: "simulation";
  scenario: Scenario; latency_threshold_ms: number; loss_threshold_pct: number;
};

const tiers: Array<[string, string, SyntheticEndpointSeed["check_type"], string | null]> = [
  ["Global WAN Backbone & SD-WAN Tunnels", "Core WAN Hub Frankfurt", "icmp", null], ["Global WAN Backbone & SD-WAN Tunnels", "Core WAN Hub London", "icmp", null],
  ["Global WAN Backbone & SD-WAN Tunnels", "Core WAN Hub Ashburn", "icmp", null], ["Global WAN Backbone & SD-WAN Tunnels", "Core WAN Hub Tokyo", "icmp", null],
  ["Global WAN Backbone & SD-WAN Tunnels", "Branch SD-WAN Mumbai", "icmp", null], ["Global WAN Backbone & SD-WAN Tunnels", "Branch SD-WAN Singapore", "icmp", null],
  ["Global WAN Backbone & SD-WAN Tunnels", "Branch SD-WAN Sydney", "icmp", null], ["Global WAN Backbone & SD-WAN Tunnels", "Branch SD-WAN Sao Paulo", "icmp", null],
  ["Global WAN Backbone & SD-WAN Tunnels", "HQ VPN Gateway Frankfurt", "tcp", "443"], ["Global WAN Backbone & SD-WAN Tunnels", "Disaster Recovery Link Zurich", "icmp", null],
  ["Perimeter Security, Ingress & DNS", "Anycast DNS Primary", "tcp", "53"], ["Perimeter Security, Ingress & DNS", "Anycast DNS Secondary", "tcp", "53"],
  ["Perimeter Security, Ingress & DNS", "Primary Web Application Firewall", "http", "443"], ["Perimeter Security, Ingress & DNS", "API Gateway Ingress", "http", "443"],
  ["Perimeter Security, Ingress & DNS", "Public Load Balancer East", "tcp", "443"], ["Perimeter Security, Ingress & DNS", "Public Load Balancer West", "tcp", "443"],
  ["Perimeter Security, Ingress & DNS", "Mail Security Gateway", "tcp", "25"], ["Perimeter Security, Ingress & DNS", "Remote Access VPN Concentrator", "tcp", "443"],
  ["Core Microservices & APIs", "Core API", "http", "443"], ["Core Microservices & APIs", "Payments Cluster", "tcp", "443"],
  ["Core Microservices & APIs", "Auth Service", "http", "443"], ["Core Microservices & APIs", "Identity Provider", "http", "443"],
  ["Core Microservices & APIs", "Customer Profile Service", "http", "8443"], ["Core Microservices & APIs", "Order Orchestrator", "http", "8443"],
  ["Core Microservices & APIs", "Inventory Service", "http", "8443"], ["Core Microservices & APIs", "Notification Worker", "tcp", "5672"],
  ["Core Microservices & APIs", "Event Stream Broker", "tcp", "9092"], ["Core Microservices & APIs", "Internal GraphQL Gateway", "http", "443"],
  ["Storage & Data Shards", "Orders PostgreSQL Primary", "tcp", "5432"], ["Storage & Data Shards", "Orders PostgreSQL Replica", "tcp", "5432"],
  ["Storage & Data Shards", "Customer Database Shard 01", "tcp", "5432"], ["Storage & Data Shards", "Customer Database Shard 02", "tcp", "5432"],
  ["Storage & Data Shards", "Redis Cache Primary", "tcp", "6379"], ["Storage & Data Shards", "Redis Cache Replica", "tcp", "6379"],
  ["Storage & Data Shards", "Object Storage Gateway", "http", "443"], ["Storage & Data Shards", "Backup Storage Target", "tcp", "9000"],
  ["Storage & Data Shards", "Search Index Cluster", "http", "9200"], ["Storage & Data Shards", "Metrics Time Series DB", "http", "9090"],
  ["Edge CDN PoPs", "Frankfurt Edge CDN PoP", "http", "443"], ["Edge CDN PoPs", "Mumbai Edge CDN PoP", "http", "443"],
  ["Edge CDN PoPs", "New York Edge CDN PoP", "http", "443"], ["Edge CDN PoPs", "Singapore Edge CDN PoP", "http", "443"],
  ["Edge CDN PoPs", "Sydney Edge CDN PoP", "http", "443"], ["Edge CDN PoPs", "Sao Paulo Edge CDN PoP", "http", "443"],
  ["Edge CDN PoPs", "Origin Shield Proxy", "http", "443"], ["Edge CDN PoPs", "Legacy Mail Relay", "tcp", "25"],
  ["Internal Infrastructure", "Core Gateway", "icmp", null], ["Internal Infrastructure", "Perimeter Firewall", "icmp", null],
  ["Internal Infrastructure", "Distribution Switch 01", "icmp", null], ["Internal Infrastructure", "Distribution Switch 02", "icmp", null],
  ["Internal Infrastructure", "Kubernetes Control Plane", "tcp", "6443"], ["Internal Infrastructure", "Bastion Host", "tcp", "22"],
];

const slug = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const SYNTHETIC_50_FLEET: SyntheticEndpointSeed[] = tiers.map(([tier, name, check_type, check_target], index) => ({
  name: `${name} · ${tier.split(" ")[0]}`, host: `${slug(name)}.nexus.sim`, check_type: check_type === "http" ? "http" : check_type,
  check_target: check_type === "http" ? `https://sim.invalid:${check_target}` : check_target, interval_seconds: 60, timeout_ms: 3000, enabled: true,
  source_mode: "simulation", scenario: index % 17 === 4 ? "packet_drop" : index % 19 === 7 ? "latency_spike" : index % 23 === 13 ? "outage" : "steady",
  latency_threshold_ms: check_type === "icmp" ? 100 : 150, loss_threshold_pct: 10,
}));
