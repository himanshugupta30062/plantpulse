export function normalizeTranscript(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('hi-IN')
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .replace(/[।॥]/g, ' ')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function calculateWordErrorRate(reference, hypothesis) {
  const referenceWords = normalizeTranscript(reference).split(' ').filter(Boolean);
  const hypothesisWords = normalizeTranscript(hypothesis).split(' ').filter(Boolean);

  if (referenceWords.length === 0) {
    return {
      wordErrorRate: null,
      wordErrorRatePct: null,
      substitutions: 0,
      insertions: hypothesisWords.length,
      deletions: 0,
      referenceWordCount: 0,
      hypothesisWordCount: hypothesisWords.length,
    };
  }

  const rows = referenceWords.length + 1;
  const columns = hypothesisWords.length + 1;
  const distances = Array.from({ length: rows }, () => Array(columns).fill(0));
  const operations = Array.from({ length: rows }, () => Array(columns).fill(''));

  for (let row = 1; row < rows; row += 1) {
    distances[row][0] = row;
    operations[row][0] = 'deletion';
  }
  for (let column = 1; column < columns; column += 1) {
    distances[0][column] = column;
    operations[0][column] = 'insertion';
  }

  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      if (referenceWords[row - 1] === hypothesisWords[column - 1]) {
        distances[row][column] = distances[row - 1][column - 1];
        operations[row][column] = 'match';
        continue;
      }

      const substitution = distances[row - 1][column - 1] + 1;
      const deletion = distances[row - 1][column] + 1;
      const insertion = distances[row][column - 1] + 1;
      const minimum = Math.min(substitution, deletion, insertion);

      distances[row][column] = minimum;
      operations[row][column] =
        minimum === substitution ? 'substitution' : minimum === deletion ? 'deletion' : 'insertion';
    }
  }

  let substitutions = 0;
  let insertions = 0;
  let deletions = 0;
  let row = referenceWords.length;
  let column = hypothesisWords.length;

  while (row > 0 || column > 0) {
    const operation = operations[row][column];
    if (operation === 'match') {
      row -= 1;
      column -= 1;
    } else if (operation === 'substitution') {
      substitutions += 1;
      row -= 1;
      column -= 1;
    } else if (operation === 'deletion') {
      deletions += 1;
      row -= 1;
    } else if (operation === 'insertion') {
      insertions += 1;
      column -= 1;
    } else {
      break;
    }
  }

  const errors = substitutions + insertions + deletions;
  const wordErrorRate = errors / referenceWords.length;
  return {
    wordErrorRate: +wordErrorRate.toFixed(4),
    wordErrorRatePct: +(wordErrorRate * 100).toFixed(1),
    substitutions,
    insertions,
    deletions,
    referenceWordCount: referenceWords.length,
    hypothesisWordCount: hypothesisWords.length,
  };
}

function toDbfs(amplitude) {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return -120;
  return Math.max(-120, +(20 * Math.log10(amplitude)).toFixed(1));
}

export function summarizeAudioLevels(frames = []) {
  if (!Array.isArray(frames) || frames.length === 0) return null;

  const validFrames = frames.filter((frame) => Number.isFinite(frame?.rms) && frame.rms >= 0);
  if (validFrames.length === 0) return null;

  const meanSquare = validFrames.reduce((sum, frame) => sum + frame.rms ** 2, 0) / validFrames.length;
  const meanRms = Math.sqrt(meanSquare);
  const peak = Math.max(...validFrames.map((frame) => Number.isFinite(frame.peak) ? frame.peak : frame.rms));
  const clippedFrames = validFrames.filter((frame) => Number.isFinite(frame.peak) && frame.peak >= 0.99).length;

  return {
    meanRms: +meanRms.toFixed(5),
    meanDbfs: toDbfs(meanRms),
    peakDbfs: toDbfs(peak),
    clippedFramePct: +(clippedFrames / validFrames.length * 100).toFixed(1),
    frameCount: validFrames.length,
  };
}

export function calculateLiveVoiceTimings(timestamps = {}) {
  const elapsed = (end, start) => Number.isFinite(end) && Number.isFinite(start)
    ? Math.max(0, Math.round(end - start))
    : null;
  return {
    tokenProvisionMs: elapsed(timestamps.tokenReceivedAt, timestamps.startedAt),
    websocketSetupMs: elapsed(timestamps.setupCompleteAt, timestamps.tokenReceivedAt),
    microphoneStartupMs: elapsed(timestamps.microphoneStartedAt, timestamps.setupCompleteAt),
    firstAudioFrameAfterMicMs: elapsed(timestamps.firstAudioFrameAt, timestamps.microphoneStartedAt),
    firstTranscriptAfterMicMs: elapsed(timestamps.firstTranscriptAt, timestamps.microphoneStartedAt),
    finalTranscriptAfterMicMs: elapsed(timestamps.finalTranscriptAt, timestamps.microphoneStartedAt),
  };
}
