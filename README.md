# PlantPulse

**Voice-powered Industrial Knowledge & Shift Operations Agent** — Built for *Build with Google Gemini* (Team Sahadhyayi).

> *Every machine speaks. Every issue gets resolved.*

## Prototype screens

1. **PlantPulse Live** — Hindi/Hinglish/English voice and text interaction, grounded SOP citations, and an operator confirmation gate before backend writes.
2. **Machine Intelligence** — Machine registry and approved SOP knowledge base.
3. **Work Orders** — Maintenance work orders with priority, assigned team, SOP reference, and transaction IDs.
4. **Shift Handover** — Shift handover records and open incidents.
5. **Agent Activity** — Audit trail for retrievals, safety guardrails, writes, and CMMS sync attempts.
6. **Validation & CMMS** — SOP retrieval evaluation (top-1, Recall@3, MRR), handover coverage, browser voice baseline, Gemini Live stage timings, and manual CMMS webhook sync tests.

## Important benchmark boundaries

The built-in validation suite uses a small, deterministic text dataset. Its retrieval latency measurement covers local machine lookup and SOP retrieval only. The Evidence Lab also offers a browser SpeechRecognition baseline and a Gemini Live microphone benchmark. Gemini Live timings are client-side stage measurements (ephemeral-token provisioning, WebSocket setup, microphone startup, first/final transcript, and agent response); microphone levels are relative dBFS, not calibrated dBA. These tools do **not** establish sub-second performance or robustness under real factory noise. Collect repeated runs with controlled Hindi/Hinglish recordings and representative plant-noise samples before making performance claims. Raw microphone audio is not persisted by PlantPulse.

Handover validation currently checks required fields on stored handover records. It does not yet prove that every open incident, work order, and safety concern is represented in each handover. Do not present these prototype metrics as independently validated factory performance.

## Authentication and access control

PlantPulse is usable without signing in. Google Identity Services is an optional **Admin sign-in** entry for deployment administrators; the server verifies Google ID tokens with `google-auth-library`. The OAuth Web Client ID is public configuration; set `GOOGLE_OAUTH_CLIENT_ID` on Cloud Run and configure the OAuth client with these **Authorized JavaScript origins**:

- `https://plantpulse-git-574018891058.me-central1.run.app`
- `http://localhost:5173` (local Vite development)

No redirect URI is required for the Google Identity Services button flow. Add the verified account emails to `PLANTPULSE_ADMIN_EMAILS` and `PLANTPULSE_OPERATOR_EMAILS` as comma-separated values. Only the email addresses in `PLANTPULSE_ADMIN_EMAILS` receive administrator permissions. Keep this allowlist in Cloud Run configuration; do not commit personal email addresses. The browser keeps the Google ID token in memory only, so a page refresh clears the optional admin session. Public users can view plant data, use SOP retrieval and chat with the agent without signing in. Admin sign-in is required for work-order creation approval, work-order status changes, handover acknowledgment, demo reset, and server-key testing. Voice sessions and agent analysis do not require sign-in.

## CMMS configuration

The connector starts in a built-in local CMMS sandbox when no external URL is configured. Confirmed work orders receive a stable sandbox external ID (`SBX-WO-*`) and are persisted in the demo database. Repeated syncs reuse the existing record by source work-order ID / transaction-backed idempotency key. Each attempt or replay is written to the PlantPulse audit log.

To connect a separate CMMS test instance, configure the generic REST/webhook endpoint on the **backend only**:

```bash
CMMS_API_URL=https://your-cmms-sandbox.example.com/work-orders
CMMS_API_KEY=your-server-side-token
```

For Cloud Run, set these as service environment variables or secrets. Never enter or commit CMMS credentials in frontend code. The UI distinguishes the local demo mirror from an external webhook that has merely been configured. A sync is considered successful only when the external endpoint returns a successful HTTP status. Use a sandbox endpoint during testing; each manual sync sends a real work-order payload.

The generic connector sends a POST payload with `Idempotency-Key` (the PlantPulse transaction ID) and `X-PlantPulse-Work-Order-ID` headers. A remote CMMS should honour the idempotency header and return its record ID in `externalId`, `id`, or `X-Resource-ID`. A successful HTTP response is recorded with the returned external ID when supplied. SAP PM, IBM Maximo, MaintainX, Fiix, or other systems may require a dedicated adapter for their authentication, schema, and lifecycle APIs.

The adapter's HTTP contract is covered by an integration test that starts a local HTTP receiver and verifies the POST body, idempotency and source-work-order headers, optional bearer authentication, external-ID capture, and rejection of unsuccessful HTTP responses. Run the full suite with `npm test`.

The built-in sandbox is a local prototype record store, not a live CMMS or durable production database. Cloud Run's local filesystem is ephemeral; use managed persistent storage before operational use. Work-order creation remains behind the existing explicit operator confirmation gate.


## Native MaintainX integration

PlantPulse now includes an optional native MaintainX REST adapter. Configure `CMMS_PROVIDER=maintainx`, `CMMS_API_KEY`, and optionally `MAINTAINX_ORGANIZATION_ID` on the backend/Cloud Run service. MaintainX REST API access requires a Premium or Enterprise plan. The adapter uses MaintainX's idempotent work-order upsert keyed by the PlantPulse work-order ID. Machine and assigned-team labels are retained as external metadata; they are not falsely mapped to MaintainX numeric asset/team IDs. See [MAINTAINX_INTEGRATION.md](MAINTAINX_INTEGRATION.md) for setup, validation and limitations. CI tests use mocked HTTP responses; a real MaintainX account has not yet been connected.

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
gcloud run deploy plantpulse-git \
  --source . \
  --region me-central1 \
  --allow-unauthenticated
```

Set `GEMINI_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `PLANTPULSE_ADMIN_EMAILS`, and `PLANTPULSE_OPERATOR_EMAILS`, and optionally `CMMS_API_URL` / `CMMS_API_KEY`, through Cloud Run environment configuration or Secret Manager. Keep API keys in Secret Manager; the OAuth client ID and role allowlists are non-secret configuration.
