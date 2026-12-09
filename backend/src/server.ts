import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "node:http";
import mongoose from "mongoose";
import { randomBytes, randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { QuizModel } from "./models.js";
import type { LiveRoom, QuestionInput, Player } from "./types.js";

const PORT = Number(process.env.PORT || 5001);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const QUESTION_DURATION_MS = 10_000;
const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json({ limit: "1mb" }));

const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: CLIENT_ORIGIN, methods: ["GET", "POST"] } });
const rooms = new Map<string, LiveRoom>();

function makeCode() { return randomBytes(3).toString("hex").toUpperCase(); }
function leaderboard(room: LiveRoom) {
  return [...room.players.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map(({ id, name, score }) => ({ id, name, score }));
}
function emitLeaderboard(room: LiveRoom) {
  io.to(room.code).emit("leaderboard:update", leaderboard(room));
}
function publicQuestion(room: LiveRoom) {
  if (room.currentQuestionIndex < 0) return null;
  const q = room.questions[room.currentQuestionIndex];
  if (!q || room.questionEndsAt === null) return null;
  return { text: q.text, options: q.options, questionIndex: room.currentQuestionIndex, endsAt: room.questionEndsAt };
}
function endQuestion(room: LiveRoom) {
  const q = room.questions[room.currentQuestionIndex];
  if (!q) return;
  room.status = "active";
  io.to(room.code).emit("question:ended", {
    correctOptionIndex: q.correctOptionIndex,
    leaderboard: leaderboard(room)
  });
  emitLeaderboard(room);
}
function startQuestion(room: LiveRoom) {
  const nextIndex = room.currentQuestionIndex + 1;
  if (nextIndex >= room.questions.length) {
    room.status = "finished";
    room.questionEndsAt = null;
    io.to(room.code).emit("quiz:finished", { leaderboard: leaderboard(room) });
    return;
  }
  room.currentQuestionIndex = nextIndex;
  room.answers.clear();
  room.questionEndsAt = Date.now() + QUESTION_DURATION_MS;
  room.status = "active";
  io.to(room.code).emit("question:started", publicQuestion(room));
  setTimeout(() => {
    const current = rooms.get(room.code);
    if (current === room && current.questionEndsAt !== null &&
        current.currentQuestionIndex === nextIndex && Date.now() >= current.questionEndsAt) {
      endQuestion(current);
    }
  }, QUESTION_DURATION_MS + 5);
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.post("/api/quizzes", async (req, res) => {
  try {
    const { title, questions } = req.body as { title?: string; questions?: QuestionInput[] };
    if (!title?.trim() || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ message: "Title and at least one question are required." });
    }
    for (const q of questions) {
      if (!q.text?.trim() || !Array.isArray(q.options) || q.options.length < 2 ||
          q.options.some((o) => !o?.trim()) || !Number.isInteger(q.correctOptionIndex) ||
          q.correctOptionIndex < 0 || q.correctOptionIndex >= q.options.length) {
        return res.status(400).json({ message: "Each question needs text, at least two options, and a valid correct option." });
      }
    }
    const quiz = await QuizModel.create({ title: title.trim(), questions });
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const room: LiveRoom = {
      code, quizId: quiz.id, title: quiz.title, questions: quiz.questions as unknown as QuestionInput[],
      players: new Map(), currentQuestionIndex: -1, questionEndsAt: null,
      answers: new Map(), status: "waiting"
    };
    rooms.set(code, room);
    return res.status(201).json({ code, quizId: quiz.id, title: quiz.title });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Could not create quiz." });
  }
});

io.on("connection", (socket) => {
  socket.on("room:join", ({ code, name, playerId }: { code: string; name: string; playerId?: string }, ack?: (v: unknown) => void) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return ack?.({ ok: false, message: "Room not found." });
    if (room.status === "finished") return ack?.({ ok: false, message: "This quiz has finished." });
    const id = playerId && room.players.has(playerId) ? playerId : randomUUID();
    const player: Player = room.players.get(id) || { id, name: String(name || "Player").trim().slice(0, 30), score: 0, connected: true };
    player.connected = true;
    room.players.set(id, player);
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.data.playerId = id;
    ack?.({
      ok: true, playerId: id, title: room.title, status: room.status,
      question: publicQuestion(room), leaderboard: leaderboard(room)
    });
    emitLeaderboard(room);
  });

  socket.on("answer:submit", ({ optionIndex }: { optionIndex: number }, ack?: (v: unknown) => void) => {
    const code = socket.data.roomCode as string | undefined;
    const playerId = socket.data.playerId as string | undefined;
    const room = code ? rooms.get(code) : undefined;
    if (!room || !playerId || room.status !== "active" || room.questionEndsAt === null) {
      return ack?.({ ok: false, message: "No active question." });
    }
    if (Date.now() > room.questionEndsAt) return ack?.({ ok: false, message: "Time is up." });
    if (room.answers.has(playerId)) return ack?.({ ok: false, message: "You have already answered." });
    const q = room.questions[room.currentQuestionIndex];
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= q.options.length) {
      return ack?.({ ok: false, message: "Invalid option." });
    }
    room.answers.set(playerId, optionIndex);
    const correct = optionIndex === q.correctOptionIndex;
    const remaining = Math.max(0, room.questionEndsAt - Date.now());
    const points = correct ? 100 + Math.floor((remaining / QUESTION_DURATION_MS) * 100) : 0;
    const player = room.players.get(playerId)!;
    player.score += points;
    ack?.({ ok: true, correct, points });
    socket.emit("answer:received", { correct, points });
    emitLeaderboard(room);
  });

  socket.on("host:next-question", ({ code }: { code: string }, ack?: (v: unknown) => void) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return ack?.({ ok: false, message: "Room not found." });
    if (room.questionEndsAt && Date.now() < room.questionEndsAt) {
      return ack?.({ ok: false, message: "Wait until the current question ends." });
    }
    startQuestion(room);
    ack?.({ ok: true });
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode as string | undefined;
    const id = socket.data.playerId as string | undefined;
    const player = code && id ? rooms.get(code)?.players.get(id) : undefined;
    if (player) player.connected = false;
  });
});

async function main() {
  if (process.env.MONGODB_URI) {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MongoDB connected");
  } else {
    console.warn("MONGODB_URI missing: database connection is disabled.");
  }
  httpServer.listen(PORT, () => console.log(`LiveQuiz1 API running on http://localhost:${PORT}`));
}
main().catch((error) => { console.error("Startup failed:", error); process.exit(1); });
