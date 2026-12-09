export type QuestionInput = {
  text: string;
  options: string[];
  correctOptionIndex: number;
};
export type PublicQuestion = { text: string; options: string[]; questionIndex: number; endsAt: number };
export type Player = { id: string; name: string; score: number; connected: boolean };
export type LiveRoom = {
  code: string;
  quizId: string;
  title: string;
  questions: QuestionInput[];
  players: Map<string, Player>;
  currentQuestionIndex: number;
  questionEndsAt: number | null;
  answers: Map<string, number>;
  status: "waiting" | "active" | "finished";
};
