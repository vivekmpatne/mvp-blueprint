CREATE TABLE public.endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  host text NOT NULL,
  check_type text NOT NULL CHECK (check_type IN ('icmp','tcp','http')),
  check_target text,
  interval_seconds int NOT NULL DEFAULT 60 CHECK (interval_seconds BETWEEN 5 AND 300),
  timeout_ms int NOT NULL DEFAULT 2000 CHECK (timeout_ms BETWEEN 500 AND 10000),
  enabled boolean NOT NULL DEFAULT true,
  source_mode text NOT NULL DEFAULT 'live' CHECK (source_mode IN ('live','simulation')),
  scenario text NOT NULL DEFAULT 'steady' CHECK (scenario IN ('steady','latency_spike','packet_drop','outage')),
  latency_threshold_ms int NOT NULL DEFAULT 250,
  loss_threshold_pct int NOT NULL DEFAULT 20,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES public.endpoints(id) ON DELETE CASCADE,
  timestamp timestamptz NOT NULL DEFAULT now(),
  check_type text NOT NULL,
  success boolean NOT NULL,
  latency_ms double precision,
  packets_sent int,
  packets_received int,
  packets_lost int,
  error_code text,
  source_mode text NOT NULL
);
CREATE INDEX measurements_endpoint_ts ON public.measurements(endpoint_id, timestamp DESC);
CREATE INDEX measurements_ts ON public.measurements(timestamp DESC);
CREATE TABLE public.alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES public.endpoints(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('connectivity','latency_threshold','packet_loss_threshold')),
  severity text NOT NULL CHECK (severity IN ('info','warning','critical')),
  message text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX alerts_one_active ON public.alerts(endpoint_id, type) WHERE status = 'active';
GRANT ALL ON public.endpoints, public.measurements, public.alerts TO service_role;
ALTER TABLE public.endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;

INSERT INTO public.endpoints (name, host, check_type, check_target, interval_seconds, source_mode, scenario) VALUES
('Edge Gateway Frankfurt','fra-edge-01.nexus.sim','icmp',NULL,60,'simulation','steady'),
('Core API (HTTP)','example.com','http','/',60,'live','steady'),
('Payments Cluster','pay-core.nexus.sim','tcp','443',60,'simulation','latency_spike'),
('Branch VPN Mumbai','bom-vpn.nexus.sim','icmp',NULL,60,'simulation','packet_drop'),
('Legacy Mail Relay','mx-legacy.nexus.sim','tcp','25',60,'simulation','outage');