export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface Job {
  id: string;
  kind: "export" | "proxy";
  label: string;
  /** Final output path; known once the job starts. */
  output?: string;
  /** Expected output length in seconds, for the progress bar. */
  duration: number;
  progress: number;
  status: JobStatus;
  error?: string;
  startedAt?: number;
  /** Builds the args just before running (resolves unique paths, writes list files). */
  prepare: () => Promise<{ args: string[]; output: string }>;
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

export function eta(job: Job, now: number): number | null {
  if (job.status !== "running" || !job.startedAt || job.progress < 0.02) return null;
  const elapsed = (now - job.startedAt) / 1000;
  if (elapsed < 1) return null;
  return (elapsed / job.progress) * (1 - job.progress);
}
