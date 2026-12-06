import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'plantpulse.db.json');

export function generateTxnId() {
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  const ts = Date.now().toString().slice(-4);
  return `TXN-${ts}-${rand}`;
}

export function getInitialState() {
  return {
    machines: [
      {
        id: 'M-01',
        name: 'Machine 1',
        fullName: 'Hydraulic Press 1',
        line: 'Line A — Stamping',
        status: 'operational',
        lastInspected: '2026-12-05T18:30:00Z',
        team: 'Mechanical Team Alpha',
        specs: '250T Hydraulic | Max Temp: 68°C | Vibration Limit: 4.5 mm/s',
      },
      {
        id: 'M-02',
        name: 'Machine 2',
        fullName: 'Conveyor Line B',
        line: 'Line B — Packaging',
        status: 'maintenance_scheduled',
        lastInspected: '2026-12-05T10:15:00Z',
        team: 'Electrical Team Beta',
        specs: '3-Phase VFD Drive | Belt Speed: 1.8 m/s',
      },
      {
        id: 'M-03',
        name: 'Machine 3',
        fullName: 'CNC Milling Unit 3',
        line: 'Line A — Machining',
        status: 'operational',
        lastInspected: '2026-12-06T06:00:00Z',
        team: 'Precision Controls',
        specs: '5-Axis Spindle | Max RPM: 18,000 | Coolant: 22°C',
      },
      {
        id: 'M-04',
        name: 'Machine 4',
        fullName: 'Rotary Compressor Unit 4',
        line: 'Line C — Utilities',
        status: 'warning',
        lastInspected: '2026-12-04T14:20:00Z',
        team: 'Mechanical Team Alpha',
        specs: '45 kW Screw Compressor | Vibration Limit: 4.0 mm/s | Max Temp: 85°C',
      },
      {
        id: 'M-05',
        name: 'Machine 5',
        fullName: 'Cooling Tower Pump 5',
        line: 'Line C — Utilities',
        status: 'operational',
        lastInspected: '2026-12-06T07:45:00Z',
        team: 'Utilities Crew',
        specs: 'Centrifugal 15 kW | Flow Rate: 420 L/min',
      },
    ],
    incidents: [
      {
        id: 'INC-2041',
        machineId: 'M-04',
        machineName: 'Machine 4',
        symptom: 'Abnormal bearing vibration & mild overheating (87°C)',
        reportedBy: 'Ramesh K. (Shift B)',
        severity: 'high',
        status: 'resolved',
        resolution: 'Re-aligned coupling and topped up synthetic bearing lubricant per SOP-COMP-04.',
        timestamp: '2026-12-01T16:10:00Z',
        txnId: 'TXN-1041-A8F2',
      },
      {
        id: 'INC-2048',
        machineId: 'M-02',
        machineName: 'Machine 2',
        symptom: 'Intermittent belt slip near discharge roller',
        reportedBy: 'Suresh P. (Shift A)',
        severity: 'medium',
        status: 'open',
        resolution: 'Pending tensioner replacement during evening shutdown.',
        timestamp: '2026-12-05T11:20:00Z',
        txnId: 'TXN-1048-C3D9',
      },
    ],
    workOrders: [
      {
        id: 'WO-8821',
        machineId: 'M-02',
        machineName: 'Machine 2',
        title: 'Inspect and tension Conveyor Line B belt roller',
        priority: 'medium',
        status: 'in_progress',
        assignedTeam: 'Electrical Team Beta',
        sopRef: 'SOP-CONV-02 §3.1',
        createdAt: '2026-12-05T11:25:00Z',
        txnId: 'TXN-8821-B4E1',
      },
    ],
    handovers: [
      {
        id: 'HO-501',
        fromShift: 'Shift A (Morning)',
        toShift: 'Shift B (Evening)',
        machineId: 'M-02',
        machineName: 'Machine 2',
        summary: 'Belt slip reported on Conveyor Line B; WO-8821 assigned to Electrical Team Beta.',
        notifiedNextShift: true,
        timestamp: '2026-12-06T08:00:00Z',
        txnId: 'TXN-5010-D7A1',
      },
    ],
    roster: [
      { team: 'Mechanical Team Alpha', lead: 'Vikram Singh', shift: 'Shift A & B', specialty: 'Compressors, Hydraulics, Bearings' },
      { team: 'Electrical Team Beta', lead: 'Anita Verma', shift: 'Shift B', specialty: 'VFDs, Motors, Conveyors, Lockout/Tagout' },
      { team: 'Precision Controls', lead: 'Rajesh Nair', shift: 'Shift A', specialty: 'CNC Spindles, PLC Sensors' },
      { team: 'Utilities Crew', lead: 'Deepak Yadav', shift: '24/7 Rotation', specialty: 'Pumps, Cooling Towers' },
    ],
    cmmsRecords: [],
    auditLog: [
      {
        id: 'ACT-001',
        type: 'system',
        action: 'PlantPulse Runtime Initialized',
        detail: 'Loaded 5 machines, 5 approved SOPs, maintenance history, and Shift A/B roster.',
        txnId: 'TXN-0001-INIT',
        timestamp: '2026-12-06T08:00:00Z',
      },
    ],
  };
}

export function readDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = getInitialState();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    if (!Array.isArray(data.cmmsRecords)) data.cmmsRecords = [];
    return data;
  } catch {
    const initial = getInitialState();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

export function writeDb(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

export function resetDb() {
  const initial = getInitialState();
  writeDb(initial);
  return initial;
}

export function appendAudit(db, { type, action, detail, sources = [], txnId = generateTxnId() }) {
  const entry = {
    id: `ACT-${String(db.auditLog.length + 1).padStart(3, '0')}`,
    type,
    action,
    detail,
    sources,
    txnId,
    timestamp: new Date().toISOString(),
  };
  db.auditLog.unshift(entry);
  return entry;
}
