{
const k = new URLSearchParams(location.search).get("k"), $ = (i) => document.getElementById(i);
const up = (m) => fetch("/up?k=" + k, { method: "POST", body: JSON.stringify(m) }).catch(() => {});
const Hear = window.SpeechRecognition || window.webkitSpeechRecognition;
let want = false, lang = "ru-RU", rec = null, fails = 0, saying = 0;
const show = () => { $("s").textContent = saying ? "Говорю…" : want ? "Слушаю…" : "Микрофон выключен"; };
function listen() {
  if (!want || rec || saying) return;
  if (!Hear) return up({ error: "none" });
  const r = (rec = new Hear()); r.lang = lang; r.continuous = true; r.interimResults = true;
  r.onresult = (e) => { fails = 0; if (rec !== r) return; for (let i = e.resultIndex; i < e.results.length; i++) up({ hear: e.results[i][0].transcript, final: e.results[i].isFinal }); };
  r.onerror = (e) => { if (/not-allowed|service|capture/.test(e.error)) { want = false; up({ error: e.error }); } else if (!/no-speech|aborted/.test(e.error) && ++fails > 4) { want = false; up({ error: e.error }); } show(); };
  r.onend = () => { if (rec === r) rec = null; setTimeout(listen, 300 + fails * 700); };
  try { r.start(); } catch { rec = null; }
}
const hush = () => { const r = rec; rec = null; r?.abort(); };
const best = (l) => speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-").startsWith(l)).sort((a, b) => /natural|online|google/i.test(b.name) - /natural|online|google/i.test(a.name))[0];
async function say(id, text, l) {
  saying = id; hush(); speechSynthesis.cancel(); show();
  for (let i = 0; i < 20 && !speechSynthesis.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100));
  for (const bit of text.match(/[^.!?\n]{1,180}(?:[.!?\n]+|\s|$)|\S{180}/g) || []) {
    if (saying !== id) return;
    await new Promise((ok) => { const u = new SpeechSynthesisUtterance(bit), v = best(l.slice(0, 2)); u.lang = l; if (v) u.voice = v; const t = setTimeout(ok, 3000 + bit.length * 130); u.onend = u.onerror = () => { clearTimeout(t); ok(); }; speechSynthesis.speak(u); });
  }
  if (saying !== id) return;
  saying = 0; show(); up({ spoken: id }); listen();
}
const ev = new EventSource("/ev?k=" + k);
ev.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.end) { ev.close(); hush(); speechSynthesis.cancel(); return window.close(); }
  if (m.say) return void say(m.id, m.say, m.lang);
  if (m.quiet) { saying = 0; speechSynthesis.cancel(); }
  if ("listen" in m) { want = m.listen; if (m.lang && m.lang !== lang) { lang = m.lang; hush(); } want ? listen() : hush(); show(); }
};
speechSynthesis.getVoices();
}
