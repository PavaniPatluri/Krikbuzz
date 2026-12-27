# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI commentary, over predictions, moderated fan chat, and grounded match Q&A.

## Live Deployment

- **Frontend (Vercel):** https://krikbuzz-live-tawny-alpha.vercel.app
- **Backend API & WebSocket (Render):** https://krikbuzz-jv85.onrender.com

## Quick Start

```powershell
npm install
npm --prefix client install
npm run build
npm start
```

Open `http://localhost:3001`.

- **Demo Fan:** `fan@krikbuzz.live` / `fan123`
- **Demo Admin:** `admin@krikbuzz.live` / `admin123`

Run contract & integration tests:
```powershell
npm test
```

## API Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ token, user }`
- `POST /api/auth/login` `{ email, password }` → `{ token, user }`
- `GET /api/matches` → `{ matches }`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls }`
- `WS /ws?matchId=<id>&since=<seq>` → replays missed `{ type: "ball", seq, ball }` messages in order before streaming live balls
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`0-5` | `6-10` | `11+`)
- `GET /api/matches/:id/leaderboard` → `{ leaderboard }`
- `POST /api/matches/:id/chat` `{ text }` (5 msgs / 10s rate limit; HTTP `422` on abuse)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer }`
- `POST /api/matches/:id/simulate` (Admin only)

## Multi-Instance Scaling (G1)

Set `REDIS_URL=redis://localhost:6379` (or run `docker compose up --build`) to fan out WebSocket events across multiple server instances via Redis Pub/Sub.
