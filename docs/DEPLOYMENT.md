# Deployment

```mermaid
flowchart LR
  U["Browser"] -->|"HTTPS"| V["Vercel: React SPA"]
  U -->|"HTTPS + JWT"| A["Render: Node API"]
  A -->|"HTTPS + X-API-Key"| P["Render: Python analyzer"]
  A --> M[("MongoDB Atlas")]
  A -.->|"optional"| L["LLM API"]
  A --> I["ImageKit"]
```

The three pieces deploy independently. The only coupling is configuration: the frontend needs the API's URL (`VITE_BASE_URL`), the API needs the frontend's origin (`CORS_ORIGINS`) and the analyzer's URL and shared key.

> `render.yaml` and `client/vercel.json` are provided as starting points. `render.yaml` follows Render's documented blueprint format but **has not been validated against Render**; review it in the dashboard, or create the services manually with the same settings. Nothing in this repository has been deployed.

## 1. MongoDB Atlas

Create a cluster and a database user, then allow the API's outbound addresses in Network Access (Render's free tier has no fixed IP, so Atlas projects commonly allow `0.0.0.0/0` and rely on the database credentials; decide whether that is acceptable for you). Copy the connection string **without** a database name; the API appends `/resume-builder`. Use a user with access to that one database only.

## 2. Analyzer (Render web service, Python)

| Setting | Value |
|---|---|
| Root directory | `analyzer` |
| Build command | `pip install -r requirements.txt` |
| Start command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1` |
| Health check path | `/health` |
| Python version | `PYTHON_VERSION=3.11.9` (the version CI uses; check the format Render expects) |

Environment: `ANALYZER_API_KEY` (a long random value; the same one goes to the API). Optional: `ANALYZER_USE_SPACY=false` for lite mode if memory is a problem. Keep **one worker**; each worker loads its own copy of the model.

## 3. API (Render web service, Node)

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm ci` |
| Start command | `node server.js` |
| Health check path | `/health` (200 only while the database is connected) |
| Node version | `NODE_VERSION=22` (Mongoose 9 needs Node >= 20.19; `engines` is set) |

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (also stops Express from ever printing stack traces) |
| `MONGODB_URI` | Atlas string, no database name |
| `JWT_SECRET` | 32+ random characters. **Existing sessions are invalidated if you change it** |
| `CORS_ORIGINS` | Exact frontend origin(s), e.g. `https://resume-builder-with-nlp-feedback.vercel.app`, no trailing path. Vercel preview URLs are **not** allowed unless you list them |
| `TRUST_PROXY` | `1` to start; see below |
| `IMAGEKIT_PRIVATE_KEY` | Optional; only photo upload needs it |
| `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Optional; your OpenAI-compatible provider. Omit all three to run without AI |
| `ANALYZER_URL` | The analyzer's public `https://…onrender.com` URL |
| `ANALYZER_API_KEY` | Same value as on the analyzer |

The server refuses to start (and logs why) if `MONGODB_URI` is missing, `JWT_SECRET` is shorter than 32 characters, or the database can't be reached within 10 seconds.

### Verify `TRUST_PROXY`

Rate limits identify clients by IP. Behind Render's proxy the app must be told how many proxy hops to trust, or every user looks like the proxy (one person's failed logins would lock everyone out), and trusting too many lets a client spoof its address. `1` is a starting point, not a verified value. After the first deploy: check the API logs for an `express-rate-limit` validation warning about `X-Forwarded-For`; then temporarily set `RATE_LIMIT_LOGIN_MAX=2` and confirm that failed logins from two different networks (laptop and phone data) are counted separately.

## 4. Frontend (Vercel)

Import the repo with **Root Directory `client`**; framework preset Vite. Set `VITE_BASE_URL` to the API's URL (no trailing slash). `client/vercel.json` rewrites every path to `index.html`, which the app needs because it uses client-side routes (`/app/builder/:id`, `/view/:id`). Without it a refresh on those pages returns 404. After deploying, add the Vercel URL to the API's `CORS_ORIGINS`.

## Service-to-service security

The analyzer is on a public URL, because Render's free web services [can't receive private-network traffic](https://render.com/docs/free), so it is protected by a shared secret instead:

- Every `/v1/analyze` call needs `X-API-Key` matching `ANALYZER_API_KEY` (compared in constant time). Without the variable set the analyzer answers 503, so a missing key can't leave it open.
- Only the Node API holds the key. The browser never sees the analyzer URL or key (tested).
- `/health` is open and returns only status, mode and version. API docs endpoints are disabled.
- Use HTTPS URLs. The shared secret protects access, not content; the analyzer stores nothing and logs no resume text.
- Rotating the key means changing it in both services.

## Free-tier behavior to expect

Per [Render's free-tier docs](https://render.com/docs/free) (checked December 2026; confirm the current terms, they change), free web services have 512 MB RAM and 0.1 CPU, **spin down after 15 minutes without inbound traffic**, and take about a minute to start again.

What that means here:

- **First request after idle is slow.** The API wakes first (login or a page load), and the analyzer wakes the first time someone clicks "Analyze resume". They can wake one after the other. The Feedback tab shows "the feedback service may be waking up" after 5 seconds, and the API waits up to `ANALYZER_TIMEOUT_MS` (default 60 s) before giving a clear timeout message.
- **Rate-limit counters reset** when the API restarts or sleeps. They are in memory and per instance. That is acceptable for one free instance; a shared store (for example Redis) would be needed before running several.
- **Memory.** Measured locally the analyzer peaked at about 182 MB in spaCy mode ([MEASUREMENTS.md](MEASUREMENTS.md)), but that is not a Render measurement. Watch Render's memory graph after deploy; switch to lite mode if it climbs.
- A keep-alive pinger would avoid cold starts but isn't included; whether to use one is your call (it uses free instance hours).

## Pre-flight checklist

- [ ] Atlas user and network access set; connection string has no database name
- [ ] `JWT_SECRET` is 32+ random characters and isn't reused anywhere
- [ ] `ANALYZER_API_KEY` is identical on both Render services
- [ ] `CORS_ORIGINS` is the exact Vercel origin (scheme + host, no trailing slash)
- [ ] `VITE_BASE_URL` on Vercel points at the API
- [ ] `NODE_ENV=production` and `NODE_VERSION` >= 20.19 on the API
- [ ] `GET <api>/health` returns `{"status":"ok","db":"up"}`; `GET <analyzer>/health` returns `ok`
- [ ] `GET <api>/api/features` shows what you expect for `ai` and `analyzer`
- [ ] Register, create a resume, save, open the public link, run the Feedback tab
- [ ] With `AI_ENABLED=false`: AI buttons are disabled with a notice, Feedback still works
- [ ] Print a resume longer than one page to PDF and check it isn't clipped (not yet tested)
- [ ] `TRUST_PROXY` verified as described above
