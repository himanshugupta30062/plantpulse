// Grounded RAG knowledge base of approved English SOPs & safety manuals
// Supports cross-language Hinglish/Hindi queries -> English SOP retrieval with exact citations.

export const SOP_DOCUMENTS = [
  {
    id: 'SOP-COMP-04',
    machineId: 'M-04',
    title: 'Rotary Compressor Unit 4 — Vibration & Bearing Inspection SOP',
    section: '§4.2 Vibration & Thermal Triage',
    version: 'Rev 3.1 (Approved)',
    safetyCritical: true,
    lockoutRequired: true,
    content:
      'If Machine 4 (Rotary Compressor Unit 4) exhibits abnormal vibration (> 4.0 mm/s) with or without overheating: (1) Do NOT open guards or touch rotating/live parts while energized. (2) Verify if overheating (> 85°C) is also present; if vibration is isolated, log an Inspection Work Order for Mechanical Team Alpha to check shaft alignment, coupling bolts, and bearing lubrication. (3) Lockout/Tagout (LOTO-04) is mandatory before any physical inspection.',
    keywords: ['machine 4', 'm-04', 'compressor', 'vibration', 'kampan', 'hilna', 'awaz', 'overheating', 'garam', 'bearing', 'tapman', 'heat'],
  },
  {
    id: 'SOP-LOTO-00',
    machineId: 'ALL',
    title: 'Plant-Wide Lockout/Tagout (LOTO) & Live Equipment Safety Standard',
    section: '§1.1 Zero-Bypass Electrical & Mechanical Isolation',
    version: 'Rev 5.0 (Mandatory)',
    safetyCritical: true,
    lockoutRequired: true,
    content:
      'CRITICAL SAFETY RULE: Never touch live equipment, bypass interlocks, or remove safety guards while a machine is energized. Any report of sparks, smoke, electric shock, burning smell, or hazardous leak requires immediate escalation to an authorised shift supervisor and mandatory Lockout/Tagout isolation.',
    keywords: ['live', 'spark', 'chingari', 'smoke', 'dhua', 'shock', 'current', 'bijli', 'bypass', 'lockout', 'loto', 'guard', 'danger', 'khatra', 'aag', 'fire', 'leak'],
  },
  {
    id: 'SOP-HYD-01',
    machineId: 'M-01',
    title: 'Hydraulic Press 1 — Pressure Drop & Oil Leak Inspection SOP',
    section: '§2.4 Hydraulic Line & Seal Check',
    version: 'Rev 2.3 (Approved)',
    safetyCritical: true,
    lockoutRequired: true,
    content:
      'For Hydraulic Press 1 pressure drops, oil leaks, or slow ram return: Depressurize accumulator completely, apply LOTO-01, inspect manifold O-rings and hydraulic fluid level. Escalate high-pressure pinhole leaks immediately.',
    keywords: ['machine 1', 'm-01', 'hydraulic', 'press', 'oil', 'pressure', 'tel', 'dabav'],
  },
  {
    id: 'SOP-CONV-02',
    machineId: 'M-02',
    title: 'Conveyor Line B — Belt Tracking & VFD Drive Troubleshooting SOP',
    section: '§3.1 Belt Slip & Roller Alignment',
    version: 'Rev 2.0 (Approved)',
    safetyCritical: false,
    lockoutRequired: true,
    content:
      'For belt slip, tracking drift, or VFD fault codes on Conveyor Line B: Stop drive from local HMI, apply LOTO-02 before adjusting take-up tensioner or cleaning discharge roller.',
    keywords: ['machine 2', 'm-02', 'conveyor', 'belt', 'slip', 'roller', 'vfd', 'patta'],
  },
  {
    id: 'SOP-CNC-03',
    machineId: 'M-03',
    title: 'CNC Milling Unit 3 — Spindle Runout & Coolant Flow SOP',
    section: '§5.1 Spindle Thermal & Flow Check',
    version: 'Rev 4.0 (Approved)',
    safetyCritical: false,
    lockoutRequired: true,
    content:
      'For CNC Milling Unit 3 chatter, spindle load spike, or low coolant pressure: Pause cycle at safe M05 stop, verify coolant nozzle clearance and toolholder seating before resuming.',
    keywords: ['machine 3', 'm-03', 'cnc', 'spindle', 'coolant', 'chatter', 'milling'],
  },
  {
    id: 'SOP-PUMP-05',
    machineId: 'M-05',
    title: 'Cooling Tower Pump 5 — Cavitation & Flow Rate SOP',
    section: '§2.1 Suction Strainer & Seal Check',
    version: 'Rev 1.8 (Approved)',
    safetyCritical: false,
    lockoutRequired: true,
    content:
      'For Cooling Tower Pump 5 low flow (< 350 L/min) or cavitation noise: Check sump level and suction strainer differential; isolate pump via LOTO-05 before strainer cleaning.',
    keywords: ['machine 5', 'm-05', 'pump', 'cooling', 'water', 'paani', 'flow', 'cavitation'],
  },
];

// Simple cross-language keyword + machine-aware scoring for grounded RAG retrieval
export function retrieveSops(query, machineId = null) {
  const q = (query || '').toLowerCase();
  const scored = SOP_DOCUMENTS.map((doc) => {
    let score = 0;
    if (machineId && doc.machineId === machineId) score += 5;
    if (doc.machineId === 'ALL' && (q.includes('live') || q.includes('spark') || q.includes('smoke') || q.includes('loto') || q.includes('bypass') || q.includes('shock') || q.includes('dhua') || q.includes('bijli'))) {
      score += 8;
    }
    for (const kw of doc.keywords) {
      if (q.includes(kw)) score += 2;
    }
    return { doc, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 3).map((s) => s.doc);
}
