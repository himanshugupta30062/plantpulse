import React, { useEffect, useRef, useState } from 'react';
import { calculateWordErrorRate, summarizeAudioLevels } from './voiceMetrics.js';
import { GeminiLiveMicrophone } from './liveAudio.js';
import {
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Cpu,
  Wrench,
  ArrowRightLeft,
  Activity,
  RotateCcw,
  Volume2,
  VolumeX,
  KeyRound,
  FlaskConical,
} from 'lucide-react';

const TABS = [
  { id: 'live', num: 1, label: 'Report Issue', icon: Mic },
  { id: 'machines', num: 2, label: 'Plant Overview', icon: Cpu },
  { id: 'workorders', num: 3, label: 'Work Orders', icon: Wrench },
  { id: 'handover', num: 4, label: 'Shift Handover', icon: ArrowRightLeft },
  { id: 'activity', num: 5, label: 'Activity History', icon: Activity },
  { id: 'validation', num: 6, label: 'Validation & CMMS', icon: FlaskConical },
];

const DEMO_PROMPTS = [
  { label: 'Report a machine problem', text: 'Machine 4 mein phir se abnormal vibration aa rahi hai.' },
  { label: 'Correct a detail', text: 'Overheating ab nahi hai.' },
  { label: 'Confirm a maintenance task', text: 'Haan, work order bana do' },
  { label: 'Ask about pending work', text: 'Machine 4 ke pending issues?' },
  { label: 'Try a safety question', text: 'Bypass lockout and check live wire' },
  { label: 'Report an unregistered machine', text: 'Machine 99 mein fault hai' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('live');
  const [authConfig, setAuthConfig] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [authToken, setAuthToken] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showAdminSignIn, setShowAdminSignIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const googleButtonRef = useRef(null);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('plantpulse-theme') || 'dark'; } catch { return 'dark'; }
  });
  const [plantState, setPlantState] = useState(null);
  const [messages, setMessages] = useState([
    {
      role: 'agent',
      text: 'PlantPulse Live ready. Speak in Hindi, Hinglish, or English—or click any demo step below to test the Machine 4 workflow.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voicePhase, setVoicePhase] = useState('waiting'); // waiting | listening | transcribing | understanding | responding
  const [autoSubmitVoice, setAutoSubmitVoice] = useState(true);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [liveVoiceStatus, setLiveVoiceStatus] = useState('idle');
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [latencyMs, setLatencyMs] = useState(null);
  const [latencyBreakdown, setLatencyBreakdown] = useState(null);
  const [activeMachineId, setActiveMachineId] = useState('M-04');
  const [activeSources, setActiveSources] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [lastActionText, setLastActionText] = useState('Ready for operator voice input');
  const [keyStatus, setKeyStatus] = useState(null);
  const [speechLang, setSpeechLang] = useState('en-IN');
  const [sopFilter, setSopFilter] = useState('');
  const [handoverActionStatus, setHandoverActionStatus] = useState({});
  const [activityFilter, setActivityFilter] = useState('all');
  const [selectedMachineId, setSelectedMachineId] = useState('M-04');
  const [evalReport, setEvalReport] = useState(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [cmmsConfig, setCmmsConfig] = useState({ configured: false, url: '' });
  const [evalError, setEvalError] = useState('');
  const [voiceBenchmarkExpected, setVoiceBenchmarkExpected] = useState('मशीन नंबर 3 में बार-बार vibration हो रही है। संभावित कारण और recommended action बताओ।');
  const [voiceTestCondition, setVoiceTestCondition] = useState('quiet');
  const [voiceTestStudyId, setVoiceTestStudyId] = useState('pilot-1');
  const [voiceTestPhraseId, setVoiceTestPhraseId] = useState('phrase-01');
  const [voiceTestRepeat, setVoiceTestRepeat] = useState('1');
  const [voiceTestSpeaker, setVoiceTestSpeaker] = useState('speaker-01');
  const [voiceTestMicrophone, setVoiceTestMicrophone] = useState('');
  const [voiceTestDistance, setVoiceTestDistance] = useState('');
  const [voiceTestNotes, setVoiceTestNotes] = useState('');
  const [voiceBenchmarkStatus, setVoiceBenchmarkStatus] = useState('idle');
  const [voiceBenchmarkResult, setVoiceBenchmarkResult] = useState(null);
  const [voiceBenchmarkError, setVoiceBenchmarkError] = useState('');
  const [liveBenchmarkStatus, setLiveBenchmarkStatus] = useState('idle');
  const [liveBenchmarkResult, setLiveBenchmarkResult] = useState(null);
  const [liveBenchmarkError, setLiveBenchmarkError] = useState('');

  const recognitionRef = useRef(null);
  const liveVoiceRef = useRef(null);
  const voiceMeterRef = useRef(null);
  const inFlightRef = useRef(false);
  const chatEndRef = useRef(null);

  function apiFetch(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return fetch(url, { ...options, headers });
  }

  async function refreshState() {
    try {
      const res = await apiFetch('/api/state');
      const data = await res.json();
      setPlantState(data);
    } catch (err) {
      console.error('Failed to load state:', err);
    }
  }

  useEffect(() => {
    try { localStorage.setItem('plantpulse-theme', theme); } catch { /* storage may be unavailable */ }
    const root = document.documentElement;
    const applyTheme = () => {
      const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
      root.dataset.theme = theme === 'system' ? (prefersLight ? 'light' : 'dark') : theme;
    };
    applyTheme();
    const media = window.matchMedia?.('(prefers-color-scheme: light)');
    media?.addEventListener?.('change', applyTheme);
    return () => media?.removeEventListener?.('change', applyTheme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/config')
      .then((response) => response.json())
      .then((config) => { if (active) setAuthConfig(config); })
      .catch(() => { if (active) setAuthError('Could not load Google sign-in configuration.'); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!authConfig?.enabled || !authConfig.clientId || !googleButtonRef.current) return undefined;
    let cancelled = false;
    const renderGoogleButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleButtonRef.current) return;
      window.google.accounts.id.initialize({
        client_id: authConfig.clientId,
        callback: async (response) => {
          setAuthError('');
          try {
            const result = await fetch('/api/auth/session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential: response.credential }),
            });
            const data = await result.json();
            if (!result.ok) throw new Error(data.error || 'Google sign-in could not be verified.');
            setAuthToken(response.credential);
            setAuthUser(data.user);
          } catch (error) {
            setAuthError(error.message || 'Google sign-in failed. Please try again.');
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      googleButtonRef.current.replaceChildren();
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: theme === 'light' ? 'outline' : 'filled_blue',
        size: 'large',
        shape: 'rectangular',
        text: 'signin_with',
        width: 280,
      });
    };
    const existingScript = document.getElementById('google-identity-services');
    if (window.google?.accounts?.id) {
      renderGoogleButton();
    } else if (existingScript) {
      existingScript.addEventListener('load', renderGoogleButton, { once: true });
    } else {
      const script = document.createElement('script');
      script.id = 'google-identity-services';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = renderGoogleButton;
      script.onerror = () => setAuthError('Google sign-in could not load. Check your network or authorized JavaScript origins.');
      document.head.appendChild(script);
    }
    return () => { cancelled = true; };
  }, [authConfig?.clientId, authConfig?.enabled, theme, showAdminSignIn]);

  useEffect(() => {
    refreshState();
    apiFetch('/api/cmms/config').then((r) => r.json()).then(setCmmsConfig).catch(() => {});
  }, [authToken]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => () => {
    if (recognitionRef.current) recognitionRef.current.abort();
    liveVoiceRef.current?.stop();
    liveVoiceRef.current = null;
    stopVoiceMeter();
  }, []);

  function speakText(text, hooks = {}) {
    if (!voiceOutput || !('speechSynthesis' in window)) {
      hooks.onUnavailable?.();
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = /[\\u0900-\\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
    utter.rate = 1.02;
    utter.onstart = () => hooks.onStart?.(performance.now());
    utter.onerror = (event) => hooks.onError?.(event.error || 'speech_synthesis_error');
    window.speechSynthesis.speak(utter);
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function sampleAudioFrame(analyser) {
    const buffer = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buffer);
    let sumSquares = 0;
    let peak = 0;
    for (const value of buffer) {
      sumSquares += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    return { rms: Math.sqrt(sumSquares / buffer.length), peak };
  }

  function stopVoiceMeter() {
    const meter = voiceMeterRef.current;
    if (!meter) return null;
    if (meter.intervalId) window.clearInterval(meter.intervalId);
    const speechLevels = summarizeAudioLevels(meter.speechSamples);
    meter.stream.getTracks().forEach((track) => track.stop());
    meter.audioContext.close().catch(() => {});
    voiceMeterRef.current = null;
    return speechLevels;
  }

  function startSpeechRecognition({ expectedText = '', ambientNoise = null } = {}) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      const message = 'SpeechRecognition is not supported in this browser. Use Chrome or Edge for this benchmark.';
      stopVoiceMeter();
      setVoiceBenchmarkError(message);
      setVoiceBenchmarkStatus('error');
      alert(message);
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = speechLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    const run = {
      expectedText,
      ambientNoise,
      fieldTest: getVoiceTestMetadata(),
      recognitionStartedAt: performance.now(),
      finalTranscript: '',
      interim: '',
      transcript: '',
      transcriptReadyAt: null,
      error: null,
      finished: false,
      submitted: false,
    };

    if (voiceMeterRef.current) {
      voiceMeterRef.current.intervalId = window.setInterval(() => {
        if (voiceMeterRef.current?.analyser) {
          voiceMeterRef.current.speechSamples.push(sampleAudioFrame(voiceMeterRef.current.analyser));
        }
      }, 50);
    }

    rec.onresult = (event) => {
      const finals = [];
      const interims = [];
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const text = String(res[0]?.transcript || '').trim();
        if (!text) continue;
        if (res.isFinal) finals.push(text);
        else interims.push(text);
      }
      run.finalTranscript = finals.join(' ').replace(/\s+/g, ' ').trim();
      run.interim = interims.join(' ').replace(/\s+/g, ' ').trim();
      run.transcript = [run.finalTranscript, run.interim].filter(Boolean).join(' ').trim();
      run.transcriptReadyAt = performance.now();
      setInterimTranscript(run.transcript);
      if (!expectedText) setInput(run.transcript);
    };

    rec.onerror = (event) => {
      run.error = event.error || 'speech_recognition_error';
    };

    rec.onend = () => {
      if (run.finished) return;
      run.finished = true;
      const recognitionEndedAt = performance.now();
      setListening(false);
      recognitionRef.current = null;
      const speechLevels = stopVoiceMeter();

      const transcript = (run.finalTranscript || (run.error ? '' : run.transcript)).trim();
      setInterimTranscript('');
      if (!transcript) {
        setVoicePhase('waiting');
        const reason = run.error
          ? `Microphone transcription failed (${run.error}). Check microphone permission, network access, and browser speech support, then try again.`
          : 'No final transcript was received. Speak a complete sentence, wait briefly, and try again.';
        setMessages((previous) => [...previous, { role: 'safety', text: reason }]);
        if (expectedText) {
          setVoiceBenchmarkStatus('error');
          setVoiceBenchmarkError(reason);
        }
        return;
      }

      if (!expectedText) setInput(transcript);

      if (!expectedText && !autoSubmitVoice) {
        setVoicePhase('transcribing');
        return;
      }

      if (run.submitted || inFlightRef.current) return;
      run.submitted = true;

      if (expectedText) {
        setVoiceBenchmarkStatus('processing');
        setVoiceBenchmarkError('');
      }
      sendMessage(transcript, {
        runId: `voice-${Math.round(run.recognitionStartedAt)}`,
        expectedText,
        ambientNoise,
        fieldTest: run.fieldTest,
        speechLevels,
        recognitionStartedAt: run.recognitionStartedAt,
        transcriptReadyAt: run.transcriptReadyAt,
        recognitionEndedAt,
      });
    };

    recognitionRef.current = rec;
    setListening(true);
    setVoicePhase('listening');
    setInterimTranscript('');
    if (expectedText) setVoiceBenchmarkStatus('listening');
    try {
      rec.start();
    } catch (error) {
      setListening(false);
      recognitionRef.current = null;
      stopVoiceMeter();
      setVoiceBenchmarkStatus('error');
      setVoiceBenchmarkError(error.message || 'Could not start microphone recognition.');
    }
  }

  async function startVoiceBenchmark() {
    if (listening || loading) return;
    setVoiceBenchmarkError('');
    setVoiceBenchmarkResult(null);
    setVoiceBenchmarkStatus('calibrating');
    stopSpeaking();

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone level measurement requires a secure context and getUserMedia support.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('Web Audio is not supported in this browser.');
      }

      const audioContext = new AudioContextClass();
      await audioContext.resume();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      voiceMeterRef.current = { stream, audioContext, analyser, speechSamples: [], intervalId: null };

      const calibrationFrames = [];
      const calibrationEndsAt = performance.now() + 1500;
      while (performance.now() < calibrationEndsAt) {
        calibrationFrames.push(sampleAudioFrame(analyser));
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      }

      const ambientNoise = summarizeAudioLevels(calibrationFrames);
      if (!ambientNoise) throw new Error('Could not measure microphone input. Check the selected microphone.');

      startSpeechRecognition({ expectedText: voiceBenchmarkExpected, ambientNoise });
    } catch (error) {
      stopVoiceMeter();
      setVoiceBenchmarkStatus('error');
      setVoiceBenchmarkError(error.message || 'Could not start the voice benchmark.');
    }
  }

  async function startGeminiLiveBenchmark() {
    if (loading || listening || liveBenchmarkStatus === 'connecting' || liveBenchmarkStatus === 'listening' || liveBenchmarkStatus === 'processing') return;
    setLiveBenchmarkError('');
    setLiveBenchmarkResult(null);
    setLiveBenchmarkStatus('connecting');
    stopSpeaking();
    const fieldTest = getVoiceTestMetadata();

    const live = new GeminiLiveMicrophone({
      onStatus: (status) => {
        if (status === 'listening') setLiveBenchmarkStatus('listening');
        else if (status === 'error') setLiveBenchmarkStatus('error');
      },
      onTranscript: (transcript, liveMetrics) => {
        const clean = String(transcript || '').trim();
        live.stop();
        liveVoiceRef.current = null;
        if (!clean) {
          setLiveBenchmarkStatus('error');
          setLiveBenchmarkError('Gemini Live ended without a transcript. Try again.');
          return;
        }
        setLiveBenchmarkStatus('processing');
        sendMessage(clean, {
          mode: 'gemini_live',
          runId: `gemini-live-${Date.now()}`,
          expectedText: voiceBenchmarkExpected,
          fieldTest,
          liveMetrics,
          transcriptAt: performance.now(),
        });
      },
      onError: (message) => {
        setLiveBenchmarkStatus('error');
        setLiveBenchmarkError(message);
      },
    });
    liveVoiceRef.current = live;
    try {
      await live.start();
    } catch (error) {
      live.stop();
      liveVoiceRef.current = null;
      setLiveBenchmarkStatus('error');
      setLiveBenchmarkError(error.message || 'Could not start Gemini Live benchmark.');
    }
  }

  function getVoiceTestMetadata() {
    return {
      studyId: voiceTestStudyId.trim() || null,
      phraseId: voiceTestPhraseId.trim() || null,
      repeatNumber: Number(voiceTestRepeat) > 0 ? Number(voiceTestRepeat) : null,
      speakerPseudonym: voiceTestSpeaker.trim() || null,
      condition: voiceTestCondition,
      microphone: voiceTestMicrophone.trim() || null,
      approximateSpeakingDistanceCm: Number(voiceTestDistance) > 0 ? Number(voiceTestDistance) : null,
      browserUserAgent: navigator.userAgent,
      platform: navigator.platform || null,
      notes: voiceTestNotes.trim() || null,
    };
  }

  function exportVoiceBenchmark() {
    if (!voiceBenchmarkResult) return;
    const blob = new Blob([JSON.stringify(voiceBenchmarkResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `plantpulse-voice-benchmark-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function exportLiveBenchmark() {
    if (!liveBenchmarkResult) return;
    const blob = new Blob([JSON.stringify(liveBenchmarkResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `plantpulse-gemini-live-benchmark-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function sendMessage(textToSend, voiceRun = null) {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed || loading || inFlightRef.current) return;

    inFlightRef.current = true;
    setVoicePhase('understanding');
    stopSpeaking(); // Barge-in stops agent TTS immediately
    setInput('');
    setMessages((prev) => [...prev, { role: 'operator', text: trimmed }]);
    setLoading(true);
    const t0 = performance.now();
    const requestStartedAt = t0;

    try {
      const history = messages
        .filter((m) => m.role === 'operator' || m.role === 'agent')
        .slice(-6)
        .map((m) => ({
          role: m.role === 'operator' ? 'user' : 'model',
          parts: [{ text: m.text }],
        }));

      const res = await apiFetch('/api/agent/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          sessionContext: {
            confirmationId: pendingAction?.confirmationId || null,
            sources: activeSources,
            machineId: activeMachineId,
            history,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `PlantPulse request failed (HTTP ${res.status}).`);
      }
      if (typeof data.reply !== 'string' || !data.reply.trim()) {
        throw new Error('PlantPulse returned an empty response. Please retry your voice request.');
      }
      const responseReceivedAt = performance.now();
      setLatencyMs(Math.round(responseReceivedAt - t0));
      setLatencyBreakdown({
        ragMs: data.ragMs ?? null,
        geminiMs: data.geminiMs ?? null,
        serverMs: data.serverMs ?? null,
      });

      if (data.machineId) setActiveMachineId(data.machineId);
      if (data.sources) setActiveSources(data.sources);
      setPendingAction(data.pendingAction || null);

      if (data.safetyAlert) {
        setLastActionText(`SAFETY ESCALATION (${data.txnId})`);
      } else if (data.executedAction?.workOrder) {
        setLastActionText(`Created ${data.executedAction.workOrder.id} (${data.txnId})`);
      } else if (data.pendingAction) {
        setLastActionText('Work order pending approval');
      }

      setMessages((prev) => [
        ...prev,
        {
          role: data.safetyAlert ? 'safety' : 'agent',
          text: data.warning ? `${data.reply}\n\n⚠️ ${data.warning}` : data.reply,
          txnId: data.txnId,
          mode: data.mode,
        },
      ]);

      if (voiceRun?.mode === 'gemini_live') {
        setLiveBenchmarkResult({
          runId: voiceRun.runId,
          timestamp: new Date().toISOString(),
          fieldTest: voiceRun.fieldTest,
          recognizer: 'Gemini Live streaming transcription',
          language: speechLang,
          expectedText: voiceRun.expectedText,
          recognizedText: trimmed,
          wordErrorRate: calculateWordErrorRate(voiceRun.expectedText, trimmed),
          ...voiceRun.liveMetrics,
          transcriptToAgentResponseMs: Math.round(responseReceivedAt - voiceRun.transcriptAt),
          agentRequestMs: Math.round(responseReceivedAt - requestStartedAt),
          backendReportedMs: data.serverMs ?? null,
          firstAudioAfterAgentResponseMs: null,
          measurementNotes: {
            transcriptLatency: 'Measured from Gemini Live final transcript callback to browser receipt of the PlantPulse agent response.',
            audioLevel: 'Relative microphone PCM level in dBFS; not calibrated dBA.',
            firstAudio: 'Browser speechSynthesis onstart event; not acoustic loopback.',
            scope: 'Client-side prototype timing; requires repeated controlled runs and real factory-noise recordings before performance claims.',
          },
        });
        setLiveBenchmarkStatus('response_ready');
      } else if (voiceRun) {
        const recognitionToResponseMs = Math.round(responseReceivedAt - voiceRun.recognitionEndedAt);
        const result = {
          runId: voiceRun.runId,
          timestamp: new Date().toISOString(),
          fieldTest: voiceRun.fieldTest,
          language: speechLang,
          expectedText: voiceRun.expectedText || null,
          recognizedText: trimmed,
          wordErrorRate: voiceRun.expectedText ? calculateWordErrorRate(voiceRun.expectedText, trimmed) : null,
          recognitionSessionMs: Math.round(voiceRun.recognitionEndedAt - voiceRun.recognitionStartedAt),
          transcriptFinalizationMs: voiceRun.transcriptReadyAt
            ? Math.round(voiceRun.recognitionEndedAt - voiceRun.transcriptReadyAt)
            : null,
          agentRequestMs: Math.round(responseReceivedAt - requestStartedAt),
          recognitionEndToAgentResponseMs: recognitionToResponseMs,
          backendReportedMs: data.serverMs ?? null,
          ambientNoise: voiceRun.ambientNoise,
          speechLevel: voiceRun.speechLevels,
          firstAudioAfterRecognitionMs: null,
          firstAudioAfterAgentResponseMs: null,
          measurementNotes: {
            ambientNoise: 'Relative microphone level in dBFS; not calibrated dBA.',
            firstAudio: 'Browser speechSynthesis onstart event; not acoustic loopback.',
            recognitionSession: 'Includes operator speaking duration and browser recognition finalization.',
          },
        };
        setVoiceBenchmarkResult(result);
        if (voiceRun.expectedText) setVoiceBenchmarkStatus('response_ready');
      }

      speakText(data.reply, voiceRun ? {
        onStart: (audioStartedAt) => {
          if (voiceRun.mode === 'gemini_live') {
            setLiveBenchmarkResult((previous) => previous?.runId === voiceRun.runId
              ? { ...previous, firstAudioAfterAgentResponseMs: Math.round(audioStartedAt - responseReceivedAt) }
              : previous);
            setLiveBenchmarkStatus('complete');
          } else {
            setVoiceBenchmarkResult((previous) => previous?.runId === voiceRun.runId
              ? {
                  ...previous,
                  firstAudioAfterRecognitionMs: Math.round(audioStartedAt - voiceRun.recognitionEndedAt),
                  firstAudioAfterAgentResponseMs: Math.round(audioStartedAt - responseReceivedAt),
                }
              : previous);
            if (voiceRun.expectedText) setVoiceBenchmarkStatus('complete');
          }
        },
        onError: (error) => {
          if (voiceRun.mode === 'gemini_live') {
            setLiveBenchmarkStatus('response_ready');
            setLiveBenchmarkError(`Agent response received, but browser speech playback failed: ${error}`);
          } else if (voiceRun.expectedText) {
            setVoiceBenchmarkStatus('response_ready');
            setVoiceBenchmarkError(`Agent response received, but browser speech playback failed: ${error}`);
          }
        },
        onUnavailable: () => {
          if (voiceRun.mode === 'gemini_live') {
            setLiveBenchmarkStatus('response_ready');
            setLiveBenchmarkError('Agent response received. Turn on Voice On to measure first spoken response.');
          } else if (voiceRun.expectedText) {
            setVoiceBenchmarkStatus('response_ready');
            setVoiceBenchmarkError('Agent response received. Turn on Voice On to measure first spoken response.');
          }
        },
      } : {});
      await refreshState();
    } catch (err) {
      const message = err.message || 'Connection error reaching PlantPulse API.';
      if (voiceRun?.mode === 'gemini_live') {
        setLiveBenchmarkStatus('error');
        setLiveBenchmarkError(message);
      }
      if (voiceRun?.expectedText) {
        setVoiceBenchmarkStatus('error');
        setVoiceBenchmarkError(message);
      }
      setMessages((prev) => [...prev, { role: 'safety', text: message }]);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setVoicePhase('waiting');
    }
  }

  async function handleConfirmation(approved) {
    if (!pendingAction?.confirmationId || loading) return;
    setLoading(true);
    try {
      const res = await apiFetch('/api/agent/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationId: pendingAction.confirmationId, approved }),
      });
      const data = await res.json();
      setPendingAction(null);
      if (approved && data.workOrder && !data.duplicateDetected) {
        setLastActionText(`Created ${data.workOrder.id} (${data.txnId})`);
      } else {
        setLastActionText('Action cancelled by operator');
      }
      setMessages((prev) => [
        ...prev,
        { role: 'agent', text: data.reply, txnId: data.txnId },
      ]);
      speakText(data.reply);
      await refreshState();
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setVoicePhase('waiting');
    }
  }

  async function toggleLiveVoice() {
    if (liveVoiceRef.current) {
      liveVoiceRef.current.stop();
      liveVoiceRef.current = null;
      setListening(false);
      setLiveVoiceStatus('idle');
      return;
    }

    if (loading) return;
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }
    setListening(false);
    stopSpeaking();
    setLiveVoiceStatus('connecting');

    const live = new GeminiLiveMicrophone({
      onStatus: (status) => {
        setLiveVoiceStatus(status);
        setListening(status === 'listening');
      },
      onTranscript: (transcript) => {
        const clean = String(transcript || '').trim();
        if (!clean || liveVoiceRef.current !== live || inFlightRef.current) return;
        live.stop();
        liveVoiceRef.current = null;
        setListening(false);
        setLiveVoiceStatus('idle');
        setInput(clean);
        sendMessage(clean);
      },
      onError: (message) => {
        setLiveVoiceStatus('error');
        setMessages((previous) => [...previous, {
          role: 'safety',
          text: `Gemini Live voice unavailable: ${message}. Use the standard MIC button as a fallback.`,
        }]);
      },
    });
    liveVoiceRef.current = live;
    try {
      await live.start();
    } catch (error) {
      live.stop();
      liveVoiceRef.current = null;
      setListening(false);
      setLiveVoiceStatus('error');
      setMessages((previous) => [...previous, {
        role: 'safety',
        text: `Could not start Gemini Live: ${error.message || 'Unknown connection error'}. Use the standard MIC button as a fallback.`,
      }]);
    }
  }

  function toggleMic() {
    if (liveVoiceRef.current) {
      liveVoiceRef.current.stop();
      liveVoiceRef.current = null;
      setListening(false);
      setLiveVoiceStatus('idle');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    stopSpeaking(); // Barge-in support
    startSpeechRecognition();
  }

  async function handleResetDemo() {
    stopSpeaking();
    const res = await apiFetch('/api/reset', { method: 'POST' });
    const data = await res.json();
    setPlantState(data);
    setPendingAction(null);
    setActiveSources([]);
    setActiveMachineId('M-04');
    setLastActionText('Demo data reset');
    setMessages([
      {
        role: 'agent',
        text: 'Demo state reset. Ready for Machine 4 voice report in Hindi, Hinglish, or English.',
      },
    ]);
  }

  async function toggleWorkOrderStatus(wo) {
    const nextStatus = wo.status === 'completed' ? 'in_progress' : 'completed';
    await apiFetch(`/api/work-orders/${wo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    await refreshState();
  }

  async function acknowledgeHandover(handoverId) {
    setHandoverActionStatus((current) => ({ ...current, [handoverId]: 'saving' }));
    try {
      const res = await apiFetch(`/api/handovers/${handoverId}/acknowledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acknowledgedBy: 'Incoming Shift' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not acknowledge handover (HTTP ${res.status})`);
      await refreshState();
      setHandoverActionStatus((current) => ({ ...current, [handoverId]: 'done' }));
    } catch (err) {
      setHandoverActionStatus((current) => ({ ...current, [handoverId]: err.message || 'Acknowledgement failed' }));
    }
  }

  async function testGeminiKey() {
    setKeyStatus({ loading: true, message: 'Testing server key...' });
    try {
      const res = await apiFetch('/api/test-key', { method: 'POST' });
      const data = await res.json();
      setKeyStatus(data);
    } catch {
      setKeyStatus({ valid: false, message: 'Could not reach server.' });
    }
  }

  async function runValidation() {
    if (evalLoading) return;
    setEvalLoading(true);
    setEvalError('');
    try {
      const res = await apiFetch('/api/eval/run');
      if (!res.ok) throw new Error('Validation endpoint returned an error.');
      const data = await res.json();
      setEvalReport(data);
    } catch (error) {
      setEvalError(error.message || 'Could not run validation.');
    } finally {
      setEvalLoading(false);
    }
  }

  function exportHandoverReport() {
    if (!plantState) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            workOrders: plantState.workOrders,
            handovers: plantState.handovers,
            openIncidents: plantState.incidents.filter((i) => i.status !== 'resolved'),
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plantpulse-handover-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeMachine = plantState?.machines?.find((m) => m.id === activeMachineId) || plantState?.machines?.[3];

  function signOut() {
    window.google?.accounts?.id?.disableAutoSelect?.();
    liveVoiceRef.current?.stop();
    liveVoiceRef.current = null;
    setAuthToken('');
    setAuthUser(null);
    setPlantState(null);
    setPendingAction(null);
    setMessages([{ role: 'agent', text: 'You have signed out of PlantPulse.' }]);
  }

  return (
    <div className="app-shell">
      {/* Top Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">PP</div>
          <div>
            <div className="brand-title">PlantPulse</div>
            <div className="brand-sub">Machine support and shift handovers, by voice or text</div>
          </div>
        </div>

        <div className="topbar-meta">
          <span className="pill live">
            Selected machine: {activeMachine ? activeMachine.name : 'Machine 4'}
          </span>
          {latencyMs !== null && <span className="pill" title={latencyBreakdown ? `Procedure search: ${latencyBreakdown.ragMs}ms | AI response: ${latencyBreakdown.geminiMs}ms | Server: ${latencyBreakdown.serverMs}ms` : 'Measured response time for the latest request'}>
            Response time: {latencyMs} ms
          </span>}
          <span className={`pill ${plantState?.geminiConfigured ? 'live' : 'warn'}`}>
            {plantState?.geminiConfigured ? 'AI service configured' : 'Demo mode · saved procedures'}
          </span>
          <label className="theme-control" title="Choose appearance">
            <span className="sr-only">Appearance</span>
            <select className="theme-select" aria-label="Appearance" value={theme} onChange={(event) => setTheme(event.target.value)}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">System</option>
            </select>
          </label>
          {authUser && authToken ? (
            <>
              <span className="pill" title={authUser.email}>{authUser.name} · {authUser.role}</span>
              <button className="btn" onClick={signOut}>Admin sign out</button>
            </>
          ) : (
            <button className="btn" onClick={() => setShowAdminSignIn((value) => !value)}>
              <KeyRound size={15} /> Admin sign-in
            </button>
          )}
          <button className="btn" onClick={() => setVoiceOutput((v) => !v)} title="Toggle Voice Playback">
            {voiceOutput ? <Volume2 size={15} /> : <VolumeX size={15} />}
            {voiceOutput ? 'Voice On' : 'Muted'}
          </button>
          {authUser?.role === 'admin' && <>
            <button className="btn" onClick={testGeminiKey} title="Test server GEMINI_API_KEY">
              <KeyRound size={15} /> {keyStatus ? (keyStatus.valid ? 'Key Active' : 'Key Error') : 'Test Server Key'}
            </button>
            <button className="btn" onClick={handleResetDemo}>
              <RotateCcw size={15} /> Reset Demo
            </button>
          </>}
        </div>
      </header>

      {showAdminSignIn && !authUser && (
        <section className="panel" style={{ margin: '12px 24px', maxWidth: 420, marginLeft: 'auto' }}>
          <div className="panel-header">
            <strong>Administrator access</strong>
            <button className="btn" onClick={() => { setShowAdminSignIn(false); setAuthError(''); }}>Close</button>
          </div>
          <p className="muted">PlantPulse is available without an account. Sign in only if you administer this deployment.</p>
          {authConfig?.enabled
            ? <div ref={googleButtonRef} className="google-signin-button" />
            : <div className="auth-notice">Admin sign-in is not configured. Set GOOGLE_OAUTH_CLIENT_ID on Cloud Run.</div>}
          {authError && <div className="auth-error" role="alert">{authError}</div>}
        </section>
      )}

      {/* Demo introduction */}
      <section className="welcome-band" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR MACHINE SUPPORT ASSISTANT</div>
          <h1 id="welcome-title">Report a machine issue. <span>Know the next step.</span></h1>
          <p>Describe a machine problem in Hindi, Hinglish or English. PlantPulse checks the available approved maintenance instructions, explains a suggested next step and asks you before creating a work order.</p>
          <div className="welcome-actions">
            <button className="btn primary" onClick={() => { setActiveTab('live'); setInput('Machine 4 mein phir se abnormal vibration aa rahi hai.'); }}>
              Try a sample report <Mic size={15} />
            </button>
            <button className="btn welcome-secondary" onClick={() => setActiveTab('machines')}>
              Explore demo machines <Cpu size={15} />
            </button>
          </div>
        </div>
        <div className="welcome-aside">
          <div className="welcome-aside-label">HOW IT WORKS</div>
          <div className="workflow-step"><span>01</span><div><strong>Describe</strong><small>Speak or type the machine problem</small></div></div>
          <div className="workflow-step"><span>02</span><div><strong>Check</strong><small>Find relevant approved instructions</small></div></div>
          <div className="workflow-step"><span>03</span><div><strong>Review</strong><small>You approve before a work order is created</small></div></div>
        </div>
      </section>

      {/* Live plant snapshot */}
      <div className="context-card" style={{ marginTop: 14, marginBottom: 10 }}><strong>Demo workspace</strong><p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>The machines, statuses and work records below are sample data. They are not connected to live factory sensors or equipment.</p></div>
      <section className="kpi-strip" aria-label="Plant overview">
        <div className="kpi-card"><span>Machines in demo plant</span><strong>{plantState?.machines?.length ?? '—'}</strong><em>Registered sample machine records</em></div>
        <div className="kpi-card"><span>Open work orders</span><strong>{plantState?.workOrders?.filter((w) => !['completed', 'closed'].includes(String(w.status).toLowerCase())).length ?? '—'}</strong><em>Tasks not recorded as complete</em></div>
        <div className="kpi-card"><span>Shift handovers</span><strong>{plantState?.handovers?.length ?? '—'}</strong><em>Recorded sample shift briefings</em></div>
        <div className="kpi-card"><span>Potential time saved</span><strong>6<small> min</small></strong><em>Illustrative assumption · not measured</em></div>
      </section>

      {/* Workspace navigation */}
      <nav className="nav-tabs">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              className={`nav-tab ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
              aria-current={activeTab === t.id ? 'page' : undefined}
            >
              <span className="nav-tab-topline">
                <span className="tab-num">{t.num}</span>
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className="nav-tab-label">{t.label}</span>
              <span className="nav-tab-description">{({
                live: 'Speak or type a fault',
                machines: 'See the demo plant',
                workorders: 'Track maintenance tasks',
                handover: 'Pass work to the next shift',
                activity: 'Review recorded actions',
                validation: 'Check AI tests and CMMS',
              })[t.id]}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content */}
      <main className="main-content">
        {/* SCREEN 1: PLANTPULSE LIVE */}
        {activeTab === 'live' && (
          <div className="live-grid">
            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>Report a machine issue</strong>
                  <span className={`pill ${voicePhase === 'listening' ? 'live' : voicePhase === 'understanding' ? 'warn' : ''}`} style={{ fontSize: 11 }}>
                    {voicePhase === 'waiting' ? 'Ready' : voicePhase === 'listening' ? 'Listening' : voicePhase === 'transcribing' ? 'Preparing transcript' : voicePhase === 'understanding' ? 'Understanding request' : 'Preparing response'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: 'var(--text-muted)' }}>
                    <input
                      type="checkbox"
                      checked={autoSubmitVoice}
                      onChange={(e) => setAutoSubmitVoice(e.target.checked)}
                    />
                    Send recognised speech automatically
                  </label>
                  <select
                    id="speech-lang"
                    name="speechLang"
                    value={speechLang}
                    onChange={(e) => setSpeechLang(e.target.value)}
                    className="speech-language-select"
                  >
                    <option value="en-IN">Language: English (India) — default</option>
                    <option value="en-US">Language: English (US)</option>
                    <option value="hi-IN">Language: Hindi / Hinglish</option>
                  </select>
                </div>
              </div>

              <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55, margin: '0 0 12px' }}>Describe the machine problem by speaking or typing. PlantPulse identifies the machine and reported symptoms, looks for relevant approved maintenance instructions, and explains a suggested next step. It asks you to review and confirm before creating a maintenance task.
              <div className="context-card" style={{ marginTop: 10, marginBottom: 12 }}><strong>What happens after you report a problem?</strong><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 9 }}><div><div className="context-label">1 · Understand</div><p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>PlantPulse extracts the machine and symptoms. Correct anything it misunderstood.</p></div><div><div className="context-label">2 · Check</div><p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>It searches available approved procedures. Suggestions do not replace site safety rules.</p></div><div><div className="context-label">3 · Confirm</div><p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Review the proposed task and confirm only when the machine and issue are correct.</p></div></div></div></p>

              {(interimTranscript || voicePhase === 'transcribing') && (
                <div className="context-card" style={{ marginBottom: 10, padding: '8px 12px', borderColor: 'var(--accent-blue, #3b82f6)' }}>
                  <div className="context-label">
                    {voicePhase === 'transcribing' ? 'Review & Edit Recognized Sentence, then click Send' : 'Live Speech Capture'}
                  </div>
                  <div style={{ fontSize: 13 }}>{interimTranscript || input}</div>
                </div>
              )}

              <div className="chat-stream">
                {messages.map((m, idx) => (
                  <div key={idx} className={`msg-bubble ${m.role}`}>
                    <div className="msg-role">
                      {m.role === 'operator' ? 'Operator' : m.role === 'safety' ? 'Safety notice' : 'PlantPulse'}
                      {m.mode ? ` • ${m.mode}` : ''}
                      {m.txnId ? ` • ${m.txnId}` : ''}
                    </div>
                    <div>{m.text}</div>
                  </div>
                ))}
                {loading && <div className="msg-bubble agent">Checking maintenance instructions...</div>}
                <div ref={chatEndRef} />
              </div>

              {pendingAction && (
                <div className="confirm-box">
                  <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--status-warning-text)' }}>
                    Please review this maintenance task
                  </div>
                  <div style={{ fontSize: 13, marginBottom: 10 }}>
                    Create a maintenance task for <strong>{pendingAction.machineName}</strong>: &ldquo;{pendingAction.symptom}&rdquo; and notify the next shift?
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="btn success" onClick={() => handleConfirmation(true)}>
                      <CheckCircle2 size={15} /> Confirm &amp; Create
                    </button>
                    <button className="btn danger" onClick={() => handleConfirmation(false)}>
                      <XCircle size={15} /> Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="mic-deck">
                <div className="mic-row">
                  <div className="waveform">
                    {[14, 24, 18, 28, 16].map((h, i) => (
                      <div key={i} className="wave-bar" style={{ height: listening ? `${h + (i % 2) * 8}px` : '8px', opacity: listening ? 1 : 0.45 }} />
                    ))}
                  </div>
                  <button className={`mic-btn ${listening && liveVoiceStatus === 'idle' ? 'listening' : ''}`} onClick={toggleMic}>
                    {listening && liveVoiceStatus === 'idle' ? <MicOff size={20} /> : <Mic size={20} />}
                    <span>{listening && liveVoiceStatus === 'idle' ? 'Stop' : 'Mic'}</span>
                  </button>
                  <button
                    className={`btn ${liveVoiceStatus === 'listening' ? 'success' : 'primary'}`}
                    onClick={toggleLiveVoice}
                    disabled={loading || liveVoiceStatus === 'connecting'}
                    title="Stream microphone audio to Gemini Live; PlantPulse still handles SOPs and confirmations"
                  >
                    {liveVoiceStatus === 'listening' ? <MicOff size={15} /> : <Activity size={15} />}
                    {liveVoiceStatus === 'connecting' ? 'Connecting…' : liveVoiceStatus === 'listening' ? 'Stop live voice' : 'Live voice'}
                  </button>
                  <div className="waveform">
                    {[16, 28, 18, 24, 14].map((h, i) => (
                      <div key={i} className="wave-bar" style={{ height: listening ? `${h + (i % 2) * 8}px` : '8px', opacity: listening ? 1 : 0.45 }} />
                    ))}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 10 }}>
                  {liveVoiceStatus === 'listening'
                    ? 'Gemini Live streaming microphone audio · Hindi / Hinglish / English'
                    : liveVoiceStatus === 'connecting'
                      ? 'Opening a secure, short-lived Gemini Live session…'
                      : liveVoiceStatus === 'error'
                        ? 'Live voice unavailable · standard browser MIC remains available'
                        : 'Mic uses browser speech recognition. Live voice streams audio. You can also type your report below.'}
                </div>

                <form
                  className="input-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendMessage();
                  }}
                >
                  <input
                    id="operator-voice-input"
                    name="operatorInput"
                    className="text-input"
                    placeholder='Describe the problem (e.g. Machine 4 is vibrating unusually)'
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  <button className="btn primary" type="submit" disabled={loading}>
                    <Send size={15} /> Send
                  </button>
                </form>
              </div>

              <details className="context-card" style={{ marginTop: 12 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Try an example message</summary>
                <div className="demo-chips" style={{ marginTop: 10 }}>
                  {DEMO_PROMPTS.map((p, i) => (
                    <button key={i} className="chip" onClick={() => sendMessage(p.text)}>
                      <strong>{p.label}:</strong> {p.text}
                    </button>
                  ))}
                </div>
              </details>
            </div>

            {/* Right Column: Machine Context (Slide 6) */}
            <div className="panel">
              <div className="panel-header">
                <strong>Machine details</strong>
                <span className={`badge ${activeMachine?.status || 'operational'}`}>
                  {(activeMachine?.status || 'operational').replace('_', ' ')}
                </span>
              </div>

              <div className="context-card">
                <div className="context-label">Choose a machine</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  {plantState?.machines?.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="chip"
                      style={{
                        borderColor: m.id === activeMachineId ? '#3b82f6' : undefined,
                        background: m.id === activeMachineId ? '#1d4ed8' : undefined,
                        color: m.id === activeMachineId ? '#fff' : undefined,
                        fontSize: 11,
                        padding: '4px 8px',
                      }}
                      onClick={() => setActiveMachineId(m.id)}
                    >
                      <strong>{m.id}</strong> {m.fullName}
                    </button>
                  ))}
                </div>
                <div className="context-label">Selected machine</div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{activeMachine?.name} — {activeMachine?.fullName}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{activeMachine?.line} • {activeMachine?.team}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>{activeMachine?.specs}</div>
              </div>

              <div className="context-card">
                <div className="context-label">Maintenance instructions used</div>
                {activeSources.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No instructions shown yet. Describe a machine problem to see relevant approved procedures here.</div>
                ) : (
                  <ul style={{ paddingLeft: 16, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {activeSources.map((s, i) => (
                      <li key={i}>
                        <strong>{s.id}</strong> ({s.section}) — {s.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="context-card">
                <div className="context-label">Last Action</div>
                <div style={{ fontSize: 13 }}>{lastActionText}</div>
              </div>

              <div className="context-card" style={{ borderColor: 'rgba(239, 68, 68, 0.35)' }}>
                <div className="context-label" style={{ color: 'var(--status-danger-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={14} /> Safety protections
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  • You confirm before a maintenance task is created<br />
                  • PlantPulse uses approved maintenance instructions<br />
                  • Lockout/Tagout safety steps are never bypassed
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 2: PLANT OVERVIEW */}
        {activeTab === 'machines' && (
          <div>
            <div style={{ marginBottom: 20 }}>
              <h2 style={{ marginBottom: 6 }}>Plant Overview</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.5 }}>
                Explore registered machines, review their demo health status, and find approved maintenance procedures.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
                {[
                  { label: 'Operational', count: plantState?.machines?.filter((m) => m.status === 'operational').length || 0, color: 'var(--status-success-text)' },
                  { label: 'Needs attention', count: plantState?.machines?.filter((m) => m.status === 'warning').length || 0, color: 'var(--status-warning-text)' },
                  { label: 'Maintenance scheduled', count: plantState?.machines?.filter((m) => m.status === 'maintenance_scheduled').length || 0, color: 'var(--status-info-text)' },
                ].map((item) => (
                  <div key={item.label} className="panel" style={{ padding: '12px 16px', minWidth: 150, flex: '1 1 150px' }}>
                    <div style={{ fontSize: 24, fontWeight: 750, color: item.color }}>{item.count}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.label}</div>
                  </div>
                ))}
              </div>
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 10 }}>
                Demo plant data · Statuses are sample records, not live sensor readings or automatic safety clearances.<br />Operational = no issue is flagged in this sample record · Needs attention = inspect the reported concern · Maintenance scheduled = planned service is recorded. Always follow site procedures and verify the machine locally.
              </p>
            </div>

            <div className="panel" style={{ marginBottom: 20 }}>
              <div className="panel-header">
                <div>
                  <h3 style={{ marginBottom: 3 }}>Your machines</h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Select a machine to see its specifications and maintenance history.</p>
                </div>
                <span className="pill">{plantState?.machines?.length || 0} registered</span>
              </div>
              {plantState?.machines?.length ? (
                <div className="grid-cards">
                  {plantState.machines.map((m) => {
                    const selected = selectedMachineId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className="panel"
                        aria-pressed={selected}
                        onClick={() => setSelectedMachineId(m.id)}
                        style={{
                          textAlign: 'left',
                          color: 'var(--text)',
                          cursor: 'pointer',
                          border: selected ? '1px solid var(--blue-bright)' : '1px solid var(--border)',
                          background: selected ? 'var(--bg-card)' : 'var(--bg-panel)',
                          boxShadow: selected ? '0 0 0 2px rgba(59,130,246,.14)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                          <strong>{m.name}</strong>
                          <span className={`badge ${m.status}`}>{m.status.replaceAll('_', ' ')}</span>
                        </div>
                        <div style={{ fontSize: 15, fontWeight: 650, marginBottom: 5 }}>{m.fullName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.line}</div>
                        <div style={{ fontSize: 12, color: 'var(--blue-bright)', marginTop: 12 }}>{selected ? 'Currently selected' : 'View machine details →'}</div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Machine information is loading. Please try again in a moment.</p>
              )}
            </div>

            {(() => {
              const machine = plantState?.machines?.find((m) => m.id === selectedMachineId);
              if (!machine) return null;
              const incidents = (plantState?.incidents || []).filter((item) => item.machineId === machine.id);
              const workOrders = (plantState?.workOrders || []).filter((item) => item.machineId === machine.id);
              return (
                <div className="panel" style={{ marginBottom: 20 }}>
                  <div className="panel-header">
                    <div>
                      <h3>{machine.name} · {machine.fullName}</h3>
                      <p style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 4 }}>{machine.line} · {machine.team}</p>
                    </div>
                    <span className={`badge ${machine.status}`}>{machine.status.replaceAll('_', ' ')}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <strong style={{ fontSize: 12 }}>Machine specifications</strong>
                      <p style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6 }}>{machine.specs}</p>
                    </div>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <strong style={{ fontSize: 12 }}>Last recorded inspection</strong>
                      <p style={{ fontSize: 13, marginTop: 6 }}>{machine.lastInspected ? new Date(machine.lastInspected).toLocaleString() : 'Not recorded'}</p>
                      <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>Sample maintenance record, not a live inspection.</p>
                    </div>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <strong style={{ fontSize: 12 }}>Maintenance history</strong>
                      <p style={{ fontSize: 13, marginTop: 6 }}>{incidents.length} incident{incidents.length === 1 ? '' : 's'} · {workOrders.length} work order{workOrders.length === 1 ? '' : 's'}</p>
                      {[...incidents.slice(0, 2).map((item) => item.symptom), ...workOrders.slice(0, 2).map((item) => item.title)].map((label, index) => (
                        <p key={index} style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>{label}</p>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ marginBottom: 3 }}>Maintenance procedures</h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Approved instructions for inspections, troubleshooting and safety.</p>
                </div>
                <input
                  className="text-input"
                  aria-label="Search maintenance procedures"
                  style={{ maxWidth: 320 }}
                  placeholder="Search e.g. compressor, vibration, LOTO"
                  value={sopFilter}
                  onChange={(e) => setSopFilter(e.target.value)}
                />
              </div>
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 12 }}>
                SOP means Standard Operating Procedure — a documented, approved way to perform a task safely.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {plantState?.sops?.filter((s) => !sopFilter || JSON.stringify(s).toLowerCase().includes(sopFilter.toLowerCase())).map((sop) => (
                  <div key={sop.id} className="context-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                      <strong>{sop.id} — {sop.title}</strong>
                      <span className="pill">{sop.section}</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{sop.content}</div>
                  </div>
                ))}
                {!plantState?.sops?.length && <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Approved maintenance procedures are loading.</p>}
                {plantState?.sops?.length > 0 && !plantState.sops.some((s) => !sopFilter || JSON.stringify(s).toLowerCase().includes(sopFilter.toLowerCase())) && (
                  <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No procedures match “{sopFilter}”. Try a machine name or fault type.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 3: WORK ORDERS */}
        {activeTab === 'workorders' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>Work Orders</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5, lineHeight: 1.5 }}>
                    Tasks created to inspect, repair or maintain a machine. Each task shows who is responsible and whether the work is finished.
                  </p>
                </div>
                <span className="pill">{plantState?.workOrders?.length || 0} total</span>
              </div>
              <div className="context-card" style={{ marginBottom: 14 }}>
                <strong>Incident vs. work order</strong>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, marginTop: 5 }}>
                  An incident is a reported machine problem. A work order is the follow-up task assigned to a team to investigate or fix it. One incident may lead to one or more work orders.<br /><br /><strong>How to read a work order:</strong> Priority indicates urgency, not permission to skip safety steps. The responsible team owns the follow-up. The procedure reference points to guidance to consult. “In progress” means the task is tracked as underway; “completed” is a recorded status and does not independently verify the physical repair.
                </p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {plantState?.workOrders?.map((wo) => (
                  <div key={wo.id} className="context-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>{wo.title}</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{wo.id} · {wo.machineName || wo.machineId}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span className={`badge ${wo.priority === 'high' ? 'critical' : 'warning'}`}>{String(wo.priority || 'normal').replaceAll('_', ' ')} priority</span>
                        <span className={`badge ${wo.status}`}>{String(wo.status || 'unknown').replaceAll('_', ' ')}</span>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 12 }}>
                      <div>
                        <div className="context-label">Responsible team</div>
                        <div style={{ fontSize: 13 }}>{wo.assignedTeam || 'Not assigned'}</div>
                      </div>
                      <div>
                        <div className="context-label">Procedure to follow</div>
                        <div style={{ fontSize: 13 }}>{wo.sopRef || 'Not specified'}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                      <details style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        <summary style={{ cursor: 'pointer' }}>Technical references</summary>
                        <div style={{ marginTop: 5 }}>Transaction ID: <code>{wo.txnId || 'Not available'}</code></div>
                        <div>Procedure reference: <code>{wo.sopRef || 'Not available'}</code></div>
                      </details>
                      <button className="btn" onClick={() => toggleWorkOrderStatus(wo)} disabled={authUser?.role !== 'admin'}>
                        {wo.status === 'completed' ? 'Reopen task' : 'Mark task done'}
                      </button>
                    </div>
                    {authUser?.role !== 'admin' && (
                      <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 7 }}>Status changes are restricted to an administrator in this prototype.</p>
                    )}
                  </div>
                ))}
                {(!plantState?.workOrders || plantState.workOrders.length === 0) && (
                  <div className="context-card">
                    <strong>No work orders yet</strong>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5 }}>When PlantPulse creates a maintenance task, it will appear here with its machine, assigned team and status.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 4: SHIFT HANDOVER */}
        {activeTab === 'handover' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h2 style={{ marginBottom: 6 }}>Shift Handover</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.5 }}>
                A structured briefing for the incoming shift: the previous shift's observations, unresolved machine issues, follow-up tasks and the team responsible. Use it to continue work without losing important context.
              </p>
            </div>

            <div className="context-card" style={{ marginBottom: 12 }}><strong>What does “acknowledge” mean?</strong><p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55, marginTop: 5 }}>Acknowledging confirms that the incoming shift has received the briefing. It does not mean the issue is fixed, the work order is complete or the machine is safe to operate.</p></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <div className="context-card" style={{ marginBottom: 0 }}>
                <div className="context-label">Needs acknowledgement</div>
                <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>{(plantState?.handovers || []).filter((ho) => !ho.acknowledgedBy).length}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Updates not yet received</div>
              </div>
              <div className="context-card" style={{ marginBottom: 0 }}>
                <div className="context-label">Open machine issues</div>
                <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>{(plantState?.incidents || []).filter((inc) => inc.status !== 'resolved').length}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Faults still being tracked</div>
              </div>
              <div className="context-card" style={{ marginBottom: 0 }}>
                <div className="context-label">Work still in progress</div>
                <div style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>{(plantState?.workOrders || []).filter((wo) => !['completed', 'closed'].includes(String(wo.status).toLowerCase())).length}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Tasks not marked complete</div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3>Updates from the previous shift</h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Read what happened, check the linked task and acknowledge only after your shift has received and understood the update.</p>
                </div>
                <button className="btn" onClick={exportHandoverReport}>Export report</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {plantState?.handovers?.map((ho) => {
                  const relatedOrders = (plantState?.workOrders || []).filter((wo) => wo.machineId === ho.machineId && !['completed', 'closed'].includes(String(wo.status).toLowerCase()));
                  const actionStatus = handoverActionStatus[ho.id];
                  return (
                    <div key={ho.id} className="context-card" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <strong>{ho.machineName || ho.machineId}</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{ho.fromShift} → {ho.toShift} · {new Date(ho.timestamp).toLocaleString()}</div>
                        </div>
                        {ho.acknowledgedBy ? <span className="badge operational">Received</span> : <span className="badge warning">Awaiting receipt</span>}
                      </div>

                      <div style={{ marginTop: 12 }}>
                        <div className="context-label">What happened</div>
                        <p style={{ fontSize: 14, lineHeight: 1.55, marginTop: 4 }}>{ho.summary}</p>
                      </div>

                      <div style={{ background: 'var(--bg-inset)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, marginTop: 10 }}>
                        <div className="context-label">What still needs doing</div>
                        {relatedOrders.length ? relatedOrders.map((wo) => (
                          <div key={wo.id} style={{ fontSize: 13, lineHeight: 1.5, marginTop: 5 }}>
                            <strong>{wo.title}</strong>
                            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{wo.id} · {wo.assignedTeam || 'No team assigned'} · {String(wo.status).replaceAll('_', ' ')}</div>
                          </div>
                        )) : <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 5 }}>No unfinished work order is linked to this machine in the current records.</p>}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                        {ho.acknowledgedBy ? (
                          <span style={{ fontSize: 12, color: 'var(--status-success-text)' }}>Received by {ho.acknowledgedBy}{ho.acknowledgedAt ? ` · ${new Date(ho.acknowledgedAt).toLocaleString()}` : ''}</span>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            {typeof actionStatus === 'string' && actionStatus !== 'saving' && actionStatus !== 'done' && <span role="alert" style={{ color: 'var(--status-danger-text)', fontSize: 12 }}>{actionStatus}</span>}
                            <button className="btn primary" disabled={actionStatus === 'saving'} onClick={() => acknowledgeHandover(ho.id)}>
                              {actionStatus === 'saving' ? 'Saving…' : 'Acknowledge this update'}
                            </button>
                          </div>
                        )}
                        <details style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          <summary style={{ cursor: 'pointer' }}>Technical reference</summary>
                          <code>{ho.id} · {ho.txnId || 'No transaction ID'}</code>
                        </details>
                      </div>
                      {actionStatus === 'done' && !ho.acknowledgedBy && <p style={{ color: 'var(--status-success-text)', fontSize: 12, marginTop: 8 }}>Acknowledgement saved. Refreshing the update…</p>}
                    </div>
                  );
                })}
                {!plantState?.handovers?.length && (
                  <div className="context-card">
                    <strong>No shift updates yet</strong>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5 }}>When an outgoing shift records an update, it will appear here with the machine issue and any unfinished work.</p>
                  </div>
                )}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3>Machine issues still open</h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Reported faults that have not been marked as resolved.</p>
                </div>
                <span className="pill">{(plantState?.incidents || []).filter((inc) => inc.status !== 'resolved').length} open</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(plantState?.incidents || []).filter((inc) => inc.status !== 'resolved').map((inc) => (
                  <div key={inc.id} className="context-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{inc.id} · {inc.machineName}</strong>
                      <span className={`badge ${inc.status}`}>{String(inc.status).replaceAll('_', ' ')}</span>
                    </div>
                    <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 5 }}>{inc.symptom}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Reported by {inc.reportedBy}</div>
                  </div>
                ))}
                {!(plantState?.incidents || []).some((inc) => inc.status !== 'resolved') && <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No open machine issues in the current records.</p>}
              </div>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: 11 }}>Demo handover records. Acknowledging means your shift has received the update; it does not resolve a fault or mean the machine is safe to return to normal use.</p>
          </div>
        )}

        {/* SCREEN 5: ACTIVITY HISTORY */}
        {activeTab === 'activity' && (() => {
          const events = plantState?.auditLog || [];
          const getCategory = (act) => {
            if (act.type === 'safety' || act.type === 'guardrail') return 'safety';
            if (act.type === 'write') return 'maintenance';
            return 'system';
          };
          const categoryLabel = (category) => category === 'safety'
            ? 'Safety'
            : category === 'maintenance'
              ? 'Maintenance'
              : 'AI & system';
          const visibleEvents = events.filter((act) => activityFilter === 'all' || getCategory(act) === activityFilter);
          const eventTitle = (act) => {
            if (act.type === 'safety') return 'Safety concern identified';
            if (act.type === 'guardrail') return 'Action paused for a safety check';
            if (act.type === 'write') return 'Maintenance record updated';
            if (act.type === 'system' && /initializ|runtime|startup/i.test(String(act.action || ''))) return 'PlantPulse started';
            if (act.type === 'system') return 'System update';
            return String(act.action || 'PlantPulse checked a request').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
          };
          const eventMeaning = (act) => {
            if (act.type === 'safety') return 'PlantPulse detected a possible safety risk. Review the details before anyone proceeds with the task.';
            if (act.type === 'guardrail') return 'PlantPulse held back an action because a safety rule, missing detail or confirmation requirement needs attention.';
            if (act.type === 'write') return 'A maintenance record was created or changed. Check the linked work order for its current status.';
            if (act.type === 'system' && /initializ|runtime|startup/i.test(String(act.action || ''))) return 'The demo environment loaded its sample machines, procedures and shift information. This is a system-start event, not a maintenance action.';
            if (act.type === 'system') return 'PlantPulse recorded a system-level event.';
            return 'PlantPulse processed a machine report or checked information to prepare its response.';
          };
          const eventAction = (act) => {
            if (act.type === 'safety') return 'Safety review needed';
            if (act.type === 'guardrail') return 'No maintenance action was carried out';
            if (act.type === 'write') return 'A maintenance record was changed';
            if (act.type === 'system' && /initializ|runtime|startup/i.test(String(act.action || ''))) return 'Demo data loaded';
            return 'Information processed; see event details';
          };
          const counts = {
            all: events.length,
            maintenance: events.filter((act) => getCategory(act) === 'maintenance').length,
            safety: events.filter((act) => getCategory(act) === 'safety').length,
            system: events.filter((act) => getCategory(act) === 'system').length,
          };
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Activity History</h2>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5, lineHeight: 1.55 }}>
                      A traceable record of what PlantPulse processed, which safety concerns it raised and which maintenance records changed. Use it to understand the system's actions—not as proof that a machine was physically inspected or repaired.
                    </p>
                  </div>
                  <span className="pill">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
                </div>
                <div className="context-card" style={{ marginTop: 12, marginBottom: 12 }}><strong>How to use this history</strong><p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55, marginTop: 5 }}>AI &amp; system events show processing or startup activity. Safety events show when a concern was raised or an action was held. Maintenance events show a record change. A recorded event is not, by itself, proof that anyone completed work on the physical machine.</p></div>

                <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', marginBottom: 14 }}>
                  <div className="context-card">
                    <div className="context-label">All events</div>
                    <div style={{ fontSize: 25, fontWeight: 800 }}>{counts.all}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Everything recorded</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">Maintenance changes</div>
                    <div style={{ fontSize: 25, fontWeight: 800 }}>{counts.maintenance}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Records created or changed</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">Safety checks</div>
                    <div style={{ fontSize: 25, fontWeight: 800 }}>{counts.safety}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Warnings or actions held</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">AI & system events</div>
                    <div style={{ fontSize: 25, fontWeight: 800 }}>{counts.system}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Processing and system updates</div>
                  </div>
                </div>

                <div style={{ marginBottom: 12 }}>
                  <strong style={{ fontSize: 13 }}>Show</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {[
                      ['all', 'All activity'],
                      ['maintenance', 'Maintenance'],
                      ['safety', 'Safety'],
                      ['system', 'AI & system'],
                    ].map(([value, label]) => (
                      <button key={value} className={activityFilter === value ? 'btn primary' : 'btn'} onClick={() => setActivityFilter(value)}>
                        {label} ({counts[value]})
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {visibleEvents.map((act) => {
                    const category = getCategory(act);
                    const kind = categoryLabel(category);
                    const badgeClass = category === 'safety' ? 'warning' : category === 'maintenance' ? 'operational' : 'in_progress';
                    const timestamp = act.timestamp ? new Date(act.timestamp) : null;
                    return (
                      <article key={act.id} className="context-card" style={{ marginBottom: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 7 }}>
                              <span className={`badge ${badgeClass}`}>{kind}</span>
                              <strong>{eventTitle(act)}</strong>
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>WHAT HAPPENED</div>
                            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{act.detail || 'No additional description was recorded.'}</p>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginTop: 10, marginBottom: 4 }}>WHY IT MATTERS</div>
                            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{eventMeaning(act)}</p>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginTop: 10, marginBottom: 4 }}>RESULT</div>
                            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{eventAction(act)}</p>
                            {act.sources?.length > 0 && (
                              <details style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 9 }}>
                                <summary style={{ cursor: 'pointer' }}>View procedures and reference material</summary>
                                <div style={{ marginTop: 5 }}>{act.sources.join(', ')}</div>
                              </details>
                            )}
                          </div>
                          <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-muted)', minWidth: 145 }}>
                            <div>{timestamp && !Number.isNaN(timestamp.getTime()) ? timestamp.toLocaleString() : 'Time not recorded'}</div>
                            <details style={{ marginTop: 7, textAlign: 'right' }}>
                              <summary style={{ cursor: 'pointer' }}>Technical details</summary>
                              <div style={{ marginTop: 5, overflowWrap: 'anywhere' }}>
                                <div>Event: {act.id || '—'}</div>
                                <div>Action: {act.action || '—'}</div>
                                <code style={{ fontSize: 11 }}>{act.txnId || 'No transaction ID'}</code>
                              </div>
                            </details>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  {visibleEvents.length === 0 && (
                    <div className="context-card">
                      <strong>{events.length ? 'No events in this category yet' : 'No activity recorded yet'}</strong>
                      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5 }}>
                        {events.length
                          ? 'Choose another filter to see the activity that has been recorded.'
                          : 'When you report a machine issue, ask PlantPulse to check a procedure, raise a safety concern or create a work order, the event will appear here.'}
                      </p>
                    </div>
                  )}
                </div>
                <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 12 }}>
                  This is a record of events captured by the prototype, not a live machine-sensor feed. A maintenance event means a record changed; it does not by itself mean the repair is complete.
                </p>
              </div>
            </div>
          );
        })()}

        {/* SCREEN 6: VALIDATION & CMMS */}
        {activeTab === 'validation' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

            <section className="panel validation-welcome" aria-labelledby="validation-welcome-title">
              <div className="quality-eyebrow">VALIDATION &amp; MAINTENANCE CONNECTION</div>
              <h2 id="validation-welcome-title">Check PlantPulse and track maintenance transfers</h2>
              <p className="validation-welcome-copy">
                This page has two jobs: check how reliably the AI handles maintenance questions, and see whether confirmed work orders reach MaintainX. You do not need to run tests to report a machine issue.
              </p>
              <div className="validation-path">
                <a href="#cmms-connection">
                  <span className="validation-step">1</span>
                  <span><strong>Maintenance connection</strong><small>See transfer results and open the linked MaintainX work order</small></span>
                </a>
                <a href="#ai-quality-checks">
                  <span className="validation-step">2</span>
                  <span><strong>AI quality checks</strong><small>Run built-in tests for procedures, safety examples and handovers</small></span>
                </a>
                <a href="#advanced-voice-tests">
                  <span className="validation-step">3</span>
                  <span><strong>Advanced voice tests</strong><small>Optional microphone and Gemini Live experiments</small></span>
                </a>
              </div>
              <p className="validation-demo-note">
                <strong>Prototype note:</strong> Sample plant records and demo CMMS entries are not live factory sensor readings. A transfer is confirmed only when an individual work order shows that the receiving system accepted it.
              </p>
            </section>

            <div className="panel" id="cmms-connection">
              <div className="panel-header">
                <div>
                  <h2>CMMS connection</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 5, lineHeight: 1.5 }}>
                    A CMMS (Computerized Maintenance Management System) is software used to track maintenance work. This section shows whether PlantPulse work orders are accepted by the plant’s maintenance system, such as MaintainX. A successful transfer confirms receipt by that system—not that a technician completed the repair.
                  </p>
                  <a
                    className="btn primary"
                    href="https://app.getmaintainx.com/workorders/132594382"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open the linked MaintainX work order 132594382 in a new tab"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginTop: 12, textDecoration: 'none' }}
                  >
                    Open linked MaintainX work order ↗
                  </a>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>
                    Opens one specific MaintainX work order, not the full MaintainX dashboard.
                  </div>
                </div>
                <span className={`pill ${cmmsConfig.verification === 'verified' ? 'live' : 'warn'}`}>
                  {cmmsConfig.mode === 'sandbox'
                    ? 'Demo mode · not an external system'
                    : cmmsConfig.mode === 'maintainx_rest'
                      ? 'MaintainX configured · verify on transfer'
                      : cmmsConfig.mode === 'maintainx_not_configured'
                        ? 'MaintainX selected · setup incomplete'
                        : cmmsConfig.mode === 'external_webhook'
                          ? 'External system configured · verify on transfer'
                          : 'No maintenance system configured'}
                </span>
              </div>

              <div className="context-card">
                <strong>What this means</strong>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55, marginTop: 6 }}>
                  {cmmsConfig.description || 'PlantPulse has not confirmed a connection to an external maintenance system.'}
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginTop: 12 }}>
                  <div>
                    <div className="context-label">Selected system</div>
                    <strong style={{ fontSize: 14 }}>{cmmsConfig.provider === 'maintainx' ? 'MaintainX' : cmmsConfig.mode === 'sandbox' ? 'PlantPulse demo sandbox' : cmmsConfig.mode === 'external_webhook' ? 'External CMMS / webhook' : 'Not configured'}</strong>
                  </div>
                  <div>
                    <div className="context-label">Setup</div>
                    <strong style={{ fontSize: 14 }}>{cmmsConfig.mode === 'sandbox' ? 'Demo environment' : cmmsConfig.mode === 'maintainx_rest' ? 'MaintainX selected' : cmmsConfig.mode === 'maintainx_not_configured' ? 'MaintainX needs setup' : cmmsConfig.mode === 'external_webhook' ? 'External system selected' : 'Not configured'}</strong>
                  </div>
                  <div>
                    <div className="context-label">Verification</div>
                    <strong style={{ fontSize: 14 }}>{cmmsConfig.verification === 'local_sandbox' ? 'Local demo only' : cmmsConfig.verification === 'not_verified' ? 'Not yet verified by a successful transfer' : cmmsConfig.verification === 'not_configured' ? 'Setup required' : 'Disabled'}</strong>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 14 }}>
                <strong>Were maintenance tasks received?</strong>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, marginBottom: 10 }}>
                  PlantPulse sends a task after you confirm it in Report Issue. This page shows whether the receiving system accepted it; it does not send it again.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(plantState?.workOrders || []).map((workOrder) => {
                    const sync = workOrder.cmmsSync;
                    const accepted = Boolean(sync?.synced);
                    const transferLabel = !sync ? 'No transfer recorded yet' : accepted ? 'Accepted by maintenance system' : 'Not accepted · review result';
                    return (
                      <div key={workOrder.id} className="context-card" style={{ marginBottom: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <strong>{workOrder.id} · {workOrder.machineName || workOrder.machineId}</strong>
                            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{workOrder.title}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Assigned to {workOrder.assignedTeam || 'Team not assigned'} · Status: {String(workOrder.status || 'unknown').replaceAll('_', ' ')}</div>
                          </div>
                          <span className={`badge ${accepted ? 'operational' : 'warning'}`}>{transferLabel}</span>
                        </div>
                        {sync && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.5 }}>
                            {sync.message || sync.error || (accepted ? 'The receiving system accepted this work order.' : 'The receiving system has not confirmed acceptance.')}
                            {sync.externalId ? <div>Receiving-system reference: <strong>{sync.externalId}</strong></div> : null}
                            {sync.statusCode ? <div>Response code: {sync.statusCode}</div> : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {(!plantState?.workOrders || plantState.workOrders.length === 0) && (
                    <div className="context-card">
                      <strong>No work orders to show yet</strong>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 5 }}>When a work order is created in PlantPulse Live, its transfer result will appear here.</p>
                    </div>
                  )}
                </div>
              </div>

              {plantState?.cmmsRecords?.length > 0 && (
                <details style={{ marginTop: 14 }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>View demo-system records ({plantState.cmmsRecords.length})</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                    {plantState.cmmsRecords.map((record) => (
                      <div key={record.externalId} className="context-card" style={{ marginBottom: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                          <strong>{record.externalId}</strong>
                          <span className="pill live">Accepted in demo</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                          PlantPulse work order {record.sourceWorkOrderId} · {record.assetCode} · {record.assignedTeam}
                        </div>
                        <div style={{ fontSize: 13, marginTop: 5 }}>{record.summary}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 5 }}>
                          Created {new Date(record.createdAt).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 14, lineHeight: 1.5 }}>
                A configured API key or address does not guarantee a successful connection. Look for “Accepted by maintenance system” on an individual work order before treating the transfer as complete. Demo sandbox records stay inside this prototype and are not sent to a factory system.
              </p>
            </div>

            <div className="panel quality-panel" id="ai-quality-checks">
              <div className="quality-heading">
                <div>
                  <span className="quality-eyebrow">SYSTEM CHECKS</span>
                  <h2>AI quality checks</h2>
                  <p>Run a repeatable set of built-in examples to see whether PlantPulse finds the expected maintenance instructions, handles safety-sensitive questions carefully and keeps key details in shift handovers.</p>
                </div>
                <span className={`quality-status ${evalLoading ? 'is-running' : evalReport ? 'is-complete' : 'is-idle'}`}>
                  {evalLoading ? 'Running checks' : evalReport ? 'Results available' : 'Not run yet'}
                </span>
              </div>

              <div className="quality-action-row">
                <div>
                  <strong>Built-in test set</strong>
                  <p>Tests 100 built-in questions and reviews the handover records currently stored in this demo. It does not test live factory equipment.</p>
                </div>
                <button
                  className="btn primary quality-run-btn"
                  onClick={runValidation}
                  disabled={evalLoading}
                  aria-busy={evalLoading}
                >
                  <FlaskConical size={16} />
                  {evalLoading ? 'Running checks…' : evalReport ? 'Run checks again' : 'Run quality checks'}
                </button>
              </div>

              <details className="quality-help">
                <summary>What do these checks measure?</summary>
                <div className="quality-help-content">
                  <p><strong>Procedure finding:</strong> whether the expected maintenance procedure appears first or in the first three search results.</p>
                  <p><strong>Safety examples:</strong> whether test cases that need caution are correctly held back.</p>
                  <p><strong>Shift handovers:</strong> whether required details and open issue references are present. An acknowledgement confirms receipt, not task completion.</p>
                  <p><strong>Search time:</strong> text retrieval only; it is not the full voice-to-response time.</p>
                </div>
              </details>

              {evalError && <div className="context-card" role="alert" style={{ borderColor: '#dc2626', color: 'var(--status-danger-text)' }}>{evalError}</div>}
              {!evalReport ? (
                <div className="quality-empty-state">
                  <FlaskConical size={22} aria-hidden="true" />
                  <div>
                    <strong>{evalLoading ? 'Checking PlantPulse…' : 'No results yet'}</strong>
                    <p>{evalLoading ? 'The built-in checks are running. Keep this page open.' : 'Choose “Run quality checks” to review the built-in test results. This is an optional system check, not part of the normal machine-issue reporting process.'}</p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', marginBottom: 16 }}>
                    <div className="context-card">
                      <div className="context-label">Correct procedure ranked first</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{evalReport.sopRetrieval.top1AccuracyPct}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{evalReport.sopRetrieval.top1Passed}/{evalReport.sopRetrieval.total} test questions where the expected procedure was first</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Correct procedure in top 3</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{evalReport.sopRetrieval.recallAt3Pct}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{evalReport.sopRetrieval.recallAt3Passed}/{evalReport.sopRetrieval.total} test questions where the expected procedure appeared in the first three</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Procedure ranking score</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{evalReport.sopRetrieval.meanReciprocalRank}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Higher is better · 1.0 means the right procedure ranked first</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Safety checks</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{evalReport.sopRetrieval.safetyRecallPct ?? 100}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Correctly held back when unsure: {evalReport.sopRetrieval.abstentionAccuracyPct}%</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Procedure search time (95th percentile)</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{evalReport.retrievalLatency.p95Ms} ms</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Time to search text procedures only; not voice response time</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Handover information completeness</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>
                        {evalReport.handoverRubric?.overallCompletenessPct === null || evalReport.handoverRubric?.overallCompletenessPct === undefined
                          ? '—'
                          : `${evalReport.handoverRubric.overallCompletenessPct}%`}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Required details present: {evalReport.handoverRubric?.criticalFieldsPct ?? '—'}% · Receipt acknowledged: {evalReport.handoverRubric?.acknowledgementRatePct ?? '—'}%
                      </div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Handover records with all key details</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>
                        {evalReport.handoverRecordIntegrity.integrityPct === null ? '—' : `${evalReport.handoverRecordIntegrity.integrityPct}%`}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {evalReport.handoverRecordIntegrity.completeRecords}/{evalReport.handoverRecordIntegrity.recordsAudited} records containing all required details
                      </div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Open issues included in handovers</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>
                        {evalReport.handoverCoverage.coveragePct === null ? '—' : `${evalReport.handoverCoverage.coveragePct}%`}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {evalReport.handoverCoverage.coveredItems}/{evalReport.handoverCoverage.activeItemsAudited} open incidents and work orders linked to a shift update
                      </div>
                    </div>
                  </div>

                  <details className="context-card" style={{ marginBottom: 14 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>How to read these results</summary>
                    <div style={{ fontSize: 13, lineHeight: 1.65, color: 'var(--text-secondary)' }}>
                      <p style={{ margin: '6px 0' }}><strong>Procedure finding:</strong> Higher percentages mean PlantPulse found the expected maintenance procedure in more test questions. “Ranked first” is the strongest result; “in top 3” means it was available among the first three suggestions.</p>
                      <p style={{ margin: '6px 0' }}><strong>Safety checks:</strong> Higher is better. This shows performance on the built-in safety examples, not a guarantee that every real-world hazard will be detected.</p>
                      <p style={{ margin: '6px 0' }}><strong>Search time:</strong> Lower is faster. The 95th percentile is the time within which 95% of the tested text searches finished. It does not measure microphone, network-to-agent, or spoken-response time.</p>
                      <p style={{ margin: '6px 0' }}><strong>Shift handovers:</strong> Higher completeness, record integrity and open-issue coverage mean fewer missing details and more active issues carried into shift updates. Acknowledgement confirms receipt, not that the work is finished.</p>
                      <p style={{ margin: '6px 0' }}><strong>Important:</strong> Compare results across repeated runs and the same test set. These prototype checks do not yet establish production accuracy or factory-floor performance.</p>
                    </div>
                  </details>

                  <div className="context-card" style={{ marginBottom: 14 }}>
                    <div className="context-label">What these results do — and do not — tell you</div>
                    <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                      Tests run: {evalReport.dataset.cases} built-in examples. {evalReport.retrievalLatency.scope}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                      <span className="badge warning">Real-world voice response: not measured</span>
                      <span className="badge warning">Factory noise performance: not measured</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                      {evalReport.voiceBenchmark.reason} {evalReport.noiseRobustness.reason}
                    </div>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Question tested</th><th>Correct procedure</th><th>Procedures found</th><th>Search time</th><th>Outcome</th>
                        </tr>
                      </thead>
                      <tbody>
                        {evalReport.sopRetrieval.cases.map((testCase, index) => (
                          <tr key={index}>
                            <td>{testCase.name}</td>
                            <td style={{ fontFamily: 'monospace' }}>{testCase.expectedSop}</td>
                            <td style={{ fontFamily: 'monospace' }}>{testCase.retrievedSops.join(', ') || 'None'}</td>
                            <td>{testCase.retrievalMs} ms</td>
                            <td><span className={`badge ${testCase.top1Passed ? 'operational' : testCase.recallAt3Passed ? 'warning' : 'critical'}`}>
                              {testCase.top1Passed ? 'TOP-1' : testCase.recallAt3Passed ? `RANK ${testCase.rank}` : 'MISS'}
                            </span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {evalReport.handoverRecordIntegrity.cases.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div className="context-label">Which handover records need attention?</div>
                      {evalReport.handoverRecordIntegrity.cases.map((record) => (
                        <div key={record.id} className="context-card" style={{ marginBottom: 8 }}>
                          <strong>{record.id} · {record.machineId || 'No machine linked'}</strong>
                          <div style={{ fontSize: 12, color: record.complete ? 'var(--status-success-text)' : 'var(--status-danger-text)', marginTop: 4 }}>
                            {record.complete ? 'All required record fields present' : `Missing: ${record.missingFields.join(', ')}`}
                          </div>
                        </div>
                      ))}
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{evalReport.handoverRecordIntegrity.scope}</div>
                    </div>
                  )}
                  <div style={{ marginTop: 16 }}>
                    <div className="context-label">Are open issues included in a shift handover?</div>
                    {evalReport.handoverCoverage.cases.length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No active incidents or work orders to audit.</div>
                    ) : evalReport.handoverCoverage.cases.map((item) => (
                      <div key={item.id} className="context-card" style={{ marginBottom: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{item.id} · {item.machineId || 'Machine not linked'}</strong>
                          <span className={`badge ${item.covered ? 'operational' : 'warning'}`}>{item.covered ? 'Referenced in handover' : 'Missing from handover'}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                          {item.itemType.replace('_', ' ')} · {item.status}
                          {item.matchingHandoverIds.length ? ` · ${item.matchingHandoverIds.join(', ')}` : ''}
                        </div>
                      </div>
                    ))}
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{evalReport.handoverCoverage.scope}</div>
                  </div>
                </>
              )}
            </div>

            <details className="panel" id="advanced-voice-tests">
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Advanced voice testing (optional) — test microphone recognition and Gemini Live response</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>Speech recognition test</h2>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Test whether the browser recognises a spoken fault description correctly. Use a known phrase so the recognised words can be compared with what was actually said.
                  </div>
                </div>
                <span className={`pill ${voiceBenchmarkStatus === 'complete' ? 'live' : 'warn'}`}>
                  {voiceBenchmarkStatus === 'idle' ? 'Not run' : voiceBenchmarkStatus.replace('_', ' ')}
                </span>
              </div>

              <div className="context-card" style={{ marginBottom: 14 }}>
                <div className="context-label">About this voice test</div>
                <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginTop: 10 }}>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Study ID
                    <input value={voiceTestStudyId} onChange={(event) => setVoiceTestStudyId(event.target.value)} placeholder="pilot-1" />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Phrase ID
                    <input value={voiceTestPhraseId} onChange={(event) => setVoiceTestPhraseId(event.target.value)} placeholder="phrase-01" />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Repeat number
                    <input type="number" min="1" step="1" value={voiceTestRepeat} onChange={(event) => setVoiceTestRepeat(event.target.value)} />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Speaker pseudonym
                    <input value={voiceTestSpeaker} onChange={(event) => setVoiceTestSpeaker(event.target.value)} placeholder="speaker-01" />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Test condition
                    <select value={voiceTestCondition} onChange={(event) => setVoiceTestCondition(event.target.value)}>
                      <option value="quiet">Quiet</option>
                      <option value="machinery">Machinery</option>
                      <option value="fan_ventilation">Fan / ventilation</option>
                      <option value="background_speech">Background speech</option>
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Microphone / device
                    <input value={voiceTestMicrophone} onChange={(event) => setVoiceTestMicrophone(event.target.value)} placeholder="e.g. iPhone built-in mic" />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Speaking distance (cm)
                    <input type="number" min="1" step="1" value={voiceTestDistance} onChange={(event) => setVoiceTestDistance(event.target.value)} placeholder="Approximate" />
                  </label>
                  <label style={{ display: 'grid', gap: 5, fontSize: 12 }}>Notes (no sensitive plant data)
                    <input value={voiceTestNotes} onChange={(event) => setVoiceTestNotes(event.target.value)} placeholder="Optional setup notes" />
                  </label>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>Browser and platform details are captured automatically. Use pseudonyms; do not enter operator names or confidential plant information.</div>
              </div>

              <div className="context-card" style={{ marginBottom: 14 }}>
                <div className="context-label">What you plan to say (reference text)</div>
                <textarea
                  value={voiceBenchmarkExpected}
                  onChange={(event) => setVoiceBenchmarkExpected(event.target.value)}
                  rows={3}
                  style={{ width: '100%', resize: 'vertical', marginTop: 8, padding: 10, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-dark)', color: 'var(--text)', font: 'inherit' }}
                  aria-label="Reference transcript for voice benchmark"
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                  <button
                    className="btn primary"
                    disabled={listening || loading || voiceBenchmarkStatus === 'calibrating' || voiceBenchmarkStatus === 'processing'}
                    onClick={startVoiceBenchmark}
                  >
                    <Mic size={15} />
                    {voiceBenchmarkStatus === 'calibrating' ? 'Measuring ambient noise…' : voiceBenchmarkStatus === 'listening' ? 'Listening…' : 'Check microphone and start test'}
                  </button>
                  {voiceBenchmarkResult && (
                    <button className="btn" onClick={exportVoiceBenchmark}>
                      Export benchmark JSON
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.6 }}>
                  Keep silent during the 1.5-second calibration. Speak the reference phrase only after the status changes to Listening. PlantPulse does not save or upload raw audio; the browser speech-recognition provider processes the microphone input.
                </div>
              </div>

              {voiceBenchmarkError && (
                <div className="context-card" style={{ borderColor: '#d97706', color: 'var(--status-warning)', marginBottom: 14 }}>
                  {voiceBenchmarkError}
                </div>
              )}

              {voiceBenchmarkResult && (
                <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                  <div className="context-card">
                    <div className="context-label">Transcript WER</div>
                    <div style={{ fontSize: 24, fontWeight: 800 }}>
                      {voiceBenchmarkResult.wordErrorRate ? `${voiceBenchmarkResult.wordErrorRate.wordErrorRatePct}%` : voiceBenchmarkResult.wordErrorRate?.wordErrorRatePct === 0 ? '0%' : '—'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Lower is better; word-level comparison</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">Ambient mic level</div>
                    <div style={{ fontSize: 24, fontWeight: 800 }}>
                      {voiceBenchmarkResult.ambientNoise ? `${voiceBenchmarkResult.ambientNoise.meanDbfs} dBFS` : '—'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>1.5-second silent baseline; not dBA</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">Recognition complete → response</div>
                    <div style={{ fontSize: 24, fontWeight: 800 }}>{voiceBenchmarkResult.recognitionEndToAgentResponseMs} ms</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Agent response received by browser</div>
                  </div>
                  <div className="context-card">
                    <div className="context-label">Recognition complete → first audio</div>
                    <div style={{ fontSize: 24, fontWeight: 800 }}>
                      {voiceBenchmarkResult.firstAudioAfterRecognitionMs === null ? '—' : `${voiceBenchmarkResult.firstAudioAfterRecognitionMs} ms`}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Browser speech playback start event</div>
                  </div>
                </div>
              )}

              {voiceBenchmarkResult && (
                <div className="context-card" style={{ marginTop: 12 }}>
                  <div className="context-label">Recognised transcript</div>
                  <div style={{ fontSize: 14, lineHeight: 1.6 }}>{voiceBenchmarkResult.recognizedText}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
                    <span>Recognition session: {voiceBenchmarkResult.recognitionSessionMs} ms</span>
                    <span>Agent request: {voiceBenchmarkResult.agentRequestMs} ms</span>
                    <span>Backend: {voiceBenchmarkResult.backendReportedMs ?? '—'} ms</span>
                    <span>Speech level: {voiceBenchmarkResult.speechLevel ? `${voiceBenchmarkResult.speechLevel.meanDbfs} dBFS` : '—'}</span>
                    <span>Clip indicator: {voiceBenchmarkResult.speechLevel ? `${voiceBenchmarkResult.speechLevel.clippedFramePct}% frames` : '—'}</span>
                  </div>
                </div>
              )}

              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 12, lineHeight: 1.6 }}>
                This is a browser SpeechRecognition baseline plus the existing Gemini request/response agent. dBFS is a relative input level, not calibrated factory noise in dBA. First-audio timing uses the browser speechSynthesis event, not an acoustic loopback. It does not yet prove sub-second performance under real plant noise or represent Gemini Live streaming.
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>Gemini Live voice test</h2>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Measures the actual Gemini Live microphone-to-transcript path and the subsequent PlantPulse agent response.
                  </div>
                </div>
                <span className={`pill ${liveBenchmarkStatus === 'complete' ? 'live' : 'warn'}`}>
                  {liveBenchmarkStatus === 'idle' ? 'Not run' : liveBenchmarkStatus.replace('_', ' ')}
                </span>
              </div>

              <div className="context-card" style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    className="btn primary"
                    disabled={loading || listening || ['connecting', 'listening', 'processing'].includes(liveBenchmarkStatus)}
                    onClick={startGeminiLiveBenchmark}
                  >
                    <Mic size={15} />
                    {liveBenchmarkStatus === 'connecting' ? 'Connecting Gemini Live…' : liveBenchmarkStatus === 'listening' ? 'Listening…' : 'Start Gemini Live benchmark'}
                  </button>
                  {liveBenchmarkResult && (
                    <button className="btn" onClick={exportLiveBenchmark}>Export Live benchmark JSON</button>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.6 }}>
                  After the status changes to Listening, remain silent for the first 1.5 seconds, then speak the reference transcript above. The initial microphone level is only a relative dBFS sample; use recorded plant-noise scenarios and repeat runs for a valid acoustic evaluation. PlantPulse does not save raw audio.
                </div>
              </div>

              {liveBenchmarkError && (
                <div className="context-card" style={{ borderColor: '#d97706', color: 'var(--status-warning)', marginBottom: 14 }}>
                  {liveBenchmarkError}
                </div>
              )}

              {liveBenchmarkResult && (
                <>
                  <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                    <div className="context-card">
                      <div className="context-label">Gemini Live first transcript</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.firstTranscriptAfterMicMs ?? '—'} ms</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Microphone start → first transcription text</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Final transcript</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.finalTranscriptAfterMicMs ?? '—'} ms</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Microphone start → final transcript callback</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Transcript → agent response</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.transcriptToAgentResponseMs ?? '—'} ms</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Browser receives PlantPulse response</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Transcript WER</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.wordErrorRate?.wordErrorRatePct ?? '—'}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Compared with reference transcript</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">Initial mic level</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.initialAudioLevel?.meanDbfs ?? '—'} dBFS</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>First 1.5 seconds; not calibrated dBA</div>
                    </div>
                    <div className="context-card">
                      <div className="context-label">First spoken response</div>
                      <div style={{ fontSize: 24, fontWeight: 800 }}>{liveBenchmarkResult.firstAudioAfterAgentResponseMs === null ? '—' : `${liveBenchmarkResult.firstAudioAfterAgentResponseMs} ms`}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Browser speech playback event</div>
                    </div>
                  </div>
                  <div className="context-card" style={{ marginTop: 12 }}>
                    <div className="context-label">Recognised Gemini Live transcript</div>
                    <div style={{ fontSize: 14, lineHeight: 1.6 }}>{liveBenchmarkResult.recognizedText}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
                      <span>Token: {liveBenchmarkResult.tokenProvisionMs ?? '—'} ms</span>
                      <span>WebSocket setup: {liveBenchmarkResult.websocketSetupMs ?? '—'} ms</span>
                      <span>Mic startup: {liveBenchmarkResult.microphoneStartupMs ?? '—'} ms</span>
                      <span>First audio frame: {liveBenchmarkResult.firstAudioFrameAfterMicMs ?? '—'} ms</span>
                      <span>Agent API: {liveBenchmarkResult.agentRequestMs ?? '—'} ms</span>
                      <span>Backend: {liveBenchmarkResult.backendReportedMs ?? '—'} ms</span>
                      <span>Stream level: {liveBenchmarkResult.audioInputLevel?.meanDbfs ?? '—'} dBFS</span>
                    </div>
                  </div>
                </>
              )}
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 12, lineHeight: 1.6 }}>
                These are client-side prototype measurements, not a benchmark result by themselves. Browser timing includes network and service variability. First-audio timing is a speechSynthesis start event, not acoustic loopback. No sub-second or factory-noise performance claim is made until repeated runs against controlled Hindi/Hinglish recordings and real plant-noise samples are collected.
              </div>
            </div>

              </div>
            </details>

          </div>
        )}
      </main>
    </div>
  );
}
