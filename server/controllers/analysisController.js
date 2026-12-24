import { analyze } from "../services/analyzerClient.js";

// POST: /api/analysis
// Rule-based feedback from the Python analyzer. Independent of the LLM: it works when AI is off.
export const analyzeResume = async (req, res) => {
  const analysis = await analyze(req.body);
  return res.status(200).json({ analysis });
};
