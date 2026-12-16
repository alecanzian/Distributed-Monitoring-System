import { useEffect, useState, type FormEvent } from "react";
import type { ApiClient } from "./client.js";
import { checkRule, ruleFailure, type RuleDraft } from "./rule-form.js";

const EMPTY: RuleDraft = { metric: "", comparator: ">", threshold: "" };

type Notice = { kind: "ok" | "error"; text: string };

/** Lets an operator create an alert rule by choosing a metric the tenant stores, never by typing one. */
export function RuleForm({ client }: { client: ApiClient }) {
  const [metrics, setMetrics] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<RuleDraft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let cancelled = false;
    void client.metrics().then((result) => {
      if (cancelled) return;
      if (result.ok) setMetrics(result.data);
      else setLoadError("The metric list could not be loaded.");
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = checkRule(draft, metrics);
    if (!check.ok) {
      setNotice({ kind: "error", text: check.message });
      return;
    }

    setBusy(true);
    setNotice(null);
    const result = await client.createRule(check.rule);
    setBusy(false);
    if (result.ok) {
      setNotice({
        kind: "ok",
        text: `Rule saved: ${check.rule.metric} ${check.rule.comparator} ${check.rule.threshold}.`,
      });
      setDraft({ ...draft, threshold: "" });
      return;
    }
    setNotice({ kind: "error", text: ruleFailure(result) });
  }

  return (
    <div className="rule-form">
      <h3 className="section-subtitle">New alert rule</h3>
      <form onSubmit={submit} className="toolbar">
        <label>
          Metric
          <select
            value={draft.metric}
            onChange={(event) => setDraft({ ...draft, metric: event.target.value })}
            disabled={metrics.length === 0}
          >
            <option value="">{metrics.length === 0 ? "Loading…" : "Choose a metric"}</option>
            {metrics.map((metric) => (
              <option key={metric} value={metric}>
                {metric}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fires when the average is
          <select
            value={draft.comparator}
            onChange={(event) =>
              setDraft({ ...draft, comparator: event.target.value === "<" ? "<" : ">" })
            }
          >
            <option value=">">above</option>
            <option value="<">below</option>
          </select>
        </label>
        <label>
          Threshold
          <input
            inputMode="decimal"
            value={draft.threshold}
            onChange={(event) => setDraft({ ...draft, threshold: event.target.value })}
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Saving…" : "Create rule"}
        </button>
      </form>
      {loadError !== null && <p role="alert" className="error-text">{loadError}</p>}
      {notice !== null && (
        <p role={notice.kind === "error" ? "alert" : "status"} className={notice.kind === "error" ? "error-text" : "muted"}>
          {notice.text}
        </p>
      )}
    </div>
  );
}
