# Krikbuzz Live — Architecture

## Overview

Krikbuzz Live is a real-time cricket match centre split into:
- **Client (`client/`):** Mobile-first React + Vite + Tailwind PWA (with Capacitor native wrapper) served via Vercel (`https://krikbuzz-live-tawny-alpha.vercel.app`).
- **Backend (`server/`):** Node.js + Express + `ws` WebSocket server + `node:sqlite` (WAL mode) + optional Redis Pub/Sub (`ioredis`), deployed via Docker on Render (`https://krikbuzz-jv85.onrender.com`).

```mermaid
flowchart LR
  Fan["Mobile / Web Client (PWA)"] -->|HTTPS /api/*| Express["Express REST API"]
  Fan <-->|"WSS /ws?matchId=demo&since=seq"| WSHub["MatchHub (ws)"]
  Sim["BallSimulator (2.5s loop)"] -->|1. Persist ball| DB[("SQLite / Postgres")]
  Sim -->|2. Immediate fan-out| WSHub
  Sim -.->|3. Async non-blocking| AI["AI Engine (Commentary / Moderation / Q&A)"]
  AI -->|4. Update & push commentary| WSHub
  WSHub <-->|Multi-instance pub/sub| Redis[("Redis")]
```

---

## Key Walkthrough Decisions

### 1. How a reconnecting fan gets missed balls
- Every delivery is persisted with a strictly increasing per-match integer `seq`.
- The client tracks `lastSeqRef` and connects to `/ws?matchId=<id>&since=<lastSeq>`.
- On connection (`server/src/pubsub.ts`), `MatchHub` marks the client as `isSyncing = true`, queries `db.getBallsSince(matchId, sinceSeq)` in ascending `seq` order, and replays every missed ball first.
- Any live deliveries broadcast while replay is in flight are queued in `meta.liveBuffer`, then flushed deduplicated by `seq <= meta.lastDeliveredSeq` before sending `sync_complete`.

### 2. How we stop the AI from inventing stats
- **Ball Commentary (`M6a`):** Receives only the single delivery's JSON (`batsman`, `bowler`, `runs`, `extraType`, `isWicket`, `score`, `overs`), and runs asynchronously after the ball is broadcast so it never blocks the live feed.
- **Ask the Match (`M6b`):** `answerMatchQuestion` (`server/src/ai.ts`) first rejects out-of-scope queries (career records, weather, pitch reports, future predictions). Core metrics (score, top scorer, best bowler, run rate, boundaries, extras, last ball) are computed deterministically from SQLite aggregations (`db.getMatchStats`). When an external LLM key is configured, only that pre-computed JSON is provided with strict grounding instructions to refuse anything absent from the JSON.

### 3. What breaks first at 100,000 fans
1. **Single-process WebSocket fan-out & event loop saturation:** Serializing and writing 100,000 `ws.send()` frames per ball on one Node.js process will spike CPU and exceed OS file-descriptor/memory limits.
2. **SQLite write/read contention:** Single-writer SQLite works great for a demo/single-node setup, but concurrent chat, predictions, and stats queries at 100k scale will bottleneck.

**Scaling path:**
- Horizontally scale WebSocket servers behind a load balancer using Redis Pub/Sub (`MatchHub` already supports `REDIS_URL`), pre-serializing each ball's JSON once per node.
- Move persistent storage from SQLite to Postgres with read replicas for `/balls`, `/leaderboard`, and `/ask`, and Redis for rate-limiting (`chatRateBuckets`) and hot match state caching.
