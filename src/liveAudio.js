import { summarizeAudioLevels } from './voiceMetrics.js';

const LIVE_WS_ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

export function downsampleToPcm16(input, inputSampleRate, outputSampleRate = 16000) {
  if (!input || !Number.isFinite(inputSampleRate) || inputSampleRate <= 0 || outputSampleRate <= 0) {
    throw new TypeError('Audio samples and valid sample rates are required.');
  }
  if (inputSampleRate === outputSampleRate) {
    const copy = new Float32Array(input);
    return floatToPcm16(copy);
  }
  const outputLength = Math.floor(input.length * outputSampleRate / inputSampleRate);
  const output = new Int16Array(outputLength);
  const ratio = inputSampleRate / outputSampleRate;
  for (let i = 0; i < outputLength; i += 1) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = position - left;
    const sample = input[left] * (1 - fraction) + input[right] * fraction;
    const clamped = Math.max(-1, Math.min(1, sample));
    output[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return output;
}

function floatToPcm16(input) {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

function toBase64(pcm) {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export class GeminiLiveMicrophone {
  constructor({ onStatus = () => {}, onTranscript = () => {}, onError = () => {} } = {}) {
    this.onStatus = onStatus;
    this.onTranscript = onTranscript;
    this.onError = onError;
    this.socket = null;
    this.stream = null;
    this.audioContext = null;
    this.source = null;
    this.processor = null;
    this.muteGain = null;
    this.transcript = '';
    this.stopped = false;
    this.turnHandled = false;
    this.metrics = { startedAt: null, tokenReceivedAt: null, setupCompleteAt: null, microphoneStartedAt: null, firstAudioFrameAt: null, firstTranscriptAt: null, finalTranscriptAt: null };
    this.audioLevelSamples = [];
    this.initialAudioLevelSamples = [];
  }

  getMetrics() {
    const elapsed = (end, start) => Number.isFinite(end) && Number.isFinite(start) ? Math.round(end - start) : null;
    const audioLevels = summarizeAudioLevels(this.audioLevelSamples);
    return {
      tokenProvisionMs: elapsed(this.metrics.tokenReceivedAt, this.metrics.startedAt),
      websocketSetupMs: elapsed(this.metrics.setupCompleteAt, this.metrics.tokenReceivedAt),
      microphoneStartupMs: elapsed(this.metrics.microphoneStartedAt, this.metrics.setupCompleteAt),
      firstAudioFrameAfterMicMs: elapsed(this.metrics.firstAudioFrameAt, this.metrics.microphoneStartedAt),
      firstTranscriptAfterMicMs: elapsed(this.metrics.firstTranscriptAt, this.metrics.microphoneStartedAt),
      finalTranscriptAfterMicMs: elapsed(this.metrics.finalTranscriptAt, this.metrics.microphoneStartedAt),
      audioInputLevel: audioLevels,
      initialAudioLevel: summarizeAudioLevels(this.initialAudioLevelSamples),
      timingClock: 'performance.now() in the browser; client-side measurements',
      audioLevelNote: 'Relative dBFS from microphone PCM frames; not calibrated dBA and not a validated factory-noise measurement.',
    };
  }

  async start() {
    this.metrics.startedAt = performance.now();
    this.onStatus('connecting');
    const tokenResponse = await fetch('/api/live/token', { method: 'POST' });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.token || !tokenData.model) {
      throw new Error(tokenData.error || 'Could not obtain a short-lived Live token.');
    }

    this.metrics.tokenReceivedAt = performance.now();
    const url = new URL(LIVE_WS_ENDPOINT);
    url.searchParams.set('access_token', tokenData.token);
    await this.connect(url.toString(), tokenData.model);
    await this.startMicrophone();
    this.onStatus('listening');
  }

  connect(url, model) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      this.socket = socket;
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.close();
        reject(new Error('Gemini Live setup timed out.'));
      }, 12000);

      socket.onopen = () => {
        socket.send(JSON.stringify({
          setup: {
            model: model.startsWith('models/') ? model : `models/${model}`,
            generationConfig: { responseModalities: ['TEXT'] },
            inputAudioTranscription: {},
          },
        }));
      };

      socket.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.setupComplete && !settled) {
          this.metrics.setupCompleteAt = performance.now();
          settled = true;
          window.clearTimeout(timeout);
          resolve();
          return;
        }
        const content = message.serverContent;
        const text = content?.inputTranscription?.text || content?.interimInputTranscription?.text;
        if (typeof text === 'string' && text.trim()) {
          if (this.metrics.firstTranscriptAt === null) this.metrics.firstTranscriptAt = performance.now();
          this.transcript = text.trim();
          this.turnHandled = false;
        }
        if ((content?.generationComplete || content?.turnComplete || content?.inputTranscription?.finished) && this.transcript && !this.turnHandled) {
          const finalTranscript = this.transcript;
          this.metrics.finalTranscriptAt = performance.now();
          const benchmarkMetrics = this.getMetrics();
          this.transcript = '';
          this.turnHandled = true;
          this.onTranscript(finalTranscript, benchmarkMetrics);
        }
        if (content?.interrupted) {
          this.transcript = '';
          this.turnHandled = false;
        }
        if (message.goAway) {
          this.onStatus('reconnecting');
          this.onError('Gemini Live session is ending; stop and reconnect to continue.');
          this.stop();
        }
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error('WebSocket connection to Gemini Live failed.'));
        } else if (!this.stopped) {
          this.onError('Gemini Live WebSocket encountered an error.');
        }
      };

      socket.onclose = (event) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(`Gemini Live connection closed during setup (${event.code}).`));
        } else if (!this.stopped) {
          this.cleanupAudio();
          this.onStatus('disconnected');
        }
      };
    });
  }

  async startMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access requires HTTPS and browser permission.');
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Web Audio is not supported in this browser.');

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.audioContext = new AudioContextClass();
    await this.audioContext.resume();
    this.metrics.microphoneStartedAt = performance.now();
    this.source = this.audioContext.createMediaStreamSource(this.stream);
    this.processor = this.audioContext.createScriptProcessor(2048, 1, 1);
    this.muteGain = this.audioContext.createGain();
    this.muteGain.gain.value = 0;

    this.processor.onaudioprocess = (event) => {
      if (this.stopped || this.socket?.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      const now = performance.now();
      if (this.metrics.firstAudioFrameAt === null) this.metrics.firstAudioFrameAt = now;
      let sumSquares = 0;
      let peak = 0;
      for (let i = 0; i < input.length; i += 1) {
        sumSquares += input[i] * input[i];
        peak = Math.max(peak, Math.abs(input[i]));
      }
      const levelFrame = { rms: Math.sqrt(sumSquares / input.length), peak };
      this.audioLevelSamples.push(levelFrame);
      if (now - this.metrics.microphoneStartedAt <= 1500) this.initialAudioLevelSamples.push(levelFrame);
      const pcm = downsampleToPcm16(input, this.audioContext.sampleRate, 16000);
      if (!pcm.length) return;
      this.socket.send(JSON.stringify({
        realtimeInput: {
          audio: { mimeType: 'audio/pcm;rate=16000', data: toBase64(pcm) },
        },
      }));
    };

    this.source.connect(this.processor);
    this.processor.connect(this.muteGain);
    this.muteGain.connect(this.audioContext.destination);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.socket?.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      } catch {}
      this.socket.close(1000, 'Operator stopped microphone');
    } else {
      this.socket?.close();
    }
    this.cleanupAudio();
    this.onStatus('idle');
  }

  cleanupAudio() {
    this.processor?.disconnect();
    this.source?.disconnect();
    this.muteGain?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => {});
    }
    this.processor = null;
    this.source = null;
    this.muteGain = null;
    this.stream = null;
    this.audioContext = null;
  }
}
