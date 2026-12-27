import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createApp } from '../src/app.js';

async function runTests() {
  const { app, hub, simulator, db } = createApp({
    dbPath: ':memory:',
    startDemoSimulator: false,
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  hub.attachWebSocketServer(wss);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const wsBase = `ws://127.0.0.1:${address.port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    // 2. Auth signup & login + roles
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'newfan@test.com', password: 'secret', name: 'New Fan' }),
    });
    assert.equal(signupRes.status, 201);
    const signupData = (await signupRes.json()) as { token: string; user: { role: string; name: string } };
    assert.ok(signupData.token);
    assert.equal(signupData.user.role, 'fan');

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminData = (await adminLoginRes.json()) as { token: string; user: { role: string } };
    assert.equal(adminData.user.role, 'admin');

    // 3. Admin-only simulate enforcement
    const simUnauth = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: 'POST' });
    assert.equal(simUnauth.status, 401);

    const simFan = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}` },
    });
    assert.equal(simFan.status, 403);

    // 4. Simulate balls: 1 wide + 6 legal balls = 1.0 overs
    const wideRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraType: 'wide' }),
    });
    assert.equal(wideRes.status, 200);

    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminData.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ runs: 1 }),
      });
      assert.equal(r.status, 200);
    }

    const matchRes = await fetch(`${baseUrl}/api/matches/demo`);
    const matchJson = (await matchRes.json()) as { match: { overs: string; legalBalls: number; runs: number; lastSeq: number } };
    assert.equal(matchJson.match.overs, '1.0');
    assert.equal(matchJson.match.legalBalls, 6);
    assert.equal(matchJson.match.runs, 7);
    assert.equal(matchJson.match.lastSeq, 7);

    // 5. GET /api/matches/:id/balls?since=4
    const ballsSinceRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=4`);
    assert.equal(ballsSinceRes.status, 200);
    const ballsSinceJson = (await ballsSinceRes.json()) as { balls: Array<{ seq: number }> };
    assert.deepEqual(
      ballsSinceJson.balls.map((b) => b.seq),
      [5, 6, 7]
    );

    // 6. WebSocket reconnect catch-up since=5 before live ball #8
    const receivedSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=5`);
      let synced = false;
      const timeout = setTimeout(() => reject(new Error('WS test timed out')), 5000);

      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          receivedSeqs.push(msg.seq);
          if (synced && msg.seq === 8) {
            clearTimeout(timeout);
            ws.close();
            resolve();
          }
        } else if (msg.type === 'sync_complete') {
          synced = true;
          // Now trigger live ball #8
          await fetch(`${baseUrl}/api/matches/demo/simulate`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${adminData.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ runs: 4 }),
          });
        }
      });
      ws.on('error', reject);
    });
    assert.deepEqual(receivedSeqs, [6, 7, 8]);

    // 7. Predictions (M4): locked for over 1, open for over 2
    const lockedPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(lockedPred.status, 409);

    // Note: ball #8 already started over 2! So over 3 is open.
    const openPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 3, bucket: '6-10' }),
    });
    assert.equal(openPred.status, 201);

    const dupPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 3, bucket: '0-5' }),
    });
    assert.equal(dupPred.status, 409);

    // Complete over 2 (5 more balls) + over 3 (6 balls of 1 run = 6 runs -> exact 6-10!)
    for (let i = 0; i < 5; i++) {
      await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminData.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ runs: 0 }),
      });
    }
    for (let i = 0; i < 6; i++) {
      await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminData.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ runs: 1 }),
      });
    }

    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lbJson = (await lbRes.json()) as { leaderboard: Array<{ name: string; points: number }> };
    assert.equal(lbJson.leaderboard[0].name, 'New Fan');
    assert.equal(lbJson.leaderboard[0].points, 10);

    // 8. Chat moderation (422) & rate limit (429)
    const abuseRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'You are a total idiot and moron' }),
    });
    assert.equal(abuseRes.status, 422);

    for (let i = 0; i < 5; i++) {
      const okChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `Go India! #${i + 1}` }),
      });
      assert.equal(okChat.status, 201);
    }
    const rateLimited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signupData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'One too many!' }),
    });
    assert.equal(rateLimited.status, 429);

    // 9. Ask the match (M6b)
    const askTop = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(askTop.status, 200);
    const askTopJson = (await askTop.json()) as { answer: string };
    assert.match(askTopJson.answer, /top scorer/i);

    const askOut = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is Virat Kohli career ODI average?' }),
    });
    assert.equal(askOut.status, 200);
    const askOutJson = (await askOut.json()) as { answer: string };
    assert.match(askOutJson.answer, /live match data|don't have/i);

    console.log('ALL CONTRACT & INTEGRATION TESTS PASSED (9/9)');
  } finally {
    simulator.stopAll();
    await hub.close();
    db.db.close();
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
