import mongoose, { Schema } from "mongoose";

const QuestionSchema = new Schema({
  text: { type: String, required: true },
  options: { type: [String], required: true },
  correctOptionIndex: { type: Number, required: true }
}, { _id: false });

const QuizSchema = new Schema({
  title: { type: String, required: true, trim: true },
  questions: { type: [QuestionSchema], required: true }
}, { timestamps: true });

export const QuizModel = mongoose.model("Quiz", QuizSchema);
