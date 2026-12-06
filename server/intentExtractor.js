import { extractMachineNumber } from './machineResolver.js';

const MACHINE_DIRECTORY = [
  { number: 1, id: 'M-01', name: 'Hydraulic Press 1', aliases: ['hydraulic press', 'hydraulic', 'press', 'stamping'] },
  { number: 2, id: 'M-02', name: 'Conveyor Line B', aliases: ['conveyor', 'conveyor line', 'belt', 'packaging'] },
  { number: 3, id: 'M-03', name: 'CNC Milling Unit 3', aliases: ['cnc', 'milling', 'spindle'] },
  { number: 4, id: 'M-04', name: 'Rotary Compressor Unit 4', aliases: ['compressor', 'rotary compressor'] },
  { number: 5, id: 'M-05', name: 'Cooling Tower Pump 5', aliases: ['cooling pump', 'cooling tower', 'pump'] },
];

const FAULT_PATTERNS = [
  { fault: 'electrical hazard', pattern: /\b(spark|chingari|smoke|dhua|electric shock|current|bijli|fire|aag|live wire|bypass)\b|चिंगारी|धुआँ|बिजली|आग/i },
  { fault: 'overheating', pattern: /\b(overheat(?:ing)?|hot|garam|tapman|heat(?:ing)?|high temp)\b|गर्म|तापमान/i },
  { fault: 'abnormal vibration', pattern: /\b(vibrat(?:ion|ing)|vibra+sh[ae]n|vaibresh[ae]n|kampan|shaking|hil raha|chatter|thartharahat)\b|कंपन/i },
  { fault: 'unusual noise', pattern: /\b(noise|noisy|loud|awaz|sound|cavitation|grinding)\b|आवाज़|आवाज/i },
  { fault: 'oil leak', pattern: /\b(oil leak|tel leak|pressure drop|dabav kam|leak(?:ing)?|lik)\b|तेल|दबाव|लीक/i },
  { fault: 'belt slip', pattern: /\b(belt slip|slip(?:ping)?|patta|roller|tracking|vfd)\b|पट्टा|बेल्ट|फिसल/i },
  { fault: 'coolant low', pattern: /\b(coolant|kulant|water flow|paani|flow kam|low flow)\b|कूलेंट|पानी/i },
  { fault: 'stopped', pattern: /\b(stopped|band|halt|tripped|trip|not working|down)\b|बंद/i },
];

function detectLanguage(text) {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/\b(mein|me|hai|hain|nahi|aa rahi|raha|banao|kar do|ke|ka|ki|phir|ab|garam|kampan)\b/i.test(text)) {
    return 'hinglish';
  }
  return 'en';
}

export function extractStructuredIntent(message, sessionContext = {}) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const language = detectLanguage(text);

  // 1. Machine resolution (explicit number -> alias -> carried session context)
  let machineNumber = extractMachineNumber(text);
  let machineEntry = machineNumber !== null
    ? MACHINE_DIRECTORY.find((m) => m.number === machineNumber) || null
    : null;

  if (machineNumber === null) {
    machineEntry = MACHINE_DIRECTORY.find((m) =>
      m.aliases.some((alias) => new RegExp(`\\b${alias}\\b`, 'i').test(lower))
    ) || null;
    if (machineEntry) machineNumber = machineEntry.number;
  }

  // Never re-ask for machine number if already known in sessionContext
  let carriedFromContext = false;
  if (machineNumber === null && sessionContext.machineId) {
    const ctxEntry = MACHINE_DIRECTORY.find((m) => m.id === sessionContext.machineId);
    if (ctxEntry) {
      machineEntry = ctxEntry;
      machineNumber = ctxEntry.number;
      carriedFromContext = true;
    }
  }

  // 2. Fault extraction
  const matchedFaults = FAULT_PATTERNS.filter((fp) => fp.pattern.test(text)).map((fp) => fp.fault);
  const fault = matchedFaults[0] || null;

  // 3. Intent classification
  let intent = 'report_fault';
  if (/\b(status|pending|issues?|handover|kya hua|update)\b/i.test(lower)) {
    intent = 'check_status';
  } else if (/\b(fine now|resolved|theek hai ab|ab nahi|not overheating|only vibration)\b/i.test(lower)) {
    intent = 'correction';
  } else if (/\b(create a work order|create work order|work order banao|yes|haan|confirm|approve)\b/i.test(lower) && !fault) {
    intent = 'confirm_action';
  } else if (/\b(cancel|no|nahi|mat|reject|stop)\b/i.test(lower) && !fault) {
    intent = 'reject_action';
  } else if (!fault && machineNumber === null) {
    intent = 'unknown';
  }

  const missing_fields = [];
  if (machineNumber === null && intent !== 'confirm_action' && intent !== 'reject_action') {
    missing_fields.push('machine_number');
  }
  if (!fault && intent === 'report_fault') {
    missing_fields.push('fault');
  }

  let confidence = 0.5;
  if (machineNumber !== null && fault) confidence = carriedFromContext ? 0.9 : 0.96;
  else if (machineNumber !== null || fault || intent === 'check_status') confidence = 0.85;

  return {
    machine_number: machineNumber,
    machine_name: machineEntry ? machineEntry.name : null,
    machine_id: machineEntry ? machineEntry.id : (machineNumber !== null ? `M-${String(machineNumber).padStart(2, '0')}` : null),
    fault,
    intent,
    language,
    confidence,
    missing_fields,
  };
}
