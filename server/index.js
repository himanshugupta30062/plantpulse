import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { readDb, writeDb, resetDb, appendAudit } from './db.js';
import { SOP_DOCUMENTS, retrieveSops } from './rag.js';
import {
  handleAgentTurn,
  executePendingAction,
  consumePendingConfirmation,
  getPendingConfirmation,
} from './agent.js';
import { getCmmsConfig } from './cmms.js';
import { runValidationSuite } from './eval.js';
import { createEphemeralLiveToken } from './live.js';
import { getAuthConfig, verifyGoogleCredential, requireAuth, requireRole } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 8080;
const liveTokenRequests = new Map();
const agentTurnRequests = new Map();
const AGENT_TURN_WINDOW_MS = 60 * 1000;
const AGENT_TURN_LIMIT = 20;

app.set('trust proxy', 1);

function limitAgentTurns(req, res, next) {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  for (const [ip, record] of agentTurnRequests) {
    if (now - record.startedAt >= AGENT_TURN_WINDOW_MS) agentTurnRequests.delete(ip);
  }
  if (agentTurnRequests.size > 2000) {
    const oldestKey = agentTurnRequests.keys().next().value;
    agentTurnRequests.delete(oldestKey);
  }
  let record = agentTurnRequests.get(key);
  if (!record || now - record.startedAt >= AGENT_TURN_WINDOW_MS) {
    record = { startedAt: now, count: 0 };
    agentTurnRequests.set(key, record);
  }
  if (record.count >= AGENT_TURN_LIMIT) {
    res.set('Retry-After', '60');
    return res.status(429).json({
      error: 'PlantPulse is receiving too many requests from this network. Please wait a minute and try again.',
      code: 'AGENT_RATE_LIMITED',
    });
  }
  record.count += 1;
  return next();
}

// A public chat turn may create a pending proposal, but only an authenticated
// administrator may submit a turn that attempts to resolve/execute it.
function requireAdminForConfirmation(req, res, next) {
  if (!req.body?.sessionContext?.confirmationId) return next();
  return requireAuth(req, res, () => requireRole('admin')(req, res, next));
}

if (process.env.NODE_ENV !== 'production') {
  app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
}
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'PlantPulse API',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getAuthConfig());
});

app.post('/api/auth/session', async (req, res) => {
  try {
    const user = await verifyGoogleCredential(req.body?.credential);
    res.set('Cache-Control', 'no-store');
    res.json({ user });
  } catch (error) {
    res.status(error.statusCode || 401).json({ error: error.message || 'Google sign-in failed.' });
  }
});

app.get('/api/state', (req, res) => {
  const db = readDb();
  res.json({
    ...db,
    sops: SOP_DOCUMENTS,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
  });
});

app.get('/api/sops', (req, res) => {
  const { q, machineId } = req.query;
  const sops = q ? retrieveSops(String(q), machineId ? String(machineId) : null) : SOP_DOCUMENTS;
  res.json({ sops });
});

