# Analysing PlantPulse voice benchmark exports

After collecting consented trials, copy the exported JSON files into a local folder (do not commit operator or plant data) and run:

```bash
node scripts/analyze-voice-benchmarks.mjs ./evidence/*.json --csv ./voice-summary.csv
```

The analyser accepts one PlantPulse benchmark JSON object, an array of result objects, or an object with a `results` array. It recognises both the browser SpeechRecognition and Gemini Live export shapes and groups results by acoustic condition and recognizer.

For each group it reports trial count, pooled WER, reference-word count, total edit errors, and available latency p50/p95 values with sample counts. Pooled WER is calculated as total substitutions + insertions + deletions divided by total reference words; it is not an unweighted average of per-trial WER percentages. Latency percentiles use the nearest-rank method.

Only metrics present in the export are included. Missing measurements are not imputed. The browser SpeechRecognition and Gemini Live paths are reported separately and should not be combined as if they were the same recognizer. The analyser cannot recover failed/no-transcript attempts that were never exported; record those in the field-results CSV so failure rates use the full attempt denominator.

The script analyses local files only. It does not upload evidence, persist audio, or generate performance claims. Review JSON/CSV for sensitive data before sharing.
