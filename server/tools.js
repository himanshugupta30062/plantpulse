import { readDb, writeDb, appendAudit, generateTxnId } from './db.js';
import { retrieveSops } from './rag.js';

export function findDuplicateWorkOrder(machineId, title) {
  const db = readDb();
  return db.workOrders.find(
    (w) =>
      w.machineId === machineId &&
      w.status !== 'completed' &&
      w.title.toLowerCase() === (title || '').toLowerCase()
  );
}

// All 9 Tool API functions matching Architecture Slide 7
export const toolExecutors = {
  search_machine({ query }) {
    const db = readDb();
    const q = (query || '').toLowerCase().trim();
    const numMatch = q.match(/(?:machine|मशीन)\s*(?:(?:number|no\.?|नंबर|क्रमांक)\s*)?([0-9०-९]+)|m[-\s]?([0-9०-९]+)/i);
    let matches = [];
    if (numMatch) {
      const rawNumber = numMatch[1] || numMatch[2];
      const normalizedNumber = rawNumber.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
      const num = parseInt(normalizedNumber, 10);
      const id = `M-${String(num).padStart(2, '0')}`;
      matches = db.machines.filter((m) => m.id === id);
    } else {
      const aliases = {
        'M-01': ['hydraulic', 'press', 'stamping'],
        'M-02': ['conveyor', 'belt', 'packaging'],
        'M-03': ['cnc', 'milling', 'spindle'],
        'M-04': ['compressor', 'rotary', 'utilities'],
        'M-05': ['pump', 'cooling', 'tower'],
      };
      matches = db.machines.filter((m) => {
        const direct =
          m.name.toLowerCase().includes(q) ||
          m.fullName.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q);
        const aliasHit = (aliases[m.id] || []).some((kw) => q.includes(kw));
        return direct || aliasHit;
      });
    }
    appendAudit(db, {
      type: 'tool',
      action: 'search_machine',
      detail: `Query: "${query}" -> Found ${matches.length} machine(s)`,
    });
    writeDb(db);
    return { found: matches.length > 0, machines: matches };
  },

  search_history({ machineId }) {
    const db = readDb();
    const incidents = db.incidents.filter((i) => i.machineId === machineId);
    const workOrders = db.workOrders.filter((w) => w.machineId === machineId);
    appendAudit(db, {
      type: 'tool',
      action: 'search_history',
      detail: `Retrieved ${incidents.length} incident(s) and ${workOrders.length} work order(s) for ${machineId}`,
      sources: incidents.map((i) => i.id),
    });
    writeDb(db);
    return { machineId, incidents, workOrders };
  },

  retrieve_sop({ query, machineId }) {
    const db = readDb();
    const sops = retrieveSops(query, machineId);
    appendAudit(db, {
      type: 'rag',
      action: 'retrieve_sop',
      detail: `RAG retrieved ${sops.length} approved SOP(s) for "${query}"`,
      sources: sops.map((s) => `${s.id} (${s.section})`),
    });
    writeDb(db);
    return { found: sops.length > 0, sops };
  },

  check_status({ machineId }) {
    const db = readDb();
    const machine = db.machines.find((m) => m.id === machineId);
    const openOrders = db.workOrders.filter(
      (w) => w.machineId === machineId && w.status !== 'completed'
    );
    const openIncidents = db.incidents.filter(
      (i) => i.machineId === machineId && i.status !== 'resolved'
    );
    appendAudit(db, {
      type: 'tool',
      action: 'check_status',
      detail: `Checked status for ${machineId}: ${openOrders.length} open work order(s)`,
    });
    writeDb(db);
    return { machine, openOrders, openIncidents };
  },

  create_incident({ machineId, symptom, severity = 'high', reportedBy = 'Floor Operator (Voice)' }) {
    const db = readDb();
    const machine = db.machines.find((m) => m.id === machineId);
    if (!machine) return { error: `Unknown machine ${machineId}` };

    const txnId = generateTxnId();
    const inc = {
      id: `INC-${2050 + db.incidents.length}`,
      machineId,
      machineName: machine.name,
      symptom,
      reportedBy,
      severity,
      status: 'open',
      resolution: 'Pending inspection per approved SOP.',
      timestamp: new Date().toISOString(),
      txnId,
    };
    db.incidents.unshift(inc);
    machine.status = severity === 'critical' ? 'critical' : 'fault_reported';

    appendAudit(db, {
      type: 'write',
      action: 'create_incident',
      detail: `Created ${inc.id} for ${machine.name}: "${symptom}"`,
      sources: [inc.id],
      txnId,
    });
    writeDb(db);
    return { incident: inc, txnId };
  },

  create_work_order({ machineId, title, priority = 'high', sopRef = 'SOP-COMP-04 §4.2' }) {
    const db = readDb();
    const machine = db.machines.find((m) => m.id === machineId);
    if (!machine) return { error: `Unknown machine ${machineId}` };

    // Duplicate work order check (Slide 4 & 5 Exception Handling)
    const duplicate = db.workOrders.find(
      (w) =>
        w.machineId === machineId &&
        w.status !== 'completed' &&
        w.title.toLowerCase() === title.toLowerCase()
    );
    if (duplicate) {
      return {
        duplicateDetected: true,
        existingWorkOrder: duplicate,
        message: `An open work order (${duplicate.id}) already exists for ${machine.name}.`,
      };
    }

    const txnId = generateTxnId();
    const wo = {
      id: `WO-${8830 + db.workOrders.length}`,
      machineId,
      machineName: machine.name,
      title,
      priority,
      status: 'pending_inspection',
      assignedTeam: machine.team,
      sopRef,
      createdAt: new Date().toISOString(),
      txnId,
    };
    db.workOrders.unshift(wo);

    appendAudit(db, {
      type: 'write',
      action: 'create_work_order',
      detail: `Created ${wo.id} (${priority}) on ${machine.name} -> ${machine.team}`,
      sources: [sopRef, wo.id],
      txnId,
    });
    writeDb(db);
    return { workOrder: wo, txnId };
  },

  assign_team({ workOrderId, teamName }) {
    const db = readDb();
    const wo = db.workOrders.find((w) => w.id === workOrderId);
    if (!wo) return { error: `Work order ${workOrderId} not found` };
    wo.assignedTeam = teamName;
    const txnId = generateTxnId();
    appendAudit(db, {
      type: 'write',
      action: 'assign_team',
      detail: `Assigned ${workOrderId} to ${teamName}`,
      txnId,
    });
    writeDb(db);
    return { workOrder: wo, txnId };
  },

  notify_next_shift({ machineId, summary }) {
    const db = readDb();
    const machine = db.machines.find((m) => m.id === machineId);
    const txnId = generateTxnId();
    const entry = {
      id: `HO-${502 + db.handovers.length}`,
      fromShift: 'Shift A (Current)',
      toShift: 'Shift B (Next Shift)',
      machineId,
      machineName: machine ? machine.name : machineId,
      summary,
      notifiedNextShift: true,
      timestamp: new Date().toISOString(),
      txnId,
    };
    db.handovers.unshift(entry);
    appendAudit(db, {
      type: 'write',
      action: 'notify_next_shift',
      detail: `Notified Shift B about ${machine ? machine.name : machineId}: "${summary}"`,
      txnId,
    });
    writeDb(db);
    return { handover: entry, txnId };
  },

  update_handover({ handoverId, summary }) {
    const db = readDb();
    const ho = db.handovers.find((h) => h.id === handoverId);
    if (!ho) return { error: `Handover ${handoverId} not found` };
    ho.summary = summary;
    const txnId = generateTxnId();
    appendAudit(db, {
      type: 'write',
      action: 'update_handover',
      detail: `Updated handover ${handoverId}`,
      txnId,
    });
    writeDb(db);
    return { handover: ho, txnId };
  },
};
