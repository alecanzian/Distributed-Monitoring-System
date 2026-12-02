/** One metric value from one machine at one time (A3, A4). */
export interface Sample {
  machineId: string;
  site: string;
  metric: string;
  value: number;
  /** Epoch milliseconds. */
  ts: number;
}

export interface Point {
  ts: number;
  value: number;
}

export interface MachineState {
  machineId: string;
  site: string;
  status: "ok" | "down";
  lastSeen: number;
  latest: Record<string, number>;
}

/** Where an agent gets its values: generated (simulated) or read from a Prometheus node_exporter. */
export type AgentSource = { kind: "simulated" } | { kind: "node_exporter"; url: string };

/** What an agent receives when it enrolls: its place in the system, its credential and its source. */
export interface AgentConfig {
  site: string;
  machineId: string;
  intervalMs: number;
  credential: string;
  source?: AgentSource;
}
