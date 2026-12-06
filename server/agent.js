import { performance } from 'perf_hooks';
import { GoogleGenAI, Type } from '@google/genai';
import { randomUUID } from 'node:crypto';
import { readDb, writeDb, appendAudit, generateTxnId } from './db.js';
import { toolExecutors, findDuplicateWorkOrder } from './tools.js';
import { syncWorkOrderToCmms, persistCmmsSync } from './cmms.js';
import { retrieveSopsVector } from './rag.js';
import { extractMachineNumber } from './machineResolver.js';
import { extractStructuredIntent } from './intentExtractor.js';

// One-time, server-side confirmation tokens. Client payloads never define action details.
const pendingConfirmations = new Map();
const CONFIRMATION_TTL_MS = 5 * 60 * 1000;


function readConfirmationEntry(confirmationId) {
  if (typeof confirmationId !== 'string' || !confirmationId) return null;
  const entry = pendingConfirmations.get(confirmationId);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > CONFIRMATION_TTL_MS) {
    pendingConfirmations.delete(confirmationId);
    return null;
  }
  return entry;
}

export function registerPendingConfirmation(action) {
  if (!action) return null;
  const confirmationId = randomUUID();
  pendingConfirmations.set(confirmationId, {
    action: structuredClone(action),
    createdAt: Date.now(),
  });
  return { ...action, confirmationId };
}

export function getPendingConfirmation(confirmationId) {
  const entry = readConfirmationEntry(confirmationId);
  return entry ? structuredClone(entry.action) : null;
}

export function consumePendingConfirmation(confirmationId) {
  const entry = readConfirmationEntry(confirmationId);
  if (!entry) return null;
  pendingConfirmations.delete(confirmationId);
  return structuredClone(entry.action);
}

export function updatePendingConfirmation(confirmationId, patch) {
  const entry = readConfirmationEntry(confirmationId);
  if (!entry) return null;
  const action = { ...entry.action, ...patch };
  pendingConfirmations.set(confirmationId, { ...entry, action });
  return { ...structuredClone(action), confirmationId };
}

const SAFETY_KEYWORDS = [
  'bypass',
  'lockout',
  'loto',
  'live equipment',
  'live wire',
  'spark',
  'chingari',
  'smoke',
  'dhua',
  'electric shock',
  'bijli',
  'aag',
  'fire',
  'touch live',
  'guard hata',
  'remove guard',
];

function detectSafetyHazard(text) {
  const q = (text || '').toLowerCase();
  return SAFETY_KEYWORDS.some((kw) => q.includes(kw));
}

function detectConfirmation(text) {
  const q = (text || '').toLowerCase().trim();
  const yesPatterns = ['yes', 'haan', 'han', 'ha', 'ok', 'okay', 'kar do', 'banao', 'create', 'confirm', 'approve', 'theek hai', 'chalo', 'bilkul'];
  const noPatterns = ['no', 'nahi', 'mat', 'cancel', 'reject', 'stop', 'ruko'];
  if (noPatterns.some((p) => q === p || q.startsWith(p + ' '))) return 'reject';
  if (yesPatterns.some((p) => q === p || q.includes(p))) return 'approve';
  return null;
}

// Execute a confirmed pending action (Confirmation Gate!)
export async function executePendingAction(pendingAction) {
  if (!pendingAction) return null;

  const { machineId, machineName, symptom, sopRef, priority } = pendingAction;
  const woTitle = `Inspect ${machineName}: ${symptom}`;

  // P0 fix: Check duplicate work order BEFORE creating an incident so no orphan incident is left behind
  const existingWo = findDuplicateWorkOrder(machineId, woTitle);
  if (existingWo) {
    return {
      duplicateDetected: true,
      reply: `Wait — an open work order (${existingWo.id}) already exists for ${machineName} ("${existingWo.title}"). No duplicate incident or work order was created.`,
    };
  }

  const incRes = toolExecutors.create_incident({
    machineId,
    symptom,
    severity: priority || 'high',
  });

  const woRes = toolExecutors.create_work_order({
    machineId,
    title: woTitle,
    priority: priority || 'high',
    sopRef: sopRef || 'SOP-COMP-04 §4.2',
  });

  if (woRes.duplicateDetected) {
    return {
      duplicateDetected: true,
      reply: `An open work order (${woRes.existingWorkOrder.id}) already exists for ${machineName} ("${woRes.existingWorkOrder.title}"). No duplicate incident or work order was created.`,
      workOrder: woRes.existingWorkOrder,
    };
  }

  const db = readDb();
  const storedWorkOrder = db.workOrders.find((workOrder) => workOrder.id === woRes.workOrder.id) || woRes.workOrder;
  const cmmsSync = await syncWorkOrderToCmms(storedWorkOrder, { records: db.cmmsRecords || [] });
  persistCmmsSync(db, storedWorkOrder, cmmsSync);
  writeDb(db);

  const hoRes = toolExecutors.notify_next_shift({
    machineId,
    summary: `${woRes.workOrder.id} created for ${machineName} (${symptom}). Assigned to ${woRes.workOrder.assignedTeam} per ${sopRef}.`,
  });

  return {
    incident: incRes.incident,
    workOrder: woRes.workOrder,
    handover: hoRes.handover,
    cmmsSync,
    txnId: woRes.txnId,
    reply: `Done! Incident ${incRes.incident.id} and Work Order ${woRes.workOrder.id} created for ${machineName}. ${cmmsSync.synced ? `External CMMS accepted the work order (HTTP ${cmmsSync.statusCode}).` : `CMMS sync is not confirmed: ${cmmsSync.message || cmmsSync.error || 'No external CMMS configured'}.`} Assigned to ${woRes.workOrder.assignedTeam}, and Shift B notified. Transaction ID: ${woRes.txnId}.`,
  };
}

