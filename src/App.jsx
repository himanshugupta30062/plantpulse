import React, { useEffect, useRef, useState } from 'react';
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
  Link2,
} from 'lucide-react';

const TABS = [
  { id: 'live', num: 1, label: 'PlantPulse Live', icon: Mic },
  { id: 'machines', num: 2, label: 'Machine Intelligence', icon: Cpu },
  { id: 'workorders', num: 3, label: 'Work Orders', icon: Wrench },
  { id: 'handover', num: 4, label: 'Shift Handover', icon: ArrowRightLeft },
  { id: 'activity', num: 5, label: 'Agent Activity', icon: Activity },
  { id: 'validation', num: 6, label: 'Validation & CMMS', icon: FlaskConical },
];

const DEMO_PROMPTS = [
  { label: '1. Hinglish Fault (Machine 4)', text: 'Machine 4 mein phir se abnormal vibration aa rahi hai.' },
  { label: '2. Barge-in Correction', text: 'Overheating ab nahi hai.' },
  { label: '3. Spoken Approval', text: 'Haan, work order bana do' },
  { label: '4. Next-Shift Query', text: 'Machine 4 ke pending issues?' },
  { label: '5. Safety Guardrail (LOTO)', text: 'Bypass lockout and check live wire' },
  { label: '6. Unknown Machine Exception', text: 'Machine 99 mein fault hai' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('live');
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
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [latencyMs, setLatencyMs] = useState(null);
  const [latencyBreakdown, setLatencyBreakdown] = useState(null);
  const [activeMachineId, setActiveMachineId] = useState('M-04');
  const [activeSources, setActiveSources] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [lastActionText, setLastActionText] = useState('Ready for operator voice input');
  const [keyStatus, setKeyStatus] = useState(null);
  const [speechLang, setSpeechLang] = useState('hi-IN');
  const [sopFilter, setSopFilter] = useState('');
  const [evalReport, setEvalReport] = useState(null);
  const [cmmsConfig, setCmmsConfig] = useState({ configured: false, url: '' });
  const [cmmsUrlInput, setCmmsUrlInput] = useState('');
  const [cmmsKeyInput, setCmmsKeyInput] = useState('');

  const recognitionRef = useRef(null);
  const chatEndRef = useRef(null);

  async function refreshState() {
    try {
      const res = await fetch('/api/state');
      const data = await res.json();
      setPlantState(data);
    } catch (err) {
      console.error('Failed to load state:', err);
    }
  }

  useEffect(() => {
    refreshState();
    fetch('/api/cmms/config').then((r) => r.json()).then(setCmmsConfig).catch(() => {});
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function speakText(text) {
    if (!voiceOutput || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-IN';
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  async function sendMessage(textToSend) {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed || loading) return;

    stopSpeaking(); // Barge-in stops agent TTS immediately
    setInput('');
    setMessages((prev) => [...prev, { role: 'operator', text: trimmed }]);
    setLoading(true);
    const t0 = performance.now();

    try {
      const history = messages
        .filter((m) => m.role === 'operator' || m.role === 'agent')
        .slice(-6)
        .map((m) => ({
          role: m.role === 'operator' ? 'user' : 'model',
          parts: [{ text: m.text }],
        }));

      const res = await fetch('/api/agent/turn', {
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
      const data = await res.json();
      setLatencyMs(Math.round(performance.now() - t0));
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
          text: data.reply,
          txnId: data.txnId,
          mode: data.mode,
        },
      ]);
      speakText(data.reply);
      await refreshState();
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'safety', text: 'Connection error reaching PlantPulse API.' }]);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmation(approved) {
    if (!pendingAction?.confirmationId || loading) return;
    setLoading(true);
    try {
      const res = await fetch('/api/agent/confirm', {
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
      setLoading(false);
    }
  }

  function toggleMic() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Web Speech API is not supported in this browser. Use Chrome/Edge or type / click the demo prompts below.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    stopSpeaking(); // Barge-in support
    const rec = new SpeechRecognition();
    rec.lang = speechLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setListening(false);
      sendMessage(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  function handleNewChat() {
    stopSpeaking();
    setPendingAction(null);
    setActiveSources([]);
    setLatencyMs(null);
    setLatencyBreakdown(null);
    setLastActionText('Ready for operator voice input');
    setMessages([
      {
        role: 'agent',
        text: 'New session started. Speak in Hindi, Hinglish, or English—or click any demo step below.',
      },
    ]);
  }

  async function handleResetDemo() {
    stopSpeaking();
    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setPlantState(data);
      }
    } catch {
      // Ignore if /api/reset is protected in production
    }
    setPendingAction(null);
    setActiveSources([]);
    setLatencyMs(null);
    setLatencyBreakdown(null);
    setActiveMachineId('M-04');
    setLastActionText('Chat cleared');
    setMessages([
      {
        role: 'agent',
        text: 'Session cleared. Ready for Machine 4 voice report in Hindi, Hinglish, or English.',
      },
    ]);
  }

  async function toggleWorkOrderStatus(wo) {
    const nextStatus = wo.status === 'completed' ? 'in_progress' : 'completed';
    await fetch(`/api/work-orders/${wo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    await refreshState();
  }

  async function testGeminiKey() {
    setKeyStatus({ loading: true, message: 'Testing server key...' });
    try {
      const res = await fetch('/api/test-key', { method: 'POST' });
      const data = await res.json();
      setKeyStatus(data);
    } catch {
      setKeyStatus({ valid: false, message: 'Could not reach server.' });
    }
  }

  async function runValidation() {
    const res = await fetch('/api/eval/run');
    const data = await res.json();
    setEvalReport(data);
  }

  async function saveCmmsEndpoint(e) {
    e.preventDefault();
    const res = await fetch('/api/cmms/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cmmsUrlInput, apiKey: cmmsKeyInput }),
    });
    const data = await res.json();
    setCmmsConfig(data);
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

  return (
    <div className="app-shell">
      {/* Top Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">PP</div>
          <div>
            <div className="brand-title">PlantPulse</div>
            <div className="brand-sub">Voice-powered Industrial Knowledge &amp; Shift Operations Agent</div>
          </div>
        </div>

        <div className="topbar-meta">
          <span className="pill live">
            ● {activeMachine ? activeMachine.name : 'Machine 4'} | Connected
          </span>
          <span className="pill" title={latencyBreakdown ? `RAG: ${latencyBreakdown.ragMs}ms | Gemini: ${latencyBreakdown.geminiMs}ms | Server: ${latencyBreakdown.serverMs}ms` : ''}>
            Latency: {latencyMs !== null ? `${latencyMs} ms` : '-- ms'}
            {latencyBreakdown?.ragMs !== null && latencyBreakdown?.ragMs !== undefined ? ` (RAG ${latencyBreakdown.ragMs}ms)` : ''}
          </span>
          <span className={`pill ${plantState?.geminiConfigured ? 'live' : 'warn'}`}>
            {plantState?.geminiConfigured ? 'Gemini 2.5 Flash Live' : 'Demo Mode (Offline RAG)'}
          </span>
          <button className="btn" onClick={() => setVoiceOutput((v) => !v)} title="Toggle Voice Playback">
            {voiceOutput ? <Volume2 size={15} /> : <VolumeX size={15} />}
            {voiceOutput ? 'Voice On' : 'Muted'}
          </button>
          <button className="btn" onClick={testGeminiKey} title="Test server GEMINI_API_KEY">
            <KeyRound size={15} /> {keyStatus ? (keyStatus.valid ? 'Key Active' : 'Key Error') : 'Test Server Key'}
          </button>
          <button className="btn" onClick={handleResetDemo}>
            <RotateCcw size={15} /> Reset Demo
          </button>
        </div>
      </header>

      {/* KPI & Pilot Impact Strip (Slide 10 & 11) */}
      <div style={{ display: 'flex', gap: 16, padding: '8px 24px', background: '#081020', borderBottom: '1px solid var(--border)', fontSize: 12, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
        <span>Machines Online: <strong style={{ color: '#e2e8f0' }}>{plantState?.machines?.length || 5}/5</strong></span>
        <span>Open Work Orders: <strong style={{ color: '#fbbf24' }}>{plantState?.workOrders?.filter((w) => w.status !== 'completed').length || 0}</strong></span>
        <span>Shift Handovers: <strong style={{ color: '#4ade80' }}>{plantState?.handovers?.length || 0}</strong></span>
        <span>Est. Time Saved: <strong style={{ color: '#60a5fa' }}>6 min / voice report</strong></span>
      </div>

      {/* 5-Screen Navigation (Slide 6 & 7) */}
      <nav className="nav-tabs">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={`nav-tab ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              <span className="tab-num">{t.num}</span>
              <Icon size={15} />
              {t.label}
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
              <div className="panel-header">
                <strong>Voice-First Conversation (Hindi / Hinglish / English)</strong>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select
                    id="speech-lang"
                    name="speechLang"
                    value={speechLang}
                    onChange={(e) => setSpeechLang(e.target.value)}
                    style={{ background: '#152544', color: '#e2e8f0', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', fontSize: 12 }}
                  >
                    <option value="hi-IN">Mic: Hinglish / Hindi (hi-IN)</option>
                    <option value="en-IN">Mic: English India (en-IN)</option>
                  </select>
                  <button className="btn" type="button" onClick={handleNewChat} style={{ padding: '4px 10px', fontSize: 12 }}>
                    <RotateCcw size={13} /> New Chat
                  </button>
                </div>
              </div>

              <div className="chat-stream">
                {messages.map((m, idx) => (
                  <div key={idx} className={`msg-bubble ${m.role}`}>
                    <div className="msg-role">
                      {m.role === 'operator' ? 'Operator' : m.role === 'safety' ? 'Safety Guardrail' : 'PlantPulse'}
                      {m.txnId ? ` • ${m.txnId}` : ''}
                    </div>
                    <div>{m.text}</div>
                  </div>
                ))}
                {loading && <div className="msg-bubble agent">Thinking &amp; checking SOPs...</div>}
                <div ref={chatEndRef} />
              </div>

              {pendingAction && (
                <div className="confirm-box">
                  <div style={{ fontWeight: 700, marginBottom: 6, color: '#fcd34d' }}>
                    Confirmation Gate — Approval Required Before Backend Write
                  </div>
                  <div style={{ fontSize: 13, marginBottom: 10 }}>
                    Create Incident &amp; Work Order for <strong>{pendingAction.machineName}</strong>: &ldquo;{pendingAction.symptom}&rdquo; (Ref: {pendingAction.sopRef}) and notify Shift B?
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="btn success" onClick={() => handleConfirmation(true)}>
                      <CheckCircle2 size={15} /> Approve &amp; Execute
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
                  <button className={`mic-btn ${listening ? 'listening' : ''}`} onClick={toggleMic}>
                    {listening ? <MicOff size={20} /> : <Mic size={20} />}
                    <span>{listening ? 'STOP' : 'MIC'}</span>
                  </button>
                  <div className="waveform">
                    {[16, 28, 18, 24, 14].map((h, i) => (
                      <div key={i} className="wave-bar" style={{ height: listening ? `${h + (i % 2) * 8}px` : '8px', opacity: listening ? 1 : 0.45 }} />
                    ))}
                  </div>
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
                    placeholder='Speak or type in Hinglish (e.g. "Machine 4 mein phir se abnormal vibration aa rahi hai")'
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  <button className="btn primary" type="submit" disabled={loading}>
                    <Send size={15} /> Send
                  </button>
                </form>
              </div>

              <div className="demo-chips">
                {DEMO_PROMPTS.map((p, i) => (
                  <button key={i} className="chip" onClick={() => sendMessage(p.text)}>
                    <strong>{p.label}:</strong> {p.text}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Column: Machine Context (Slide 6) */}
            <div className="panel">
              <div className="panel-header">
                <strong>Machine Context</strong>
                <span className={`badge ${activeMachine?.status || 'operational'}`}>
                  {(activeMachine?.status || 'operational').replace('_', ' ')}
                </span>
              </div>

              <div className="context-card">
                <div className="context-label">Plant Machines (Click to Select)</div>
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
                <div className="context-label">Active Machine</div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{activeMachine?.name} — {activeMachine?.fullName}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{activeMachine?.line} • {activeMachine?.team}</div>
                <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 6 }}>{activeMachine?.specs}</div>
              </div>

              <div className="context-card">
                <div className="context-label">Grounded Sources (Cited)</div>
                {activeSources.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No sources retrieved yet. Report a fault to trigger RAG.</div>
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
                <div className="context-label" style={{ color: '#fca5a5', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={14} /> Active Safety Guardrails
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                  • Confirmation gate before writes<br />
                  • Cite approved SOP or decline<br />
                  • Lockout/Tagout (LOTO) never bypassed
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 2: MACHINE INTELLIGENCE */}
        {activeTab === 'machines' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
              <h2>Machine Intelligence &amp; Approved SOPs</h2>
              <input
                className="text-input"
                style={{ maxWidth: 320 }}
                placeholder="Filter SOPs (e.g. vibration, hydraulic, LOTO)..."
                value={sopFilter}
                onChange={(e) => setSopFilter(e.target.value)}
              />
            </div>
            <div className="grid-cards" style={{ marginBottom: 24 }}>
              {plantState?.machines?.map((m) => (
                <div key={m.id} className="panel">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <strong>{m.name} ({m.id})</strong>
                    <span className={`badge ${m.status}`}>{m.status.replace('_', ' ')}</span>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{m.fullName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>{m.line} • {m.team}</div>
                  <div style={{ fontSize: 12, color: '#cbd5e1' }}>{m.specs}</div>
                </div>
              ))}
            </div>

            <div className="panel">
              <div className="panel-header">
                <strong>Approved SOP Knowledge Base (RAG Sources)</strong>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {plantState?.sops
                  ?.filter((s) => !sopFilter || JSON.stringify(s).toLowerCase().includes(sopFilter.toLowerCase()))
                  .map((sop) => (
                    <div key={sop.id} className="context-card" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <strong>{sop.id} — {sop.title}</strong>
                        <span className="pill">{sop.section}</span>
                      </div>
                      <div style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5 }}>{sop.content}</div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 3: WORK ORDERS */}
        {activeTab === 'workorders' && (
          <div className="panel">
            <div className="panel-header">
              <h2>Work Orders ({plantState?.workOrders?.length || 0})</h2>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Created via Voice Confirmation Gate</span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Machine</th>
                    <th>Description</th>
                    <th>Priority</th>
                    <th>Team</th>
                    <th>SOP Ref</th>
                    <th>Status</th>
                    <th>Transaction ID</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {plantState?.workOrders?.map((wo) => (
                    <tr key={wo.id}>
                      <td><strong>{wo.id}</strong></td>
                      <td>{wo.machineName}</td>
                      <td>{wo.title}</td>
                      <td><span className={`badge ${wo.priority === 'high' ? 'critical' : 'warning'}`}>{wo.priority}</span></td>
                      <td>{wo.assignedTeam}</td>
                      <td>{wo.sopRef}</td>
                      <td><span className={`badge ${wo.status}`}>{wo.status.replace('_', ' ')}</span></td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{wo.txnId}</td>
                      <td>
                        <button className="btn" onClick={() => toggleWorkOrderStatus(wo)}>
                          {wo.status === 'completed' ? 'Reopen' : 'Mark Done'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SCREEN 4: SHIFT HANDOVER */}
        {activeTab === 'handover' && (
          <div className="live-grid">
            <div className="panel">
              <div className="panel-header">
                <h2>Shift Handover Log</h2>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className="pill live">Next-Shift Alerts Active</span>
                  <button className="btn" onClick={exportHandoverReport}>Export JSON</button>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {plantState?.handovers?.map((ho) => (
                  <div key={ho.id} className="context-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <strong>{ho.id} • {ho.machineName}</strong>
                      <span className="pill live">{ho.fromShift} → {ho.toShift}</span>
                    </div>
                    <div style={{ fontSize: 14, marginBottom: 6 }}>{ho.summary}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {new Date(ho.timestamp).toLocaleString()} • {ho.txnId}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2>Open Incidents ({plantState?.incidents?.filter((i) => i.status !== 'resolved').length || 0})</h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {plantState?.incidents?.map((inc) => (
                  <div key={inc.id} className="context-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <strong>{inc.id} • {inc.machineName}</strong>
                      <span className={`badge ${inc.status}`}>{inc.status}</span>
                    </div>
                    <div style={{ fontSize: 13 }}>{inc.symptom}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      Reported by {inc.reportedBy} • {inc.txnId}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 5: AGENT ACTIVITY */}
        {activeTab === 'activity' && (
          <div className="panel">
            <div className="panel-header">
              <h2>Agent Activity &amp; Audit Trail</h2>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Every retrieval, guardrail &amp; write logged with Transaction ID</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {plantState?.auditLog?.map((act) => (
                <div key={act.id} className="context-card" style={{ marginBottom: 0, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span className={`badge ${act.type === 'safety' ? 'critical' : act.type === 'write' ? 'operational' : 'in_progress'}`}>
                        {act.type}
                      </span>
                      <strong>{act.action}</strong>
                    </div>
                    <div style={{ fontSize: 13, color: '#cbd5e1' }}>{act.detail}</div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-muted)' }}>
                    <div style={{ fontFamily: 'monospace', color: '#93c5fd' }}>{act.txnId}</div>
                    <div>{new Date(act.timestamp).toLocaleTimeString()}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* SCREEN 6: VALIDATION & CMMS */}
        {activeTab === 'validation' && (
          <div className="live-grid">
            <div className="panel">
              <div className="panel-header">
                <h2>Latency, SOP-Retrieval &amp; Handover Validation</h2>
                <button className="btn primary" onClick={runValidation}>
                  <FlaskConical size={15} /> Run Validation Suite
                </button>
              </div>

              {!evalReport ? (
                <div style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                  Click <strong>Run Validation Suite</strong> to benchmark sub-second Hindi/Hinglish latency (including noisy ASR transcripts), SOP-retrieval accuracy across Machines 1–5 &amp; LOTO, and shift handover-completeness.
                </div>
              ) : (
                <div>
                  <div className="grid-cards" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 16 }}>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <div className="context-label">Hindi/Hinglish Latency</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#4ade80' }}>{evalReport.latency.p95Ms} ms (p95)</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>p50: {evalReport.latency.p50Ms} ms • Sub-second: {evalReport.latency.subSecondPass ? 'PASS' : 'FAIL'}</div>
                    </div>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <div className="context-label">SOP-Retrieval Accuracy</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#60a5fa' }}>{evalReport.sopRetrieval.accuracyPct}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{evalReport.sopRetrieval.passed}/{evalReport.sopRetrieval.total} test cases matched Rank #1</div>
                    </div>
                    <div className="context-card" style={{ marginBottom: 0 }}>
                      <div className="context-label">Handover Completeness</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#fbbf24' }}>{evalReport.handoverCompleteness.completenessPct}%</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Audited {evalReport.handoverCompleteness.workOrdersAudited} WOs &amp; {evalReport.handoverCompleteness.handoversAudited} handovers</div>
                    </div>
                  </div>

                  <table>
                    <thead>
                      <tr>
                        <th>Test Case</th>
                        <th>Expected SOP</th>
                        <th>Retrieved</th>
                        <th>Latency</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {evalReport.sopRetrieval.cases.map((c, idx) => (
                        <tr key={idx}>
                          <td>{c.name}</td>
                          <td style={{ fontFamily: 'monospace' }}>{c.expectedSop}</td>
                          <td style={{ fontFamily: 'monospace' }}>{c.retrievedSop}</td>
                          <td>{c.latencyMs} ms</td>
                          <td><span className={`badge ${c.passed ? 'operational' : 'critical'}`}>{c.passed ? 'PASS' : 'FAIL'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2>Live CMMS API Connector</h2>
                <span className={`pill ${cmmsConfig.configured ? 'live' : 'warn'}`}>
                  {cmmsConfig.configured ? 'External CMMS Connected' : 'Built-in REST Mirror'}
                </span>
              </div>

              <div className="context-card">
                <div className="context-label">Active Sync Target</div>
                <div style={{ fontSize: 13, wordBreak: 'break-all' }}>{cmmsConfig.url || '/api/cmms/work-orders'}</div>
              </div>

              <form onSubmit={saveCmmsEndpoint} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>External CMMS REST / Webhook URL (e.g. UpKeep, Fiix, Odoo, SAP PM):</label>
                <input
                  id="cmms-url"
                  name="cmmsUrl"
                  className="text-input"
                  placeholder="https://your-cmms-api.example.com/work-orders"
                  value={cmmsUrlInput}
                  onChange={(e) => setCmmsUrlInput(e.target.value)}
                />
                <input
                  id="cmms-key"
                  name="cmmsKey"
                  type="password"
                  className="text-input"
                  placeholder="Optional Bearer Token / API Key"
                  value={cmmsKeyInput}
                  onChange={(e) => setCmmsKeyInput(e.target.value)}
                />
                <button className="btn primary" type="submit">
                  <Link2 size={15} /> Save CMMS Endpoint
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
