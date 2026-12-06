# PlantPulse

**Voice-powered Industrial Knowledge & Shift Operations Agent** — Built for *Build with Google Gemini* (Team Sahadhyayi).

> *Every machine speaks. Every issue gets resolved.*

## Prototype screens

1. **PlantPulse Live** — Hindi/Hinglish/English voice and text interaction, grounded SOP citations, and an operator confirmation gate before backend writes.
2. **Machine Intelligence** — Machine registry and approved SOP knowledge base.
3. **Work Orders** — Maintenance work orders with priority, assigned team, SOP reference, and transaction IDs.
4. **Shift Handover** — Shift handover records and open incidents.
5. **Agent Activity** — Audit trail for retrievals, safety guardrails, writes, and CMMS sync attempts.
6. **Validation & CMMS** — SOP retrieval evaluation (top-1, Recall@3, MRR), local retrieval latency, handover-record field integrity, and manual CMMS webhook sync tests.

## Important benchmark boundaries

The built-in validation suite uses a small, deterministic text dataset. Its latency measurement covers local machine lookup and SOP retrieval only. It does **not** measure microphone capture, speech-to-text, Gemini inference, network time, or speech playback. The Hinglish ASR-style case is a typed transcript, not real audio under factory noise.

Handover validation currently checks required fields on stored handover records. It does not yet prove that every open incident, work order, and safety concern is represented in each handover. Do not present these prototype metrics as independently validated factory performance.

## CMMS configuration

The connector supports a generic REST/webhook endpoint. Configure it on the **backend only**:

```bash
CMMS_API_URL=https://your-cmms-sandbox.example.com/work-orders
CMMS_API_KEY=your-server-side-token
```

For Cloud Run, set these as service environment variables or secrets. Never enter or commit CMMS credentials in frontend code. The UI distinguishes the local demo mirror from an external webhook that has merely been configured. A sync is considered successful only when the external endpoint returns a successful HTTP status. Use a sandbox endpoint during testing; each manual sync sends a real work-order payload.

The generic connector currently sends a POST payload. SAP PM, IBM Maximo, MaintainX, Fiix, or other systems may require a dedicated adapter for their authentication, schema, and lifecycle APIs.

## Quick start

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:8080`

Set `GEMINI_API_KEY` in a local `.env` file to enable Gemini 2.5 Flash. Without it, PlantPulse uses the offline deterministic demo agent and synthetic plant data.

Production build:

```bash
npm run build
npm start
```

## Deploy to Google Cloud Run

Configure secrets/environment variables in Cloud Run rather than committing them:

```bash
gcloud run deploy plantpulse \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated
```

Set `GEMINI_API_KEY`, and optionally `CMMS_API_URL` / `CMMS_API_KEY`, through Cloud Run environment configuration or Secret Manager.