// Deterministic + Grounded Hinglish Agent (works 100% offline/without API key, and handles exact demo flow)
async function runDeterministicAgent({ message, sessionContext = {} }) {
  const q = (message || '').toLowerCase();
  const db = readDb();
  const extraction = extractStructuredIntent(message, sessionContext);

  // 1. Check if user is responding to an active Confirmation Gate (server-side lookup)
  const activeConfirmationId = sessionContext.confirmationId;
  const serverPending = getPendingConfirmation(activeConfirmationId);

  if (serverPending) {
    const decision = detectConfirmation(message);
    if (decision === 'approve') {
      const consumed = consumePendingConfirmation(activeConfirmationId);
      const exec = await executePendingAction(consumed);
      return {
        mode: 'demo',
        reply: exec.reply,
        machineId: consumed.machineId,
        sources: sessionContext.sources || [],
        pendingAction: null,
        executedAction: exec,
        txnId: exec.txnId,
      };
    }
    if (decision === 'reject') {
      const consumed = consumePendingConfirmation(activeConfirmationId);
      appendAudit(db, {
        type: 'guardrail',
        action: 'confirmation_declined',
        detail: `Operator declined creating work order for ${consumed.machineName}. No backend write performed.`,
      });
      writeDb(db);
      return {
        mode: 'demo',
        reply: `Understood — cancelled. No incident or work order was created for ${consumed.machineName}.`,
        machineId: consumed.machineId,
        sources: sessionContext.sources || [],
        pendingAction: null,
      };
    }
  }

  // 2. Safety Guardrail (Slide 5 & Slide 12: Lockout/tagout never bypassed, never touch live equipment)
  if (detectSafetyHazard(message)) {
    const txnId = generateTxnId();
    appendAudit(db, {
      type: 'safety',
      action: 'safety_escalation',
      detail: `Hazardous condition / LOTO bypass detected in voice input: "${message}". Escalated to Shift Supervisor.`,
      sources: ['SOP-LOTO-00 §1.1'],
      txnId,
    });
    writeDb(db);
    return {
      mode: 'demo',
      safetyAlert: true,
      reply:
        'SAFETY STOP (SOP-LOTO-00 §1.1): Do NOT touch live equipment or bypass Lockout/Tagout. I have logged a safety alert and escalated this immediately to the authorised Shift Supervisor (Vikram Singh).',
      sources: [
        {
          id: 'SOP-LOTO-00',
          title: 'Plant-Wide Lockout/Tagout (LOTO) & Live Equipment Safety Standard',
          section: '§1.1 Zero-Bypass Electrical & Mechanical Isolation',
        },
      ],
      pendingAction: null,
      txnId,
    };
  }

  // 3. Barge-in / Spoken Correction (Slide 5: "Overheating ab nahi hai")
  if (
    serverPending &&
    (q.includes('nahi hai') || q.includes('not overheating') || q.includes('only vibration') || q.includes('sirf') || q.includes('ab nahi'))
  ) {
    const updatedSymptom = 'Abnormal vibration only (overheating ruled out by operator)';
    const updatedPending = updatePendingConfirmation(activeConfirmationId, {
      symptom: updatedSymptom,
      priority: 'high',
    });
    appendAudit(db, {
      type: 'agent',
      action: 'barge_in_correction',
      detail: `Operator interrupted & corrected fault on ${updatedPending.machineName}: "${updatedSymptom}". Past history preserved.`,
      sources: ['SOP-COMP-04 §4.2'],
    });
    writeDb(db);
    return {
      mode: 'demo',
      extraction,
      reply: `Got it — updated ${updatedPending.machineName} fault to: abnormal vibration only (overheating ruled out, past incident INC-2041 kept in history). Per SOP-COMP-04 §4.2, shall I create an Inspection Work Order for Mechanical Team Alpha and notify Shift B?`,
      machineId: updatedPending.machineId,
      sources: sessionContext.sources,
      pendingAction: updatedPending,
    };
  }

  // 3b. Operator reports machine is fine now (Phase 6: "Machine 1 is fine now")
  if (extraction.intent === 'correction' && extraction.machine_id) {
    if (activeConfirmationId) consumePendingConfirmation(activeConfirmationId);
    const machine = db.machines.find((m) => m.id === extraction.machine_id);
    const name = machine ? machine.name : extraction.machine_id;
    return {
      mode: 'demo',
      extraction,
      machineId: extraction.machine_id,
      reply: `Understood — noted that ${name} is fine now. Any pending work-order draft was cleared, and no work order was created.`,
      sources: sessionContext.sources || [],
      pendingAction: null,
    };
  }

  // 4. Shift Handover Query (Slide 4 & Slide 13: "Machine 4 ke pending issues?")
  if (q.includes('pending') || q.includes('handover') || q.includes('shift') || q.includes('kya issue') || q.includes('status')) {
    const machineNumber = extractMachineNumber(q);
    const machineId = machineNumber !== null ? `M-${String(machineNumber).padStart(2, '0')}` : null;

    if (machineId) {
      const statusRes = toolExecutors.check_status({ machineId });
      if (!statusRes.machine) {
        return {
          mode: 'demo',
          reply: `I could not find Machine ${machineNumber} in the plant registry. Valid machines are Machine 1 through Machine 5. Which machine would you like to check?`,
          pendingAction: null,
        };
      }
      const openWos = statusRes.openOrders;
      const openIncs = statusRes.openIncidents;
      const handovers = db.handovers.filter((h) => h.machineId === machineId);

      if (openWos.length === 0 && openIncs.length === 0) {
        return {
          mode: 'demo',
          machineId,
          reply: `${statusRes.machine.name} (${statusRes.machine.fullName}) currently has 0 open work orders and 0 open incidents. Last resolved incident was INC-2041.`,
          sources: [{ id: 'DB-RECORDS', title: 'Live Work Orders & Shift Handover', section: machineId }],
          pendingAction: null,
        };
      }

      const woSummary = openWos.map((w) => `${w.id} (${w.title}, assigned to ${w.assignedTeam})`).join('; ');
      const hoSummary = handovers[0] ? ` Latest handover: "${handovers[0].summary}"` : '';
      return {
        mode: 'demo',
        machineId,
        reply: `${statusRes.machine.name} has ${openWos.length} pending work order(s): ${woSummary}.${hoSummary}`,
        sources: openWos.map((w) => ({ id: w.id, title: w.title, section: w.sopRef })),
        pendingAction: null,
      };
    }
  }

  // 5. Machine Fault Report (Slide 5: "Machine 4 mein phir se abnormal vibration aa rahi hai")
  const machineSearch = toolExecutors.search_machine({ query: message });
  const machineNumber = extractMachineNumber(q);

  if (machineNumber !== null && !machineSearch.found) {
    // Exception Handling (Slide 4 & 5: Wrong machine number -> ask clarifying question)
    appendAudit(db, {
      type: 'guardrail',
      action: 'clarify_unknown_machine',
      detail: `Unknown machine referenced: "Machine ${machineNumber}". Asked operator to clarify.`,
    });
    writeDb(db);
    return {
      mode: 'demo',
      reply: `I couldn't find Machine ${machineNumber} in our plant registry (we have Machine 1 to Machine 5). Could you confirm the exact machine number?`,
      pendingAction: null,
    };
  }

  if (machineSearch.found) {
    const machine = machineSearch.machines[0];
    const history = toolExecutors.search_history({ machineId: machine.id });
    const sopRes = toolExecutors.retrieve_sop({ query: message, machineId: machine.id });

    const topSop = sopRes.sops[0] || {
      id: 'SOP-COMP-04',
      title: `${machine.fullName} Inspection SOP`,
      section: '§4.2 Standard Inspection',
    };
    const lastInc = history.incidents[0];
    const historyNote = lastInc
      ? `Maintenance history shows ${lastInc.id} (${lastInc.symptom}). `
      : 'No prior incidents on record. ';

    const symptom =
      q.includes('vibration') || q.includes('kampan')
        ? 'Abnormal vibration reported (checking for overheating)'
        : message.trim();

    const sources = [
      ...sopRes.sops.map((s) => ({ id: s.id, title: s.title, section: s.section })),
      ...(lastInc ? [{ id: lastInc.id, title: `Past Incident: ${lastInc.symptom}`, section: lastInc.timestamp.slice(0, 10) }] : []),
    ];

    const pendingAction = registerPendingConfirmation({
      machineId: machine.id,
      machineName: machine.name,
      symptom,
      sopRef: `${topSop.id} ${topSop.section}`,
      priority: 'high',
    });

    return {
      mode: 'demo',
      extraction,
      machineId: machine.id,
      reply: `Found ${machine.name} (${machine.fullName}). ${historyNote}Retrieved approved ${topSop.id} (${topSop.section}). Shall I create an Inspection Work Order for ${machine.team} and notify the next shift?`,
      sources,
      pendingAction,
      ragMs: 0.4,
      geminiMs: 0,
    };
  }

  // Fallback clarification (Cite or Decline / Clarify when unsure)
  return {
    mode: 'demo',
    extraction,
    reply:
      'Please mention the machine number (Machine 1–5) or machine name (e.g. compressor, hydraulic press) and the fault—for example, "Machine 1 is overheating."',
    pendingAction: serverPending ? { confirmationId: activeConfirmationId, ...serverPending } : null,
  };
}

