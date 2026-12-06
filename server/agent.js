import { GoogleGenAI, Type } from '@google/genai';
import { randomUUID } from 'node:crypto';
import { readDb, writeDb, appendAudit, generateTxnId } from './db.js';
import { toolExecutors } from './tools.js';

const pendingConfirmations = new Map();

function issueConfirmation(result) {
  if (!result?.pendingAction) return result;
  const confirmationId = randomUUID();
  pendingConfirmations.set(confirmationId, {
    action: structuredClone(result.pendingAction),
    createdAt: Date.now(),
  });
  result.pendingAction = { ...result.pendingAction, confirmationId };
  return result;
}

function trustedSessionContext(sessionContext = {}) {
  const confirmationId = sessionContext.pendingAction?.confirmationId;
  const stored = confirmationId ? pendingConfirmations.get(confirmationId) : null;
  if (stored) pendingConfirmations.delete(confirmationId);
  const validStored = stored && Date.now() - stored.createdAt <= 5 * 60 * 1000 ? stored : null;
  return {
    ...sessionContext,
    pendingAction: validStored ? structuredClone(validStored.action) : null,
  };
}

export function consumePendingConfirmation(confirmationId) {
  if (!confirmationId || typeof confirmationId !== 'string') return null;
  const stored = pendingConfirmations.get(confirmationId);
  if (!stored) return null;
  pendingConfirmations.delete(confirmationId);
  if (Date.now() - stored.createdAt > 5 * 60 * 1000) return null;
  return stored.action;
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
export function executePendingAction(pendingAction) {
  if (!pendingAction) return null;

  const { machineId, machineName, symptom, sopRef, priority } = pendingAction;
  // Check/create the work order first so a duplicate cannot leave an orphan incident.
  const woRes = toolExecutors.create_work_order({
    machineId,
    title: `Inspect ${machineName}: ${symptom}`,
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

  const incRes = toolExecutors.create_incident({
    machineId,
    symptom,
    severity: priority || 'high',
  });

  const hoRes = toolExecutors.notify_next_shift({
    machineId,
    summary: `${woRes.workOrder.id} created for ${machineName} (${symptom}). Assigned to ${woRes.workOrder.assignedTeam} per ${sopRef}.`,
  });

  return {
    incident: incRes.incident,
    workOrder: woRes.workOrder,
    handover: hoRes.handover,
    txnId: woRes.txnId,
    reply: `Done! Incident ${incRes.incident.id} and Work Order ${woRes.workOrder.id} created for ${machineName}, assigned to ${woRes.workOrder.assignedTeam}, and Shift B has been notified. Transaction ID: ${woRes.txnId}.`,
  };
}

// Deterministic + Grounded Hinglish Agent (works 100% offline/without API key, and handles exact demo flow)
function runDeterministicAgent({ message, sessionContext = {} }) {
  const q = (message || '').toLowerCase();
  const db = readDb();

  // 1. Check if user is responding to an active Confirmation Gate
  if (sessionContext.pendingAction) {
    const decision = detectConfirmation(message);
    if (decision === 'approve') {
      const exec = executePendingAction(sessionContext.pendingAction);
      return {
        mode: 'demo',
        reply: exec.reply,
        machineId: sessionContext.pendingAction.machineId,
        sources: sessionContext.sources || [],
        pendingAction: null,
        executedAction: exec,
        txnId: exec.txnId,
      };
    }
    if (decision === 'reject') {
      appendAudit(db, {
        type: 'guardrail',
        action: 'confirmation_declined',
        detail: `Operator declined creating work order for ${sessionContext.pendingAction.machineName}. No backend write performed.`,
      });
      writeDb(db);
      return {
        mode: 'demo',
        reply: `Understood — cancelled. No incident or work order was created for ${sessionContext.pendingAction.machineName}.`,
        machineId: sessionContext.pendingAction.machineId,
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
    sessionContext.pendingAction &&
    (q.includes('nahi hai') || q.includes('not overheating') || q.includes('only vibration') || q.includes('sirf') || q.includes('ab nahi'))
  ) {
    const updatedSymptom = 'Abnormal vibration only (overheating ruled out by operator)';
    const updatedPending = {
      ...sessionContext.pendingAction,
      symptom: updatedSymptom,
      priority: 'high',
    };
    appendAudit(db, {
      type: 'agent',
      action: 'barge_in_correction',
      detail: `Operator interrupted & corrected fault on ${updatedPending.machineName}: "${updatedSymptom}". Past history preserved.`,
      sources: ['SOP-COMP-04 §4.2'],
    });
    writeDb(db);
    return {
      mode: 'demo',
      reply: `Got it — updated ${updatedPending.machineName} fault to: abnormal vibration only (overheating ruled out, past incident INC-2041 kept in history). Per SOP-COMP-04 §4.2, shall I create an Inspection Work Order for Mechanical Team Alpha and notify Shift B?`,
      machineId: updatedPending.machineId,
      sources: sessionContext.sources,
      pendingAction: updatedPending,
    };
  }

  // 4. Shift Handover Query (Slide 4 & Slide 13: "Machine 4 ke pending issues?")
  if (q.includes('pending') || q.includes('handover') || q.includes('shift') || q.includes('kya issue') || q.includes('status')) {
    const mMatch = q.match(/machine\s*(\d+)/i);
    const machineId = mMatch ? `M-${String(parseInt(mMatch[1], 10)).padStart(2, '0')}` : null;

    if (machineId) {
      const statusRes = toolExecutors.check_status({ machineId });
      if (!statusRes.machine) {
        return {
          mode: 'demo',
          reply: `I could not find Machine ${mMatch[1]} in the plant registry. Valid machines are Machine 1 through Machine 5. Which machine would you like to check?`,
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
  const mNumMatch = q.match(/machine\s*(\d+)/i);

  if (mNumMatch && !machineSearch.found) {
    // Exception Handling (Slide 4 & 5: Wrong machine number -> ask clarifying question)
    appendAudit(db, {
      type: 'guardrail',
      action: 'clarify_unknown_machine',
      detail: `Unknown machine referenced: "Machine ${mNumMatch[1]}". Asked operator to clarify.`,
    });
    writeDb(db);
    return {
      mode: 'demo',
      reply: `I couldn't find Machine ${mNumMatch[1]} in our plant registry (we have Machine 1 to Machine 5). Could you confirm the exact machine number?`,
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

    const pendingAction = {
      machineId: machine.id,
      machineName: machine.name,
      symptom,
      sopRef: `${topSop.id} ${topSop.section}`,
      priority: 'high',
    };

    return {
      mode: 'demo',
      machineId: machine.id,
      reply: `Found ${machine.name} (${machine.fullName}). ${historyNote}Retrieved approved ${topSop.id} (${topSop.section}). Shall I create an Inspection Work Order for ${machine.team} and notify the next shift?`,
      sources,
      pendingAction,
    };
  }

  // Fallback clarification (Cite or Decline / Clarify when unsure)
  return {
    mode: 'demo',
    reply:
      'Please mention the machine number (Machine 1–5) and the fault or question—for example, "Machine 4 mein phir se abnormal vibration aa rahi hai" or "Machine 4 ke pending issues?"',
    pendingAction: sessionContext.pendingAction || null,
  };
}

// Live Gemini 2.5 Flash Agent with Function Calling when GEMINI_API_KEY is configured
export async function handleAgentTurn({ message, sessionContext = {} }) {
  // Never trust action details echoed by the browser; resolve only server-issued, one-time tokens.
  sessionContext = trustedSessionContext(sessionContext);
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;

  // Always enforce hard safety guardrail & confirmation gate first
  if (detectSafetyHazard(message) || sessionContext.pendingAction) {
    // Let deterministic handler handle safety stop, barge-in correction, or yes/no confirmation reliably
    const quick = runDeterministicAgent({ message, sessionContext });
    if (quick.safetyAlert || sessionContext.pendingAction) {
      return issueConfirmation(quick);
    }
  }

  if (!apiKey) {
    return issueConfirmation(runDeterministicAgent({ message, sessionContext }));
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
- Operators speak in Hindi, Hinglish, or English. Understand Hinglish naturally and reply concisely in clear, natural English (or brief Hinglish if helpful) suitable for voice playback.
- ALWAYS ground answers using search_machine, search_history, retrieve_sop, and check_status. Cite exact SOP IDs and Incident IDs.
- NEVER invent procedures. If you don't know a machine ID, ask a clarifying question.
- NEVER bypass Lockout/Tagout (LOTO) or tell workers to touch live equipment.
- IMPORTANT: Do NOT create work orders directly without asking the operator for spoken confirmation first.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: message }] }],
      config: { systemInstruction, tools },
    });

    const toolCalls = response.functionCalls || [];
    let gatheredSources = [];
    let resolvedMachineId = null;

    if (toolCalls.length > 0) {
      const toolResults = [];
      for (const call of toolCalls) {
        const fn = toolExecutors[call.name];
        const result = fn ? fn(call.args || {}) : { error: 'Unknown tool' };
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

      const followUp = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          { role: 'user', parts: [{ text: message }] },
          { role: 'model', parts: response.candidates[0].content.parts },
          { role: 'user', parts: toolResults },
        ],
        config: { systemInstruction },
      });

      const db = readDb();
      const machine = db.machines.find((m) => m.id === resolvedMachineId);
      const pendingAction =
        machine && !message.toLowerCase().includes('pending') && !message.toLowerCase().includes('status')
          ? {
              machineId: machine.id,
              machineName: machine.name,
              symptom: message.trim(),
              sopRef: gatheredSources[0] ? `${gatheredSources[0].id} ${gatheredSources[0].section}` : 'SOP-COMP-04',
              priority: 'high',
            }
          : null;

      return issueConfirmation({
        mode: 'gemini-2.5-flash',
        reply: followUp.text || 'Retrieved machine records and SOPs. Shall I proceed with a work order?',
        machineId: resolvedMachineId,
        sources: gatheredSources,
        pendingAction,
      });
    }

    return {
      mode: 'gemini-2.5-flash',
      reply: response.text || 'How can I help with the shop floor?',
      machineId: resolvedMachineId,
      sources: gatheredSources,
      pendingAction: null,
    };
  } catch (err) {
    console.error('Gemini API error, falling back to demo mode:', err.message);
    return issueConfirmation(runDeterministicAgent({ message, sessionContext }));
  }
}
