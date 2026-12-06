import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { readDb, writeDb, resetDb, appendAudit } from './db.js';
import { SOP_DOCUMENTS, retrieveSops } from './rag.js';
import { handleAgentTurn, executePendingAction, consumePendingConfirmation } from './agent.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 8080;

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
  try {
    const { message, sessionContext } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }
    const result = await handleAgentTurn({
      message: String(message),
      sessionContext: sessionContext || {},
    });
    res.json(result);
  } catch (err) {
    console.error('Agent turn failed:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/agent/confirm', (req, res) => {
  const { confirmationId, approved } = req.body || {};
  const pendingAction = consumePendingConfirmation(confirmationId);
  if (!pendingAction) {
    return res.status(409).json({ error: 'Confirmation expired or already used. Please submit the fault again.' });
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
  const exec = executePendingAction(pendingAction);
  res.json({ ...exec, pendingAction: null });
});

app.patch('/api/work-orders/:id', (req, res) => {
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

app.post('/api/reset', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Demo reset is disabled in production.' });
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
