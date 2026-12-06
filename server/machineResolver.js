const MACHINE_NUMBER_WORDS = new Map([
  ['one', 1], ['won', 1], ['1', 1], ['two', 2], ['to', 2], ['too', 2], ['2', 2], ['three', 3], ['tree', 3], ['3', 3], ['four', 4], ['for', 4], ['fore', 4], ['4', 4], ['five', 5], ['fife', 5], ['5', 5],
  ['ek', 1], ['एक', 1], ['do', 2], ['दो', 2], ['teen', 3], ['तीन', 3],
  ['chaar', 4], ['char', 4], ['चार', 4], ['paanch', 5], ['पांच', 5], ['पाँच', 5],
]);

export function extractMachineNumber(text) {
  const input = String(text || '').toLowerCase();
  const match = input.match(/(?:machine|मशीन)\s*(?:(?:number|no\.?|नंबर|क्रमांक)\s*)?([0-9०-९]+|one|won|two|to|too|three|tree|four|for|fore|five|fife|ek|do|teen|chaar|char|paanch|एक|दो|तीन|चार|पांच|पाँच)|\bm[-\s]?([0-9०-९]+)\b/i);
  const rawNumber = match?.[1] || match?.[2];
  if (!rawNumber) return null;
  const wordNumber = MACHINE_NUMBER_WORDS.get(rawNumber);
  if (wordNumber) return wordNumber;
  const normalized = rawNumber.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
  const number = Number.parseInt(normalized, 10);
  return Number.isInteger(number) ? number : null;
}