app.post('/api/agent/turn', limitAgentTurns, requireAdminForConfirmation, async (req, res) => {
  const t0 = performance.now();
  try {
    const { message, sessionContext } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }
    const result = await handleAgentTurn({
      message: String(message),
      sessionContext: sessionContext || {},
    });
    res.json({ ...result, serverMs: +(performance.now() - t0).toFixed(2) });
  } catch (err) {
    console.error('Agent turn failed:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/agent/confirm', requireAuth, requireRole('admin'), async (req, res) => {
  const { confirmationId, approved } = req.body || {};
  const serverAction = getPendingConfirmation(confirmationId);
  if (!serverAction) {
    return res.status(400).json({ error: 'Invalid or expired confirmationId' });
  }
  const consumed = consumePendingConfirmation(confirmationId);
  if (!approved) {
    const db = readDb();
    appendAudit(db, {
      type: 'guardrail',
      action: 'confirmation_declined',
      detail: `Operator declined creating work order for ${consumed.machineName}.`,
    });
    writeDb(db);
    return res.json({
      reply: `Cancelled. No incident or work order created for ${consumed.machineName}.`,
      pendingAction: null,
    });
  }
  const exec = await executePendingAction(consumed);
  res.json({ ...exec, pendingAction: null });
});

app.patch('/api/work-orders/:id', requireAuth, requireRole('admin'), (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const allowedStatuses = ['pending_inspection', 'in_progress', 'completed'];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid work-order status.' });
  }
  const db = readDb();
  const wo = db.workOrders.find((w) => w.id === id);
  if (!wo) return res.status(404).json({ error: 'Work order not found' });
  if (status) wo.status = status;
  appendAudit(db, {
    type: 'write',
    action: 'update_work_order',
    detail: `Updated ${id} status -> ${wo.status}`,
  });
  writeDb(db);
  res.json({ workOrder: wo });
});

app.post('/api/handovers/:id/acknowledge', requireAuth, requireRole('admin'), (req, res) => {
  const { id } = req.params;
  const acknowledgedBy = String(req.body?.acknowledgedBy || 'Shift B Supervisor').trim().slice(0, 80);
  const db = readDb();
  const handover = (db.handovers || []).find((h) => h.id === id);
  if (!handover) return res.status(404).json({ error: 'Handover not found' });
  handover.acknowledgedBy = acknowledgedBy || 'Shift B Supervisor';
  handover.acknowledgedAt = new Date().toISOString();
  appendAudit(db, {
    type: 'write',
    action: 'acknowledge_handover',
    detail: `Handover ${id} acknowledged by ${handover.acknowledgedBy}`,
    txnId: handover.txnId,
  });
  writeDb(db);
  res.json({ handover });
});

app.post('/api/live/token', async (req, res) => {
  // Keep a per-IP issuance limit in addition to the verified operator/admin requirement.
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const windowMs = 10 * 60 * 1000;
  const limit = 5;
  if (liveTokenRequests.size > 1000) {
    for (const [ip, record] of liveTokenRequests) {
      if (now - record.startedAt >= windowMs) liveTokenRequests.delete(ip);
    }
    if (liveTokenRequests.size > 1000) {
      const oldestKey = liveTokenRequests.keys().next().value;
      liveTokenRequests.delete(oldestKey);
    }
  }
  const entry = liveTokenRequests.get(key);
  if (!entry || now - entry.startedAt >= windowMs) {
    liveTokenRequests.set(key, { startedAt: now, count: 0 });
  }
  const current = liveTokenRequests.get(key);
  if (current.count >= limit) {
    return res.status(429).json({ error: 'Live voice token limit reached. Try again in a few minutes.' });
  }
  current.count += 1;

  try {
    const result = await createEphemeralLiveToken({
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      model: process.env.GEMINI_LIVE_MODEL || 'gemini-3.5-transcribe-live',
    });
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 502).json({
      error: err.message || 'Could not provision a Gemini Live session.',
    });
  }
});

app.post('/api/test-key', requireAuth, requireRole('admin'), async (req, res) => {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    return res.json({ valid: false, status: 'missing', message: 'GEMINI_API_KEY is not set in server environment.' });
  }
  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const out = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
    });
    res.json({ valid: true, status: 'active', message: `Gemini 2.5 Flash API connected (request/response): ${out.text?.trim() || 'OK'}` });
  } catch (err) {
    res.json({ valid: false, status: 'error', message: err.message || 'API key test failed' });
  }
});

app.get('/api/cmms/config', (req, res) => {
  res.json(getCmmsConfig());
});


app.get('/api/cmms/work-orders', (req, res) => {
  const db = readDb();
  res.json({ count: db.workOrders.length, workOrders: db.workOrders, sandboxRecords: db.cmmsRecords || [] });
});

app.get('/api/cmms/records', (req, res) => {
  const db = readDb();
  res.json({ count: (db.cmmsRecords || []).length, records: db.cmmsRecords || [] });
});

// Direct CMMS sync is intentionally disabled: it bypasses the operator confirmation
// gate enforced by /api/agent/confirm. Work orders are synced only after an approved
// pending action is consumed by executePendingAction().
app.post('/api/cmms/sync/:id', requireAuth, requireRole('admin'), (req, res) => {
  res.status(403).json({
    error: 'Direct CMMS sync is disabled. Use the PlantPulse operator-confirmation workflow.',
    code: 'OPERATOR_CONFIRMATION_REQUIRED',
  });
});

app.get('/api/eval/run', (req, res) => {
  res.json(runValidationSuite());
});

app.post('/api/reset', requireAuth, requireRole('admin'), (req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  const adminToken = process.env.ADMIN_RESET_TOKEN;
  const allowDemoReset = process.env.ALLOW_DEMO_RESET === 'true';

  if (isProd && !allowDemoReset) {
    const provided = req.headers['x-admin-token'];
    if (!adminToken || provided !== adminToken) {
      return res.status(403).json({ error: 'Reset is disabled in production without valid admin token.' });
    }
  }
  const fresh = resetDb();
  res.json({ ...fresh, sops: SOP_DOCUMENTS });
});

// Serve built React frontend in production (Cloud Run)
const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('Run npm run build first');
  });
});

app.listen(PORT, () => {
  console.log(`PlantPulse server running on http://localhost:${PORT}`);
});
