# PlantPulse field voice-validation protocol

## Objective

Measure the current PlantPulse voice path with consenting operators in quiet and representative workplace acoustic conditions. This is a collection protocol, not a claim that the prototype is already sub-second or factory-validated.

## Safety and privacy

- Run tests only in an authorised area and follow site safety rules. Never enter a hazardous zone or approach machinery to improve a recording.
- Do not create, increase, or deliberately expose anyone to unsafe noise. Use naturally occurring, representative conditions from a safe operator position.
- Obtain informed consent from every speaker. Do not record identifiable conversations, personal data, confidential production details, or safety incidents unless specifically authorised.
- PlantPulse does not persist raw microphone audio. Browser speech-recognition providers may process microphone audio under their own terms; obtain site approval before testing.
- Do not upload audio recordings to the repository. Export only the benchmark JSON/CSV evidence needed for analysis, after reviewing it for sensitive content.

## Test design

### Conditions

Use at least these condition labels:

- `quiet`: quiet room or safe low-noise area.
- `machinery`: representative ambient machinery noise from a safe position.
- `fan_ventilation`: fan or ventilation noise, where relevant.
- `background_speech`: ordinary nearby speech, without capturing other people's words.

Record the actual condition; do not infer sound-pressure level from PlantPulse dBFS. dBFS is a relative microphone signal measure and is not calibrated dBA.

### Controls

For matched comparisons, keep the following constant where practical:

- Same speaker and reference phrase.
- Same phone/computer, microphone, browser, and browser language setting.
- Same approximate speaking distance and orientation.
- Same PlantPulse deployment and network path.
- Same phrase order or a randomised order documented in the run notes.

Record any unavoidable changes. Do not compare raw dBFS values across different devices as if they were calibrated noise levels.

### Phrase coverage

Use a balanced phrase set covering:
- Hindi, Hinglish, and English code-switching.
- Machine names and machine numbers.
- Common faults: vibration, overheating, leakage, pressure drop, abnormal noise.
- Safety vocabulary: emergency stop, isolation, lockout/tagout, electrical/fire hazards.
- Corrections and negation, such as a fault no longer being present.
- Short and long utterances.

Use the exact spoken phrase as the reference transcript, preserving the language/script used by the speaker. Keep phrase IDs stable across conditions. Avoid real asset IDs or confidential plant names; use approved aliases.

### Repetitions

For a pilot, collect at least 5 matched repeats per phrase per condition and speaker. For a stronger evaluation, target 100+ distinct utterances across multiple consenting speakers, with a held-out phrase set not used for tuning.

A repeat is a separate microphone session. Do not count interim transcript updates as separate trials.

## Procedure

1. Confirm site authorisation, speaker consent, safe location, and browser microphone permission.
2. Open **Validation & CMMS → Voice & Noise Benchmark**.
3. Select the benchmark language and enter the exact reference phrase.
4. Enter or note the condition, phrase ID, speaker pseudonym, device, microphone, browser, approximate distance, and repeat number in the results template.
5. Start the benchmark. Remain silent during the 1.5-second ambient calibration; speak only when prompted.
6. Save the JSON evidence export. Do not save raw audio.
7. Repeat the same phrase under the matched comparison condition.
8. Repeat failed/no-transcript trials and retain the failed attempt in the dataset; do not silently discard failures.
9. Review exports for sensitive content before sharing or committing them.

## Metrics and reporting

Report by condition, language, device, and phrase category:

- Trial count and no-transcript/error rate.
- Word error rate (WER), with the exact reference transcript and hypothesis retained.
- Median (p50) and p95 first/final transcript latency where available.
- Median (p50) and p95 transcript-to-agent-response latency.
- Microphone input levels in dBFS as relative device-specific diagnostics only.
- Safety-critical term error examples, especially negation, machine number, and hazard words.

For WER, state the tokenisation/normalisation method. Aggregate WER should be computed from total substitutions + insertions + deletions divided by total reference words; do not simply average per-utterance percentages when utterance lengths differ.

For latency, report the precise start and end events. Browser speech-synthesis `onstart` is a playback-start event, not proof of sound at the operator's ear. Acoustic end-to-end latency requires a separate loopback recording or external measurement setup and explicit documentation.

Report p50 and p95 with sample counts. Include failures in the denominator and explain missing measurements. Keep tuning and held-out evaluation results separate.

## Evidence boundaries

- The current browser SpeechRecognition path depends on the browser/provider.
- Gemini Live stage timings are client-side events, not a calibrated acoustic round trip.
- Microphone dBFS is not dBA.
- A controlled local CMMS receiver test is not a live vendor CMMS integration.
- No result should be described as factory-validated, noise-robust, or sub-second unless the collected evidence directly supports that precise claim.

## Results template

Use `templates/voice-field-results.csv`. One row represents one attempt. Keep the exported benchmark JSON alongside the CSV in an access-controlled evidence location; do not commit sensitive operator or plant data.
