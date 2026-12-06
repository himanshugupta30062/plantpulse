import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowUpRight, BookOpen, Bot, CheckCircle2, ClipboardList, Mic, Send, ShieldCheck, Sparkles, Wrench } from 'lucide-react';

type Message = { role: 'user' | 'assistant'; text: string };
type Note = { title: string; category: string; body: string };
type Recognition = { lang: string; interimResults: boolean; onresult: (e: any) => void; onerror: () => void; onend: () => void; start: () => void };

export default function App() {
  const [messages, setMessages] = useState<Message[]>([{ role: 'assistant', text: 'Good shift. I’m PlantPulse, your operations companion. Ask about a procedure, equipment issue, or shift handover. I’ll use the demo knowledge base and flag when site-specific guidance is needed.' }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [gemini, setGemini] = useState<boolean | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(d => setGemini(Boolean(d.geminiConfigured))).catch(() => setGemini(false));
    fetch('/api/knowledge').then(r => r.json()).then(setNotes).catch(() => setNotes([]));
  }, []);
  useEffect(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), [messages, busy]);

  async function ask(question = input) {
    const q = question.trim();
    if (!q || busy) return;
    setMessages(m => [...m, { role: 'user', text: q }]); setInput(''); setBusy(true);
    try {
      const r = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: q }) });
      const data = await r.json();
      setMessages(m => [...m, { role: 'assistant', text: data.answer || data.error || 'Request failed.' }]);
    } catch {
      setMessages(m => [...m, { role: 'assistant', text: 'Could not reach PlantPulse. Check that the API server is running.' }]);
    } finally { setBusy(false); }
  }

  function voice() {
    const w = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Speech) { setMessages(m => [...m, { role: 'assistant', text: 'Voice input is not supported in this browser. Please use Chrome or type your question.' }]); return; }
    const rec = new Speech(); rec.lang = 'en-IN'; rec.interimResults = false;
    rec.onresult = e => setInput(e.results[0][0].transcript);
    rec.onerror = () => {};
    rec.onend = () => {};
    rec.start();
  }

  return <main className="layout">
    <aside className="sidebar">
      <div className="brand"><span className="brand-icon"><Activity size={20}/></span>plant<span>pulse</span></div>
      <div className="plant"><i/> <div><b>North Plant</b><small>Demo environment</small></div><ArrowUpRight size={15}/></div>
      <p className="nav-label">WORKSPACE</p>
      <div className="nav active"><Bot size={17}/> Shift assistant</div>
      <div className="nav"><BookOpen size={17}/> Knowledge base</div>
      <div className="nav" onClick={() => ask('Help me prepare a shift handover checklist.')}><ClipboardList size={17}/> Shift handover</div>
      <div className="sidebar-foot"><ShieldCheck size={16}/> Safety-first responses</div>
    </aside>
    <section className="main">
      <header><div><label>OPERATIONS INTELLIGENCE</label><h1>Shift assistant</h1></div><span className={gemini ? 'status good' : 'status'}><i/>{gemini === null ? 'Checking Gemini' : gemini ? 'Gemini connected' : 'Gemini not configured'}</span></header>
      <div className="columns">
        <section className="chat">
          <div className="chat-head"><div className="spark"><Sparkles size={18}/></div><div><b>PlantPulse AI</b><small>Industrial knowledge · Shift support</small></div><em>DEMO</em></div>
          <div className="messages">{messages.map((m,i)=><div className={'message '+m.role} key={i}>{m.role==='assistant'&&<span className="bot"><Bot size={15}/></span>}<div className="bubble"><label>{m.role==='assistant'?'PLANTPULSE':'YOU'}</label><p>{m.text}</p></div></div>)}{busy&&<div className="message assistant"><span className="bot"><Bot size={15}/></span><div className="bubble">Thinking through your question…</div></div>}<div ref={bottom}/></div>
          <div className="composer"><textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void ask();}}} placeholder="Ask about an equipment issue, SOP, or shift handover…"/><div className="compose-foot"><small><ShieldCheck size={13}/> Verify critical actions against site SOPs</small><div><button className="mic" onClick={voice} aria-label="Voice input"><Mic size={17}/></button><button className="send" disabled={!input.trim()||busy} onClick={()=>void ask()}><Send size={15}/> Send</button></div></div></div>
        </section>
        <aside className="rail">
          <div className="panel pulse"><label>SHIFT PULSE</label><h2>Ready<span>.</span></h2><p>Demo workspace is standing by for operator questions.</p><div className="progress"><i/></div><small>ASSISTANT STATUS</small></div>
          <div className="panel"><label>QUICK ACTIONS</label>
            <button className="action" onClick={()=>void ask('What should I include in a safe shift handover?')}><ClipboardList/><span><b>Prepare handover</b><small>Build a shift summary checklist</small></span><ArrowUpRight/></button>
            <button className="action" onClick={()=>void ask('What are the first safe steps if a conveyor develops abnormal vibration?')}><Wrench/><span><b>Equipment issue</b><small>Find guidance for a fault</small></span><ArrowUpRight/></button>
            <button className="action" onClick={()=>void ask('What should I do before maintenance work begins?')}><ShieldCheck/><span><b>Safety procedure</b><small>Review key safety reminders</small></span><ArrowUpRight/></button>
          </div>
          <div className="panel"><label>KNOWLEDGE BASE</label><p className="muted">Sample reference notes available to the assistant.</p>{notes.map(n=><div className="note" key={n.title}><CheckCircle2/><span><b>{n.title}</b><small>{n.category} · Demo note</small></span></div>)}</div>
          <div className="warning"><ShieldCheck/><p><b>Safety comes first.</b> This prototype uses sample notes. Always follow approved site procedures and supervisor instructions.</p></div>
        </aside>
      </div>
      <footer>PLANTPULSE · BUILT FOR THE PEOPLE WHO KEEP PLANTS RUNNING <span>VOICE-READY INTERFACE</span></footer>
    </section>
  </main>;
}