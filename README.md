# PlantPulse

**Voice-powered Industrial Knowledge & Shift Operations Agent**  
Built by **Team Sahadhyayi** for the **Build with Google Gemini** hackathon.

PlantPulse helps plant-floor teams report machine problems in everyday language, find relevant maintenance instructions, review proposed actions, track work orders, and pass useful context to the next shift.

> **Prototype notice:** PlantPulse is a hackathon prototype. The included plant, machine, incident, work-order and handover records may be sample data. It is not connected to live plant sensors or a production maintenance operation unless an organisation has separately configured and validated those integrations.

## What you can do

| Area | What it does |
| --- | --- |
| **Report Issue** | Describe a machine issue by voice or text in English, Hindi or Hinglish. PlantPulse analyses the report, searches relevant procedures and proposes a next step. |
| **Plant Overview** | Review the demo plant, machines and their recorded operational information. Sample status is not a live sensor reading or safety clearance. |
| **Work Orders** | Review maintenance tasks, including priority, machine, assigned team, procedure reference and status. |
| **Shift Handover** | Review shift updates, open items and receipt acknowledgements. Acknowledgement means the next shift received the handover; it does not mean the work is complete or the machine is safe. |
| **Activity History** | Review recorded agent, safety, maintenance and system events. Audit entries are not proof that physical work was completed. |
| **Validation & CMMS** | Run built-in AI quality checks, inspect optional voice benchmarks and review whether confirmed work orders were accepted by a connected maintenance system. |

## How a typical issue report works

1. **Describe the problem** — speak or type what happened and identify the machine where possible.
2. **Review the guidance** — PlantPulse searches its available maintenance procedures and presents relevant information.
3. **Check the proposed action** — safety-sensitive cases may be held back or escalated rather than receiving an unsupported instruction.
4. **Confirm or cancel** — review the proposed maintenance action before confirming it. A confirmation is required before the prototype creates the corresponding incident/work order.
5. **Track and hand over** — review the recorded work order and include outstanding information in a shift handover.

PlantPulse is decision support, not a replacement for approved site procedures, qualified personnel, lockout/tagout (LOTO), or local safety rules. Never treat an AI response as permission to perform hazardous work.

## Technology

- **Frontend:** React 19, Vite 6, JavaScript and Lucide icons
- **Backend:** Node.js 22, Express 4
- **AI:** Google Gemini via the `@google/genai` SDK; Gemini 2.5 Flash for request/response agent turns
- **Live voice:** Gemini Live ephemeral-token provisioning and browser microphone streaming for transcription
- **Knowledge retrieval:** local SOP catalogue and deterministic retrieval/evaluation utilities
- **Authentication:** optional Google Identity Services sign-in, with server-side ID-token verification and role checks for restricted administrative actions
- **CMMS:** local demo sandbox and optional native MaintainX REST adapter
- **Deployment:** Docker container on Google Cloud Run

## Run locally

### Requirements

- Node.js 22 or a compatible recent Node.js release
- npm
- A Google Gemini API key for live Gemini-powered responses (optional for the deterministic demo mode)

### Install and start

```bash
git clone https://github.com/himanshugupta30062/plantpulse.git
cd plantpulse
npm install
```

Create a local `.env` file in the repository root:

```bash
GEMINI_API_KEY=your-gemini-api-key
```

Start the frontend and backend together:

```bash
npm run dev
```

- **PlantPulse:** http://localhost:5173
- **Backend API:** http://localhost:8080
- **Health check:** http://localhost:8080/api/health

Without a Gemini key, the app can use its offline deterministic demo agent and sample plant data. Keep all API keys in the backend environment; do not add secrets to frontend variables such as `VITE_*`, commit them, or paste them into the browser.

### Useful commands

```bash
npm test       # Run Node.js test suite
npm run build  # Build the frontend for production
npm start      # Start the production Node.js server
```

The Vite development server proxies `/api` requests to the local Express server on port 8080.

## Configuration

Configure these values in the backend environment or Cloud Run. Never commit secret values.

| Variable | Required? | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | For Gemini features | Server-side Google Gemini API key. |
| `GEMINI_LIVE_MODEL` | Optional | Gemini Live model used for live transcription; defaults to `gemini-3.5-transcribe-live` in the current backend. |
| `CMMS_PROVIDER` | For native MaintainX | Set to `maintainx` to select the native MaintainX adapter. |
| `CMMS_API_KEY` | For native MaintainX | Backend-only MaintainX API key. In the current Cloud Run setup this is mapped from Secret Manager secret `MAINTAINX_API_KEY`. |
| `MAINTAINX_API_BASE_URL` | Optional | Defaults to `https://api.getmaintainx.com/v1`. |
| `MAINTAINX_ORGANIZATION_ID` | Conditional | Organization ID when required by a multi-organization MaintainX API key. |
| `GOOGLE_OAUTH_CLIENT_ID` | Optional | Google OAuth Web Client ID used for optional admin sign-in. |
| `PLANTPULSE_ADMIN_EMAILS` | Optional | Comma-separated allowlist of administrator email addresses. |
| `PLANTPULSE_OPERATOR_EMAILS` | Optional | Comma-separated allowlist of operator email addresses. |

