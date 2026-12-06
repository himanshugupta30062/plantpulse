# PlantPulse

**Voice-powered Industrial Knowledge & Shift Operations Agent** — Built for *Build with Google Gemini* (Team Sahadhyayi).

> *Every machine speaks. Every issue gets resolved.*

## What's Included in This Prototype

- **5 Screens**:
  1. **PlantPulse Live**: Voice-first Hinglish/Hindi/English interface with Web Speech API mic, TTS playback with barge-in interruption, Machine Context panel, grounded SOP citations, and a Confirmation Gate before backend writes.
  2. **Machine Intelligence**: Live machine status (Machine 1–5) and searchable approved English SOP knowledge base (RAG).
  3. **Work Orders**: Persistent work orders with priority, assigned team, SOP reference, and unique Transaction IDs.
  4. **Shift Handover**: Shift A → Shift B handover log and open incidents.
  5. **Agent Activity**: Full audit trail of voice queries, RAG retrievals, safety guardrails, and backend writes.
- **9 Tool APIs**: `search_machine`, `search_history`, `retrieve_sop`, `check_status`, `create_incident`, `create_work_order`, `assign_team`, `notify_next_shift`, `update_handover`.
- **Dual Mode**:
  - **Live Gemini Mode**: Uses `@google/genai` (`gemini-2.5-flash`) with function calling when `GEMINI_API_KEY` is set in `.env` or entered in the top bar.
  - **Demo Mode**: Works immediately out-of-the-box without an API key so judges can test the full Machine 4 Hinglish fault -> barge-in correction -> confirmation gate -> work order -> shift handover flow.

## Quick Start

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:8080`

To run the production build locally:

```bash
npm run build
npm start
```

## Deploy to Google Cloud Run

```bash
gcloud run deploy plantpulse \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=your_key_here
```
