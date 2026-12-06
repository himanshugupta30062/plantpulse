import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { GoogleGenAI } from '@google/genai';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
const ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

const knowledge = [
  { title: 'Conveyor belt — abnormal vibration', category: 'Maintenance', body: 'Stop the conveyor using the approved stop procedure, keep clear of moving parts, notify the shift supervisor, and record the equipment ID and symptoms. Only authorised personnel may inspect or isolate equipment. Never bypass a guard or interlock.' },
  { title: 'Machine guarding and lockout', category: 'Safety', body: 'Before maintenance, follow the site-specific lockout/tagout procedure. Isolate all energy sources, apply personal locks and tags, and verify zero energy using the approved method. Never rely on an emergency stop as an energy-isolation device.' },
  { title: 'Shift handover essentials', category: 'Operations', body: 'Record equipment status, open work orders, safety observations, quality deviations, material constraints, temporary controls, and the owner of each follow-up.' }
];

app.get('/api/health', (_req, res) => res.json({ ok: true, geminiConfigured: Boolean(ai) }));
app.get('/api/knowledge', (_req, res) => res.json(knowledge));
app.post('/api/assistant', async (req, res) => {
  const question = String(req.body?.message || '').trim();
  if (!question) return res.status(400).json({ error: 'Enter a question first.' });
  if (!ai) return res.status(503).json({ error: 'Gemini is not configured. Add GEMINI_API_KEY to your local .env file.' });
  const notes = knowledge.map(x => '[' + x.category + '] ' + x.title + ': ' + x.body).join('\n');
  const prompt = `You are PlantPulse, a careful industrial shift-operations assistant. Use only the reference notes for site-procedure claims. If they do not answer the question, say so and direct the operator to their supervisor or approved site SOP. Never advise bypassing guards, interlocks, permits, or lockout/tagout. For immediate danger, tell the operator to follow the site's emergency procedure and alert the supervisor. Be concise. Make clear this demo contains sample guidance, not verified site instructions.\n\nReference notes:\n${notes}\n\nQuestion: ${question}`;
  try {
    const result = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: prompt });
    res.json({ answer: result.text || 'I could not generate an answer. Please try again.' });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Gemini request failed. Check the API key and try again.' });
  }
});
const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log('PlantPulse API listening on port ' + port));