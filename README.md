# LiveQuiz1 — Live Quiz Game

A TypeScript MERN + Socket.IO starter implementation for the Tech Ahir Live Quiz Game assessment.

## Features
- Host creates a quiz with multiple-choice questions.
- Players join with a room code and display name.
- Host starts questions one by one.
- Server controls the 10-second answer deadline.
- One answer per player per question; late answers are rejected.
- Speed-based scoring and live leaderboard.
- Rejoining with the same player ID restores the current session score while the server process remains alive.
- MongoDB persists quiz definitions. The in-memory live session store is an MVP limitation.

## Requirements
- Node.js 20.19+ or 22.12+
- npm
- MongoDB local installation or MongoDB Atlas connection string

## Setup

### 1. Backend
```bash
cd backend
npm install
copy .env.example .env
```
On macOS/Linux use `cp .env.example .env`. Set `MONGODB_URI` in `.env`, then:
```bash
npm run dev
```
Backend runs at http://localhost:5001.

### 2. Frontend
Open another terminal:
```bash
cd frontend
npm install
copy .env.example .env
npm run dev
```
Frontend runs at http://localhost:5173.

## How to try it
1. Open the frontend in two browser windows.
2. In the first, create a quiz as host.
3. Copy the room code.
4. In the second, join as a player.
5. Host starts the quiz and publishes questions.
6. Submit an answer before the 10-second deadline.

## Important assessment/design note: 100,000 concurrent players
This repository is a working MVP, not a verified 100,000-player deployment. For that scale:
1. Run multiple stateless Socket.IO application instances behind a load balancer.
2. Use the Socket.IO Redis adapter so room broadcasts work across instances.
3. Keep authoritative quiz state and deadlines in a shared low-latency store such as Redis; persist durable quiz and result data in MongoDB.
4. Use server timestamps and atomic/idempotent answer writes keyed by `(quizId, questionIndex, playerId)` to reject duplicate and late answers.
5. Partition/shard large fan-out workloads and consider broadcasting through a horizontally scalable pub/sub layer; load-test realistic connection and message patterns.
6. Add metrics, tracing, rate limits, reconnect backoff, graceful shutdown, and capacity testing. A single Node process and in-memory state are not sufficient for 100,000 simultaneous users.

## Current limitations
- Live room state and scores are in memory. A backend restart loses active games.
- Reconnection works while the backend process is running and the client retains its player ID.
- For production, move session state to Redis and store final results durably in MongoDB.
- Authentication and host authorization are intentionally kept simple for this assessment MVP. Add proper identity/authentication before public deployment.