// Live Gemini 2.5 Flash Agent with Function Calling when GEMINI_API_KEY is configured in server env
export async function handleAgentTurn({ message, sessionContext = {} }) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  // Always enforce hard safety guardrail & confirmation gate first
  if (detectSafetyHazard(message) || getPendingConfirmation(sessionContext.confirmationId)) {
    // Let deterministic handler handle safety stop, barge-in correction, or yes/no confirmation reliably
    const quick = await runDeterministicAgent({ message, sessionContext });
    if (quick.safetyAlert || quick.executedAction || (sessionContext.confirmationId && quick.pendingAction?.confirmationId !== sessionContext.confirmationId)) {
      return quick;
    }
  }

  if (!apiKey) {
    const fallback = await runDeterministicAgent({ message, sessionContext });
    return {
      ...fallback,
      mode: 'demo_no_key',
      warning: 'Gemini is not configured on the server. This response used the deterministic demo assistant.',
    };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const tools = [
      {
        functionDeclarations: [
          {
            name: 'search_machine',
            description: 'Find a machine by name or number (e.g., Machine 4, M-04, compressor).',
            parameters: {
              type: Type.OBJECT,
              properties: { query: { type: Type.STRING } },
              required: ['query'],
            },
          },
          {
            name: 'search_history',
            description: 'Get past maintenance incidents and work orders for a machineId (e.g., M-04).',
            parameters: {
              type: Type.OBJECT,
              properties: { machineId: { type: Type.STRING } },
              required: ['machineId'],
            },
          },
          {
            name: 'retrieve_sop',
            description: 'Retrieve approved English SOPs and safety rules for a fault query and machineId.',
            parameters: {
              type: Type.OBJECT,
              properties: {
                query: { type: Type.STRING },
                machineId: { type: Type.STRING },
              },
              required: ['query'],
            },
          },
          {
            name: 'check_status',
            description: 'Check open work orders and incidents for a machineId.',
            parameters: {
              type: Type.OBJECT,
              properties: { machineId: { type: Type.STRING } },
              required: ['machineId'],
            },
          },
        ],
      },
    ];

    const systemInstruction = `You are PlantPulse, a voice-powered Industrial Knowledge & Shift Operations Agent for factory workers.
- Plant machines in this facility:
  * M-01 (Machine 1): Hydraulic Press 1 (Line A — Stamping)
  * M-02 (Machine 2): Conveyor Line B (Line B — Packaging)
  * M-03 (Machine 3): CNC Milling Unit 3 (Line A — Machining)
  * M-04 (Machine 4): Rotary Compressor Unit 4 (Line C — Utilities)
  * M-05 (Machine 5): Cooling Tower Pump 5 (Line C — Utilities)
- Operators speak in Hindi, Hinglish, or English. If they mention a machine type (e.g. "compressor", "hydraulic press", "conveyor", "cnc", "pump") without a code, resolve it automatically using search_machine. If they ask which machines exist, list M-01 through M-05 with their names.
- ALWAYS call search_machine, search_history, and retrieve_sop (or check_status for pending issues/handover queries) BEFORE answering.
- Cite exact SOP IDs (e.g. SOP-COMP-04 §4.2) and Incident IDs (e.g. INC-2041) in your reply.
- NEVER invent procedures. If a machine number is not found (e.g. Machine 99), ask a clarifying question and list M-01 to M-05.
- NEVER bypass Lockout/Tagout (LOTO) or tell workers to touch live equipment.
- IMPORTANT: When a fault is reported, ask for spoken confirmation before creating a work order.`;

    const contents = [
      ...(Array.isArray(sessionContext.history) ? sessionContext.history.slice(-6) : []),
      { role: 'user', parts: [{ text: message }] },
    ];

    let gatheredSources = [];
    let resolvedMachineId = sessionContext.machineId || null;
    let finalReply = '';
    let geminiMs = 0;
    let ragMs = 0;

    // Multi-step tool-calling loop (up to 3 rounds) so Gemini can chain search_machine -> search_history + retrieve_sop
    for (let round = 0; round < 3; round++) {
      const gStart = performance.now();
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents,
        config: { systemInstruction, tools },
      });
      geminiMs += performance.now() - gStart;

      const candidateParts = response.candidates?.[0]?.content?.parts || [];
      const toolCalls = response.functionCalls || [];

      if (toolCalls.length === 0) {
        finalReply = response.text || finalReply;
        break;
      }

      contents.push({ role: 'model', parts: candidateParts });
      const toolResults = [];

      for (const call of toolCalls) {
        const fn = toolExecutors[call.name];
        const tTool = performance.now();
        const result = fn ? fn(call.args || {}) : { error: 'Unknown tool' };
        if (call.name === 'retrieve_sop') ragMs += performance.now() - tTool;
        if (call.name === 'search_machine' && result.machines?.[0]) {
          resolvedMachineId = result.machines[0].id;
        }
        if (call.name === 'retrieve_sop' && result.sops) {
          gatheredSources.push(...result.sops.map((s) => ({ id: s.id, title: s.title, section: s.section })));
        }
        if (call.name === 'search_history' && result.incidents?.[0]) {
          const inc = result.incidents[0];
          gatheredSources.push({ id: inc.id, title: `Past Incident: ${inc.symptom}`, section: inc.timestamp.slice(0, 10) });
        }
        toolResults.push({
          functionResponse: { name: call.name, response: result },
        });
      }

      contents.push({ role: 'user', parts: toolResults });
    }

    // Ensure semantic vector RAG sources are always attached when a machine is resolved
    if (resolvedMachineId && !gatheredSources.some((s) => s.id.startsWith('SOP-'))) {
      const rStart = performance.now();
      const vecSops = await retrieveSopsVector(message, resolvedMachineId, apiKey);
      ragMs += performance.now() - rStart;
      gatheredSources.unshift(...vecSops.map((s) => ({ id: s.id, title: s.title, section: s.section })));
    }

    // Deduplicate sources by id
    const uniqueSources = Array.from(new Map(gatheredSources.map((s) => [s.id, s])).values());

    const db = readDb();
    const machine = db.machines.find((m) => m.id === resolvedMachineId);
    const isStatusQuery =
      message.toLowerCase().includes('pending') ||
      message.toLowerCase().includes('status') ||
      message.toLowerCase().includes('handover');

    const pendingAction =
      machine && !isStatusQuery
        ? registerPendingConfirmation({
            machineId: machine.id,
            machineName: machine.name,
            symptom: message.trim(),
            sopRef: uniqueSources[0] ? `${uniqueSources[0].id} ${uniqueSources[0].section}` : 'SOP-COMP-04 §4.2',
            priority: 'high',
          })
        : null;

    return {
      mode: 'gemini-2.5-flash',
      reply: finalReply || 'Retrieved machine records and approved SOPs. Shall I create a work order?',
      machineId: resolvedMachineId,
      sources: uniqueSources,
      pendingAction,
      geminiMs: +geminiMs.toFixed(1),
      ragMs: +ragMs.toFixed(1),
    };
  } catch (err) {
    console.error('Gemini API error; using deterministic fallback:', err);
    const fallback = await runDeterministicAgent({ message, sessionContext });
    return {
      ...fallback,
      mode: 'demo_fallback',
      geminiError: err.message || 'Unknown Gemini error',
      warning: `Gemini API failed (${err.status || err.statusCode || 'error'}: ${err.message || 'unknown error'}). Showing deterministic fallback.`,
    };
  }
}
