import { useEffect, useState } from "react";
import api from "../configs/api";

// Which optional server features are switched on (AI suggestions, resume feedback).
// While loading, or if the request fails, features are assumed on so the UI isn't blocked unnecessarily;
// every feature call still handles its own failure.
const DEFAULTS = { ai: { enabled: true }, analyzer: { enabled: true } };
let cached = null;
let inflight = null;

export const useFeatures = () => {
  const [features, setFeatures] = useState(cached ?? DEFAULTS);

  useEffect(() => {
    if (cached) return;
    inflight ??= api
      .get("/api/features")
      .then(({ data }) => (cached = data))
      .catch(() => null)
      .finally(() => (inflight = null));
    let live = true;
    inflight.then((data) => live && data && setFeatures(data));
    return () => {
      live = false;
    };
  }, []);

  return features;
};

// true when an API error means "the AI provider can't help right now" (disabled, rate limited, timeout, down)
export const isAiError = (error) =>
  String(error?.response?.data?.error?.code ?? "").startsWith("AI_");
