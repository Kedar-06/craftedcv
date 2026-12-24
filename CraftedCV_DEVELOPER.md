> **Update (December 2026).** This document describes the project as it was before the hardening pass. Where it disagrees with the code, the code and `README.md` win. Main differences:
> - **Errors** are no longer all HTTP 400. Every error uses `{ "error": { "code", "message", "details?" } }` with proper 400/401/404/409/413/429/5xx statuses.
> - **Validation** is done with Zod on bodies, params and query (`server/schemas/`, `server/middlewares/validate.js`).
> - **AI** goes through `server/services/aiProvider.js` (OpenAI-compatible; `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`). Prompts are built on the server, requests have a timeout (default 20 s) and no retries by default. The server boots without any AI configuration. (The "no retries" claim in the old text was wrong for the SDK default, which retries twice; this is now set explicitly.)
> - **Background removal** was never wired up in the UI and has been removed from the code (state, form field and schema field).
> - **CORS** is an allow-list (`CORS_ORIGINS`); `helmet` is enabled; rate limits protect login, register, AI, analysis and public views.
> - **`GET /api/users/resumes`** is paginated and returns summaries; the Dashboard has "Load more".
> - **New:** `analyzer/` (Python NLP service), `POST /api/analysis`, `GET /api/features`, `GET /health`, the Feedback tab, Jest/pytest suites and CI.
