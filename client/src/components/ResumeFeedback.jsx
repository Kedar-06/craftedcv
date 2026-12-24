import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, ListChecks } from "lucide-react";
import api from "../configs/api";
import { getErrorMessage } from "../utils/getErrorMessage";
import { useFeatures } from "../hooks/useFeatures";
import AiNotice from "./AiNotice";

const RULE_LABELS = {
  weak_verb: "Weak verb",
  passive_voice: "Passive voice",
  missing_metric: "No measurable result",
  too_short: "Too short",
  too_long: "Too long",
  multiple_sentences: "More than one sentence",
  dense_clauses: "Dense clauses",
  first_person: "First person",
  repeated_opener: "Repeated opener",
};

// Builds the analyzer request from the current (possibly unsaved) draft.
const toPayload = (resume, jobDescription) => ({
  sections: {
    summary: resume.professional_summary || "",
    skills: resume.skills || [],
    experience: (resume.experience || []).map((e, i) => ({
      id: e._id || `exp-${i}`,
      label: [e.position, e.company].filter(Boolean).join(" @ ") || undefined,
      description: e.description || "",
    })),
    project: (resume.project || []).map((p, i) => ({
      id: p._id || `proj-${i}`,
      label: p.name || undefined,
      description: p.description || "",
    })),
  },
  ...(jobDescription.trim() ? { job_description: jobDescription } : {}),
});

const Chip = ({ children, tone = "slate" }) => {
  const tones = {
    slate: "bg-slate-100 text-slate-600",
    green: "bg-emerald-50 text-emerald-700 border border-emerald-100",
    amber: "bg-amber-50 text-amber-700 border border-amber-100",
    red: "bg-rose-50 text-rose-700 border border-rose-100",
  };
  return <span className={`px-2 py-0.5 rounded-lg text-xs font-medium ${tones[tone]}`}>{children}</span>;
};

const Finding = ({ f }) => (
  <li className="text-sm">
    <div className="flex items-start gap-2">
      {f.severity === "warn" ? (
        <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />
      ) : (
        <Info className="size-4 text-sky-500 shrink-0 mt-0.5" />
      )}
      <div>
        <span className="font-semibold text-slate-700">{RULE_LABELS[f.rule_id] || f.rule_id}: </span>
        <span className="text-slate-600">{f.message}</span>
        {f.evidence && (
          <span className="ml-1 text-xs text-slate-400">(“{f.evidence.matched}”)</span>
        )}
        {f.suggestions.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">
              {f.rule_id === "weak_verb" ? "Consider (only if accurate):" : "Ideas:"}
            </span>
            {f.suggestions.map((s) => (
              <Chip key={s}>{s}</Chip>
            ))}
          </div>
        )}
      </div>
    </div>
  </li>
);

const Keywords = ({ k }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
    <h4 className="font-bold text-slate-800">Job description keywords</h4>
    {k.coverage === null ? (
      <p className="text-sm text-slate-500">{k.note}</p>
    ) : (
      <>
        <p className="text-sm text-slate-600">
          {k.matched.length} of {k.extracted} keywords found in your resume.
        </p>
        {[
          ["Found", k.matched, "green"],
          ["Partly found (all words present, not together)", k.partial, "amber"],
          ["Not found", k.missing, "red"],
        ].map(
          ([label, items, tone]) =>
            items.length > 0 && (
              <div key={label}>
                <p className="text-xs font-semibold text-slate-500 mb-1">{label}</p>
                <div className="flex flex-wrap gap-1.5">
                  {items.map((h) => (
                    <Chip key={h.term} tone={tone}>
                      {h.term}
                    </Chip>
                  ))}
                </div>
              </div>
            ),
        )}
        <p className="text-xs text-slate-400">{k.note}</p>
      </>
    )}
  </div>
);

const ResumeFeedback = ({ resumeData }) => {
  const features = useFeatures();
  const [jobDescription, setJobDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const slowTimer = useRef(null);

  useEffect(() => () => clearTimeout(slowTimer.current), []);

  const run = async () => {
    setLoading(true);
    setError("");
    setSlow(false);
    // free-tier services can take about a minute to wake up; say so instead of looking frozen
    slowTimer.current = setTimeout(() => setSlow(true), 5000);
    try {
      const { data } = await api.post("/api/analysis", toPayload(resumeData, jobDescription));
      setResult(data.analysis);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      clearTimeout(slowTimer.current);
      setLoading(false);
      setSlow(false);
    }
  };

  // group bullets by role/project, keeping only items that have bullets
  const groups = [];
  result?.bullets.forEach((b) => {
    const key = `${b.section}:${b.item_id}`;
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, label: b.item_label || (b.section === "project" ? "Project" : "Role"), bullets: [] }));
    g.bullets.push(b);
  });
  const clean = result?.bullets.filter((b) => b.findings.length === 0).length ?? 0;

  return (
    <div className="space-y-5">
      {features.ai?.enabled === false && <AiNotice />}
      {features.analyzer?.enabled === false && (
        <AiNotice message="Resume feedback is not set up on this server." />
      )}

      <div className="space-y-2">
        <label className="text-sm font-semibold text-slate-700">
          Job description <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          value={jobDescription}
          onChange={(e) => setJobDescription(e.target.value)}
          rows={5}
          maxLength={20000}
          placeholder="Paste a job posting to see which of its keywords your resume already covers."
          className="w-full px-4 py-3 text-sm bg-slate-50/50 border border-slate-200 rounded-xl focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 outline-none"
        />
        <button
          onClick={run}
          disabled={loading || features.analyzer?.enabled === false}
          className="flex items-center gap-2 px-4 py-2.5 text-sm font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50 transition"
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <ListChecks className="size-4" />}
          {loading ? "Analyzing..." : "Analyze resume"}
        </button>
        {slow && (
          <p className="text-xs text-slate-500">
            The feedback service may be waking up. This can take up to a minute the first time.
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error} Your resume is unaffected; you can keep editing.
        </div>
      )}

      {result && (
        <div className="space-y-5">
          <p className="text-sm text-slate-600">
            Checked {result.summary.bullets_analyzed} bullet
            {result.summary.bullets_analyzed === 1 ? "" : "s"}:{" "}
            {result.summary.bullets_with_findings} with suggestions, {clean} with none.
          </p>

          {result.summary.bullets_analyzed === 0 && (
            <p className="text-sm text-slate-500">
              Add bullets to your Experience or Projects (one per line) to get feedback on them.
            </p>
          )}

          {groups.map((g) => (
            <div key={g.key} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h4 className="font-bold text-slate-800">{g.label}</h4>
              {g.bullets.map((b) => (
                <div key={b.index} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
                  <p className="text-sm text-slate-800 flex items-start gap-2">
                    {b.findings.length === 0 && (
                      <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                    )}
                    <span>{b.text}</span>
                  </p>
                  {b.findings.length > 0 && (
                    <ul className="mt-2 space-y-2 pl-1">
                      {b.findings.map((f, i) => (
                        <Finding key={i} f={f} />
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          ))}

          {result.keywords && <Keywords k={result.keywords} />}

          <p className="text-xs text-slate-400">
            Rule-based feedback (analyzer v{result.analyzer_version}, {result.mode} mode). It checks wording and
            structure only; it cannot judge whether a bullet is true or relevant.
          </p>
        </div>
      )}
    </div>
  );
};

export default ResumeFeedback;
