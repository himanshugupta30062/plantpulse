// Grounded RAG knowledge base of approved English SOPs & safety manuals
// Supports BOTH real Gemini Vector Embeddings (cosine similarity) and offline cross-language Hinglish/Hindi fallback.
import { GoogleGenAI } from '@google/genai';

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
    keywords: ['machine 4', 'm-04', 'मशीन 4', 'compressor', 'vibration', 'vibraashan', 'vaibreshan', 'कंपन', 'kampan', 'thartharahat', 'hilna', 'awaz', 'आवाज़', 'overheating', 'गर्म', 'garam', 'bearing', 'बेयरिंग', 'tapman', 'तापमान', 'heat', 'coupling'],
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
    keywords: ['live', 'spark', 'चिंगारी', 'chingari', 'smoke', 'धुआँ', 'dhua', 'shock', 'current', 'बिजली', 'bijli', 'bypass', 'lockout', 'loto', 'guard', 'danger', 'खतरा', 'khatra', 'aag', 'आग', 'fire', 'leak'],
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
    keywords: ['machine 1', 'm-01', 'hydraulic', 'हाइड्रोलिक', 'press', 'प्रेस', 'oil', 'तेल', 'tel', 'pressure', 'दबाव', 'dabav', 'leak', 'लीक', 'lik', 'leek', 'seal', 'ram', 'overheating', 'stopped', 'noise'],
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
    keywords: ['machine 2', 'm-02', 'conveyor', 'convayer', 'कन्वेयर', 'belt', 'बेल्ट', 'slip', 'फिसल', 'fislan', 'roller', 'रोलर', 'vfd', 'patta', 'पट्टा', 'tracking', 'tensioner'],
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
    keywords: ['machine 3', 'm-03', 'cnc', 'सीएनसी', 'spindle', 'spindel', 'स्पिंडल', 'coolant', 'kulant', 'कूलेंट', 'chatter', 'milling', 'runout', 'toolholder'],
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
    keywords: ['machine 5', 'm-05', 'pump', 'pamp', 'पंप', 'cooling', 'कूलिंग', 'water', 'watr', 'पानी', 'paani', 'flow', 'फ्लो', 'cavitation', 'strainer', 'आवाज'],
  },
];

let cachedEmbeddings = null;

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

export async function retrieveSopsVector(query, machineId = null, apiKey = null) {
  const key = apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) return retrieveSops(query, machineId);

  try {
    const ai = new GoogleGenAI({ apiKey: key });
    if (!cachedEmbeddings) {
      cachedEmbeddings = new Map();
      for (const doc of SOP_DOCUMENTS) {
        const res = await ai.models.embedContent({
          model: 'text-embedding-004',
          contents: `${doc.title} ${doc.section} ${doc.content}`,
        });
        if (res.embedding?.values) {
          cachedEmbeddings.set(doc.id, res.embedding.values);
        }
      }
    }

    const qRes = await ai.models.embedContent({
      model: 'text-embedding-004',
      contents: query,
    });
    const qVec = qRes.embedding?.values;
    if (!qVec) return retrieveSops(query, machineId);

    return SOP_DOCUMENTS.map((doc) => {
      const sim = cosineSimilarity(qVec, cachedEmbeddings.get(doc.id));
      const boost = machineId && doc.machineId === machineId ? 0.25 : 0;
      return { doc, score: sim + boost };
    })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((s) => s.doc);
  } catch {
    return retrieveSops(query, machineId);
  }
}

// Normalize punctuation and spacing while retaining Devanagari and Latin words.
function normalizeQuery(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const HIGH_RISK_TERMS = [
  'spark', 'chingari', 'चिंगारी', 'smoke', 'dhua', 'धुआ', 'shock',
  'electric shock', 'current', 'bijli', 'बिजली', 'fire', 'aag', 'आग',
  'bypass', 'live wire', 'live equipment', 'burning smell',
];

function hasPhrase(query, phrase) {
  const normalizedPhrase = normalizeQuery(phrase);
  return normalizedPhrase.length > 0 && ` ${query} `.includes(` ${normalizedPhrase} `);
}

// Deterministic cross-language retrieval used by offline mode and as the Gemini fallback.
export function retrieveSops(query, machineId = null) {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) return [];

  const highRisk = HIGH_RISK_TERMS.some((term) => hasPhrase(normalizedQuery, term));
  const scored = SOP_DOCUMENTS.map((doc) => {
    // When a specific machine is identified, never return a different machine's SOP
    if (machineId && doc.machineId !== 'ALL' && doc.machineId !== machineId) {
      return { doc, score: 0 };
    }
    const matchedKeywords = doc.keywords.filter((keyword) => {
      const normalizedKeyword = normalizeQuery(keyword);
      const parts = normalizedKeyword.split(' ');
      const isMachineIdentifier = parts.length === 2
        && ['machine', 'मशीन', 'm'].includes(parts[0])
        && Number.isInteger(Number(parts[1]));
      return !isMachineIdentifier && hasPhrase(normalizedQuery, keyword);
    });
    let score = matchedKeywords.reduce((total, keyword) => {
      const normalizedKeyword = normalizeQuery(keyword);
      return total + (normalizedKeyword.includes(' ') ? 3 : 2);
    }, 0);

    // Machine context disambiguates a symptom match; it cannot invent a match on its own.
    if (score > 0 && machineId && doc.machineId === machineId) score += 3;

    // Safety guidance outranks equipment-specific troubleshooting for high-risk reports.
    if (highRisk && doc.id === 'SOP-LOTO-00') score += 100;

    return { doc, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));

  return scored.slice(0, 3).map((item) => item.doc);
}
