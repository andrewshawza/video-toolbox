import { useEffect, useState } from "react";
import { eta, type Job } from "../lib/jobs";
import { basename } from "../lib/paths";

interface Props {
  jobs: Job[];
  cancel: (id: string) => void;
  reveal: (path: string) => void;
  clearFinished: () => void;
}

export function QueuePanel({ jobs, cancel, reveal, clearFinished }: Props) {
  const [now, setNow] = useState(Date.now());
  const active = jobs.some((j) => j.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);

  if (jobs.length === 0) return null;
  const finished = jobs.some((j) => ["done", "failed", "cancelled"].includes(j.status));

  return (
    <section className="queue">
      <div className="queue-head">
        <h3>Jobs</h3>
        {finished && <button className="link" onClick={clearFinished}>Clear finished</button>}
      </div>
      <ul>
        {jobs.map((j) => {
          const left = eta(j, now);
          return (
            <li key={j.id} className={`job ${j.status}`}>
              <span className="job-icon">
                {{ queued: "…", running: "◐", done: "✓", failed: "✕", cancelled: "–" }[j.status]}
              </span>
              <span className="job-label" title={j.output}>
                {j.output ? basename(j.output) : j.label}
                {j.output && <small className="dim"> {j.label}</small>}
              </span>
              {j.status === "running" && (
                <>
                  <span className="bar"><span style={{ width: `${Math.round(j.progress * 100)}%` }} /></span>
                  <span className="dim pct">
                    {Math.round(j.progress * 100)}%{left !== null ? ` · ${Math.ceil(left)}s left` : ""}
                  </span>
                </>
              )}
              {j.status === "failed" && <span className="err" title={j.error}>{j.error?.split("\n").at(-1)}</span>}
              {j.status === "cancelled" && <span className="dim">Cancelled</span>}
              {j.status === "queued" && <span className="dim">Waiting</span>}
              <span className="job-actions">
                {(j.status === "running" || j.status === "queued") && <button onClick={() => cancel(j.id)}>Cancel</button>}
                {j.status === "done" && j.output && j.kind === "export" && <button onClick={() => reveal(j.output!)}>Show in Finder</button>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
