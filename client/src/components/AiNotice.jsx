import React from "react";
import { Info } from "lucide-react";

// Shown when AI suggestions can't be used. Says plainly what still works.
const AiNotice = ({ message }) => (
  <div
    role="status"
    className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
  >
    <Info className="size-4 shrink-0 mt-0.5" />
    <span>
      {message || "AI suggestions are unavailable right now."} You can keep writing and
      saving, and the Feedback tab still works without AI.
    </span>
  </div>
);

export default AiNotice;
