import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { readDb, writeDb, resetDb, appendAudit } from './db.js';
import { SOP_DOCUMENTS, retrieveSops } from './rag.js';
import { handleAgentTurn, executePendingAction } from './agent.js';
import { getCmmsConfig, setCmmsConfig, syncWorkOrderToCmms } from './cmms.js';
import { runValidationSuite } from './eval.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'PlantPulse API',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    timestamp: new Date().toISOString(),
  });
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

app.post('/api/agent/turn', async (req, res) => {
  const t0 = performance.now();
  try {
    const { message, sessionContext, apiKey } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }
    const result = await handleAgentTurn({
      message: String(message),
      sessionContext: sessionContext || {},
      apiKeyOverride: apiKey || null,
    });
    res.json({ ...result, serverMs: +(performance.now() - t0).toFixed(2) });
  } catch (err) {
    console.error('Agent turn failed:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/agent/confirm', async (req, res) => {
  const { pendingAction, approved } = req.body || {};
  if (!pendingAction) {
    return res.status(400).json({ error: 'No pendingAction provided' });
  }
  if (!approved) {
    const db = readDb();
    appendAudit(db, {
      type: 'guardrail',
      action: 'confirmation_declined',
      detail: `Operator declined creating work order for ${pendingAction.machineName}.`,
    });
    writeDb(db);
    return res.json({
      reply: `Cancelled. No incident or work order created for ${pendingAction.machineName}.`,
      pendingAction: null,
    });
  }
  const exec = await executePendingAction(pendingAction);
  res.json({ ...exec, pendingAction: null });
});

app.patch('/api/work-orders/:id', (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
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

app.post('/api/test-key', async (req, res) => {
  const key = req.body?.apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    return res.json({ valid: false, status: 'missing', message: 'No Gemini API key provided.' });
  }
  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const out = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
    });
    res.json({ valid: true, status: 'active', message: `Gemini 2.5 Flash Live (${out.text?.trim() || 'OK'})` });
  } catch (err) {
    res.json({ valid: false, status: 'error', message: err.message || 'API key test failed' });
  }
});

app.get('/api/cmms/config', (req, res) => {
  res.json(getCmmsConfig());
});

app.post('/api/cmms/config', (req, res) => {
  const { url, apiKey } = req.body || {};
  res.json(setCmmsConfig({ url, apiKey }));
});

app.get('/api/cmms/work-orders', (req, res) => {
  const db = readDb();
  res.json({ count: db.workOrders.length, workOrders: db.workOrders });
});

app.post('/api/cmms/sync/:id', async (req, res) => {
  const db = readDb();
  const wo = db.workOrders.find((w) => w.id === req.params.id);
  if (!wo) return res.status(404).json({ error: 'Work order not found' });
  const syncRes = await syncWorkOrderToCmms(wo);
  appendAudit(db, {
    type: 'cmms',
    action: 'manual_cmms_sync',
    detail: `Synced ${wo.id} to ${syncRes.endpoint} (HTTP ${syncRes.statusCode})`,
    txnId: wo.txnId,
  });
  writeDb(db);
  res.json(syncRes);
});

app.get('/api/eval/run', (req, res) => {
  res.json(runValidationSuite());
});

app.post('/api/reset', (req, res) => {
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
