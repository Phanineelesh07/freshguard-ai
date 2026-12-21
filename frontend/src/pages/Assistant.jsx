import { useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

const PROMPTS = {
  en: ['What should I inspect first?', 'Which batches are above temperature?', 'Give me a summary', 'How is the score calculated?'],
  te: ['ముందుగా ఏ బ్యాచ్ తనిఖీ చేయాలి?', 'ఉష్ణోగ్రత పరిమితి దాటినవి ఏవి?', 'సారాంశం చెప్పండి'],
};

export default function Assistant() {
  const { user } = useAuth();
  const [lang, setLang] = useState(user?.language || 'en');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'bot',
      text: lang === 'te'
        ? 'నమస్కారం! డేటాబేస్ ఆధారంగా బ్యాచ్‌లు, ఉష్ణోగ్రతలు, లేదా తనిఖీల గురించి అడగండి.'
        : 'Hi! Ask me about high-risk batches, inspection priorities, temperatures, economics, or a specific batch ID (FG-…).',
    },
  ]);

  const send = async (q) => {
    const text = (q ?? input).trim();
    if (!text || busy) return;
    setMessages((m) => [...m, { role: 'user', text }]);
    setInput('');
    setBusy(true);
    try {
      const res = await api('/api/tools/assistant', { method: 'POST', body: { question: text, language: lang } });
      setMessages((m) => [...m, { role: 'bot', text: res.reply, mode: res.mode }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'bot', text: `Error: ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Assistant</h1>
          <p>Answers strictly from live MongoDB data in English or తెలుగు (offline rule-based, or Claude if configured).</p>
        </div>
        <div className="row">
          <button className={`btn btn-sm ${lang === 'en' ? 'btn-primary' : ''}`} onClick={() => setLang('en')}>English</button>
          <button className={`btn btn-sm ${lang === 'te' ? 'btn-primary' : ''}`} onClick={() => setLang('te')}>తెలుగు</button>
        </div>
      </div>

      <div className="card stack">
        <div className="row">
          {PROMPTS[lang].map((p) => (
            <button key={p} className="btn btn-sm" onClick={() => send(p)}>{p}</button>
          ))}
        </div>

        <div className="chat-box">
          {messages.map((m, i) => (
            <div key={i} className={`chat-msg ${m.role}`}>
              {m.text}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="row"
          style={{ flexWrap: 'nowrap' }}
        >
          <input
            className="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={lang === 'te' ? 'మీ ప్రశ్న రాయండి…' : 'Ask about your batches…'}
          />
          <button className="btn btn-primary" disabled={busy || !input.trim()}>
            <Send size={15} /> Send
          </button>
        </form>
      </div>
    </div>
  );
}
