import { useEffect, useMemo, useState } from "react";
import { io, Socket } from "socket.io-client";

const API = import.meta.env.VITE_API_URL || "http://localhost:5001";
type QuestionDraft = { text: string; options: string[]; correctOptionIndex: number };
type Leader = { id: string; name: string; score: number };
type PublicQuestion = { text: string; options: string[]; questionIndex: number; endsAt: number };

export default function App() {
  const [mode, setMode] = useState<"home"|"host"|"player">("home");
  const [title, setTitle] = useState("Friday Night Quiz");
  const [drafts, setDrafts] = useState<QuestionDraft[]>([
    { text: "Which language runs in a web browser?", options: ["JavaScript", "C", "Java", "Python"], correctOptionIndex: 0 }
  ]);
  const [code, setCode] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [socket, setSocket] = useState<Socket|null>(null);
  const [question, setQuestion] = useState<PublicQuestion|null>(null);
  const [leaderboard, setLeaderboard] = useState<Leader[]>([]);
  const [timeLeft, setTimeLeft] = useState(0);
  const [message, setMessage] = useState("");
  const [answered, setAnswered] = useState(false);
  const [result, setResult] = useState("");
  const [quizStatus, setQuizStatus] = useState("waiting");

  useEffect(() => {
    if (!question) return;
    const tick = () => setTimeLeft(Math.max(0, Math.ceil((question.endsAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 150);
    return () => window.clearInterval(timer);
  }, [question]);

  useEffect(() => {
    if (!socket) return;
    socket.on("question:started", (q: PublicQuestion) => {
      setQuestion(q); setAnswered(false); setResult(""); setMessage("Question is live!");
    });
    socket.on("question:ended", (payload: { correctOptionIndex: number; leaderboard: Leader[] }) => {
      setAnswered(true); setMessage(`Question ended. Correct option: ${payload.correctOptionIndex + 1}`);
      setLeaderboard(payload.leaderboard);
    });
    socket.on("leaderboard:update", setLeaderboard);
    socket.on("quiz:finished", (payload: { leaderboard: Leader[] }) => {
      setQuizStatus("finished"); setLeaderboard(payload.leaderboard); setMessage("Quiz finished!");
    });
    socket.on("answer:received", (payload: { correct: boolean; points: number }) => {
      setResult(payload.correct ? `Correct! +${payload.points} points` : "Not quite. 0 points");
      setAnswered(true);
    });
    return () => {
      socket.off("question:started"); socket.off("question:ended");
      socket.off("leaderboard:update"); socket.off("quiz:finished"); socket.off("answer:received");
    };
  }, [socket]);

  const connect = () => {
    const s = io(API);
    setSocket(s);
    return s;
  };

  async function createQuiz() {
    try {
      const response = await fetch(`${API}/api/quizzes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, questions: drafts })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not create quiz");
      setCode(data.code); setRoomCode(data.code); setMode("host");
      const s = connect();
      s.emit("room:join", { code: data.code, name: "Host" }, (reply: any) => {
        if (!reply?.ok) setMessage(reply?.message || "Host connection failed");
        else setMessage("Quiz created. Share the room code with players.");
      });
    } catch (e) { setMessage(e instanceof Error ? e.message : "Something went wrong"); }
  }

  function joinRoom() {
    const s = connect();
    s.emit("room:join", { code: roomCode, name: playerName, playerId: localStorage.getItem(`livequiz-${roomCode}`) || undefined }, (reply: any) => {
      if (!reply?.ok) { setMessage(reply?.message || "Could not join"); return; }
      localStorage.setItem(`livequiz-${roomCode}`, reply.playerId);
      setPlayerId(reply.playerId); setRoomCode(roomCode.toUpperCase());
      setQuestion(reply.question); setLeaderboard(reply.leaderboard); setQuizStatus(reply.status);
      setMode("player"); setMessage(`Welcome, ${playerName}!`);
    });
  }

  function nextQuestion() {
    socket?.emit("host:next-question", { code }, (reply: any) => setMessage(reply?.ok ? "Next question started." : reply?.message || "Could not start question"));
  }
  function submitAnswer(optionIndex: number) {
    socket?.emit("answer:submit", { optionIndex }, (reply: any) => {
      if (!reply?.ok) setMessage(reply?.message || "Answer rejected");
    });
  }
  const sortedLeaders = useMemo(() => leaderboard, [leaderboard]);

  function updateDraft(index: number, patch: Partial<QuestionDraft>) {
    setDrafts(prev => prev.map((q, i) => i === index ? { ...q, ...patch } : q));
  }

  return <main className="shell">
    <header><div className="brand-mark">LQ</div><div><strong>LiveQuiz</strong><span>THE LIVE SHOW EXPERIENCE</span></div><div className="live-pill"><i/> LIVE QUIZ</div></header>
    {mode === "home" && <section className="hero">
      <p className="eyebrow">THINK FAST. PLAY TO WIN.</p><h1>Every second<br/><em>counts.</em></h1>
      <p className="sub">A real-time quiz arena. Join the room, beat the clock, climb the leaderboard.</p>
      <div className="choice-grid">
        <button className="choice-card" onClick={() => setMode("host")}><span>01 / HOST</span><b>Create a quiz</b><small>Set questions and run your show →</small></button>
        <button className="choice-card" onClick={() => setMode("player")}><span>02 / PLAYER</span><b>Join a game</b><small>Enter a room code and compete →</small></button>
      </div>
    </section>}
    {mode === "host" && !code && <section className="panel">
      <button className="back" onClick={() => setMode("home")}>← Back</button><p className="eyebrow">HOST CONTROL ROOM</p><h2>Create your quiz</h2>
      <label>Quiz title<input value={title} onChange={e => setTitle(e.target.value)} /></label>
      {drafts.map((q, i) => <div className="question-editor" key={i}>
        <label>Question {i+1}<input value={q.text} onChange={e => updateDraft(i,{text:e.target.value})}/></label>
        <div className="option-grid">{q.options.map((o,j) => <label key={j}>Option {j+1}<input value={o} onChange={e => updateDraft(i,{options:q.options.map((v,k)=>k===j?e.target.value:v)})}/></label>)}</div>
        <label>Correct answer<select value={q.correctOptionIndex} onChange={e => updateDraft(i,{correctOptionIndex:Number(e.target.value)})}>{q.options.map((o,j)=><option value={j} key={j}>{j+1} — {o}</option>)}</select></label>
      </div>)}
      <button className="secondary" onClick={() => setDrafts(p => [...p,{text:"",options:["","","",""],correctOptionIndex:0}])}>+ Add question</button>
      <button className="primary" onClick={createQuiz}>Create room →</button>
    </section>}
    {mode === "host" && code && <section className="panel">
      <button className="back" onClick={() => {setMode("home");setCode("");socket?.disconnect();setSocket(null);}}>← Exit room</button>
      <p className="eyebrow">YOUR ROOM CODE</p><div className="room-code">{code}</div><p className="sub">Players can join using this code.</p>
      <div className="host-actions"><button className="primary" onClick={nextQuestion}>Start / Next question →</button><span>{question ? `Question ${question.questionIndex+1} is live` : "Waiting to start"}</span></div>
      {question && <div className="live-question"><small>LIVE QUESTION · {timeLeft}s LEFT</small><h3>{question.text}</h3><div className="option-grid">{question.options.map((o,i)=><div className="option-display" key={i}>{String.fromCharCode(65+i)}. {o}</div>)}</div></div>}
      <Leaderboard leaders={sortedLeaders}/>
      <p className="notice">{message}</p>
    </section>}
    {mode === "player" && !playerId && <section className="panel join-panel">
      <button className="back" onClick={() => setMode("home")}>← Back</button><p className="eyebrow">PLAYER LOBBY</p><h2>Ready to play?</h2>
      <label>Your name<input placeholder="Enter your display name" value={playerName} onChange={e => setPlayerName(e.target.value)}/></label>
      <label>Room code<input className="code-input" placeholder="E.G. A1B2C3" value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())}/></label>
      <button className="primary" onClick={joinRoom} disabled={!playerName.trim() || !roomCode.trim()}>Join game →</button>
    </section>}
    {mode === "player" && playerId && <section className="panel">
      <button className="back" onClick={() => {setPlayerId("");setMode("home");socket?.disconnect();setSocket(null);}}>← Leave game</button>
      <p className="eyebrow">ROOM {roomCode} · PLAYER</p><h2>{question ? "Make it count." : "You're in!"}</h2>
      {question ? <div className="live-question"><div className="timer">{timeLeft}</div><small>SECONDS REMAINING</small><h3>{question.text}</h3><div className="answer-grid">{question.options.map((o,i)=><button disabled={answered || timeLeft===0} onClick={() => submitAnswer(i)} key={i}>{String.fromCharCode(65+i)} <span>{o}</span></button>)}</div>{result && <p className="result">{result}</p>}</div> : <p className="sub">Waiting for the host to start the next question…</p>}
      <Leaderboard leaders={sortedLeaders}/>
      <p className="notice">{message}</p>
    </section>}
    {message && mode === "home" && <p className="notice">{message}</p>}
    <footer><span>LIVEQUIZ1</span><span>BUILT FOR THE MOMENT</span></footer>
  </main>;
}

function Leaderboard({ leaders }: { leaders: Leader[] }) {
  return <div className="leaderboard"><div className="section-heading"><div><p className="eyebrow">THE RANKINGS</p><h3>Leaderboard</h3></div><span>{leaders.length} PLAYERS</span></div>
    {leaders.length === 0 ? <p className="empty">Waiting for players to join…</p> : leaders.slice(0,10).map((p,i)=><div className="leader-row" key={p.id}><b className="rank">{String(i+1).padStart(2,"0")}</b><span>{p.name}</span><strong>{p.score.toLocaleString()} <small>PTS</small></strong></div>)}
  </div>;
}