The browser's Google sign-in flow uses the OAuth Web Client ID and authorised JavaScript origins. For local development, add `http://localhost:5173`; for the deployed service, add its exact HTTPS origin in Google Cloud Console. Do not create or expose an OAuth client secret for this browser-button flow. The ID token is verified by the backend. The optional browser session is held in memory and is cleared on page refresh.

Public users can try the main issue-reporting flow without signing in. Restricted administrative endpoints continue to enforce server-side role checks. The operator's explicit confirmation for a proposed issue/work order is separate from optional administrator sign-in.

## MaintainX integration

PlantPulse includes a native MaintainX REST adapter. This is an integration capability in the prototype; it does **not** mean a real customer MaintainX account is already connected.

Configure the backend:

```bash
CMMS_PROVIDER=maintainx
CMMS_API_KEY=your-server-side-maintainx-api-key
MAINTAINX_API_BASE_URL=https://api.getmaintainx.com/v1
# Optional for multi-organization API keys
MAINTAINX_ORGANIZATION_ID=your-organization-id
```

MaintainX documents REST API access for Premium and Enterprise plans. Generate an API key in the MaintainX organisation and store it in Cloud Run Secret Manager. Do not put it in the frontend or source control.

The adapter uses MaintainX's external-ID work-order upsert so retries target the same PlantPulse work-order reference rather than blindly creating another work order. Machine and assigned-team labels are retained as external metadata; they are **not** automatically mapped to MaintainX asset IDs or team/user IDs. This first integration focuses on work-order creation/upsert; inbound webhooks and status reconciliation are not implemented.

The UI distinguishes local demo records from a transfer accepted by an external maintenance system. A configured API key alone is not proof of connectivity. An accepted transfer confirms that MaintainX received the request; it does not prove that a technician completed the repair.

See **[MAINTAINX_INTEGRATION.md](MAINTAINX_INTEGRATION.md)** for the API mapping, setup sequence, validation steps and known limitations.

## Validation and voice benchmarks

The **Validation & CMMS** tab contains built-in checks for:

- SOP retrieval ranking, including top-1 accuracy, Recall@3 and mean reciprocal rank
- Safety-related test examples and abstention behaviour
- Text procedure-search latency
- Shift-handover completeness, record integrity and open-issue coverage

The optional advanced voice area includes a browser SpeechRecognition baseline and a Gemini Live microphone-to-transcript benchmark. It reports stage timings and relative microphone levels.

**Read benchmark results carefully:**

- The built-in SOP evaluation is a deterministic prototype test set, not an independent field study.
- Retrieval latency measures text search/retrieval, not the complete voice-to-answer experience.
- Browser microphone levels are relative dBFS, not calibrated factory noise measurements in dBA.
- Browser speech playback timing is not acoustic loopback measurement.
- The current benchmark suite does not establish sub-second performance or reliability under real machinery noise.
- Use repeated, controlled Hindi/Hinglish/English recordings and representative plant-noise conditions before making field-performance claims.

PlantPulse does not persist raw microphone audio in its voice benchmark flow. Browser speech recognition and Gemini Live still involve processing by their respective browser/Google services.

## Data, safety and prototype limitations

- The current demo database uses local JSON persistence. Cloud Run's local filesystem is ephemeral, so this is not durable production storage.
- Demo plant records must not be described as live machine telemetry, live safety status or real maintenance history.
- A successful CMMS transfer means the external system accepted the work-order request; it does not mean the physical repair is complete.
- Asset/team identity mapping and inbound CMMS status synchronisation remain future integration work.
- Use a test MaintainX organisation or an approved non-critical test work order before attempting any external sync.
- The public prototype applies basic in-memory per-IP rate limits to agent turns and Gemini Live token issuance. These are prototype controls, not a substitute for a production-grade abuse-prevention design.
- Do not enter confidential plant information, personal data, credentials or sensitive operational details into the public prototype.

## Deploy to Google Cloud Run

The repository includes a multi-stage Dockerfile that builds the Vite frontend and runs the Express backend in the production container.

Example deployment:

```bash
gcloud run deploy plantpulse-git \
  --source . \
  --region me-central1 \
  --allow-unauthenticated
```

Set runtime secrets and environment variables in Cloud Run / Secret Manager rather than committing them. For the current project deployment, the Gemini key is supplied as `GEMINI_API_KEY`; the MaintainX key is stored as `MAINTAINX_API_KEY` and exposed to the application as `CMMS_API_KEY`. Configure optional OAuth client ID and role allowlists only when administrator sign-in is needed.

After deployment, verify:

1. `/api/health` reports the service as healthy.
2. The frontend loads and the main issue-reporting flow is usable.
3. Gemini features are enabled only when the backend key is configured.
4. The CMMS configuration reports the intended provider.
5. A test work order is accepted by the external CMMS before claiming the integration is verified.

## Project

- **Repository:** https://github.com/himanshugupta30062/plantpulse
- **Hackathon:** Build with Google Gemini
- **Team:** Sahadhyayi

---
*PlantPulse is a prototype built for demonstration, evaluation and hackathon development. Validate all integrations, operational assumptions and safety procedures before any real-world use.*
