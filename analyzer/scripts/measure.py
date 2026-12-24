"""Measures the analyzer's startup time, resident memory and request latency.

Run it on the machine you care about (your laptop, or a Render shell) and quote the numbers it prints:
    python scripts/measure.py            # both modes
It starts the real server (one uvicorn worker) as a subprocess, so the numbers include the web stack.
Linux only (reads /proc). Results are only valid for the machine, CPU and Python version they ran on."""
import json
import os
import platform
import statistics
import subprocess
import sys
import time

import httpx

PORT = 8765
KEY = "measure-key"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BULLETS = [
    "Responsible for the login service and its release process",
    "Worked on the dashboard UI for the analytics team in React",
    "Reduced API latency by 40% by adding Redis caching to hot endpoints",
    "The checkout flow was redesigned and shipped to all users",
    "Helped the support team with customer tickets every week",
    "Built a REST API serving 10k users with FastAPI and PostgreSQL",
]
JD = ("We are looking for a Backend Engineer with strong Python, FastAPI and PostgreSQL experience. "
      "You will build REST APIs, work with Docker and Kubernetes and maintain CI/CD pipelines on AWS. "
      "Experience with Redis and React is a plus. ") * 12  # ~3 KB


def payload(n_bullets: int) -> dict:
    items = [{"id": f"e{i}", "description": "\n".join(BULLETS[(i + j) % len(BULLETS)] for j in range(6))}
             for i in range(n_bullets // 6)]
    return {"sections": {"summary": "Backend engineer.", "skills": ["Python", "Docker", "Redis"],
                         "experience": items, "project": []}, "job_description": JD}


def proc_kb(pid: int, field: str) -> int:
    for line in open(f"/proc/{pid}/status"):
        if line.startswith(field):
            return int(line.split()[1])
    return 0


def run(mode: str, n_req: int = 40) -> dict:
    env = {**os.environ, "ANALYZER_API_KEY": KEY, "ANALYZER_USE_SPACY": "true" if mode == "spacy" else "false"}
    t0 = time.time()
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(PORT), "--workers", "1"],
                         cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        while True:
            try:
                if httpx.get(f"http://127.0.0.1:{PORT}/health", timeout=1).status_code == 200:
                    break
            except httpx.HTTPError:
                time.sleep(0.05)
            if time.time() - t0 > 120:
                raise TimeoutError("server did not start")
        startup = time.time() - t0
        idle = proc_kb(p.pid, "VmRSS") / 1024
        out = {"mode": mode, "startup_s": round(startup, 2), "idle_rss_mb": round(idle, 1)}
        for label, n in (("30_bullets", 30), ("150_bullets", 150)):
            body, lat = payload(n), []
            for _ in range(n_req):
                t = time.perf_counter()
                r = httpx.post(f"http://127.0.0.1:{PORT}/v1/analyze", json=body, headers={"X-API-Key": KEY}, timeout=60)
                assert r.status_code == 200, r.text
                lat.append((time.perf_counter() - t) * 1000)
            lat.sort()
            out[label] = {"p50_ms": round(statistics.median(lat)), "p95_ms": round(lat[int(len(lat) * .95) - 1]),
                          "first_ms": round(lat[0]), "requests": n_req}
        out["rss_after_load_mb"] = round(proc_kb(p.pid, "VmRSS") / 1024, 1)
        out["peak_rss_mb"] = round(proc_kb(p.pid, "VmHWM") / 1024, 1)
        return out
    finally:
        p.terminate()
        p.wait()


if __name__ == "__main__":
    modes = sys.argv[1:] or ["lite", "spacy"]
    env = {"python": platform.python_version(), "platform": platform.platform(), "cpus": os.cpu_count()}
    print(json.dumps({"environment": env, "results": [run(m) for m in modes]}, indent=2))
