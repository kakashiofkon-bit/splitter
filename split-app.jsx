import { useState, useEffect, useCallback, useRef } from "react";

// ─── Constants ───────────────────────────────────────────────────────────────
const COLORS = [
  "#1DB584","#E5484D","#3B82F6","#F59E0B","#8B5CF6",
  "#EC4899","#10B981","#F97316","#06B6D4","#6366F1","#84CC16","#EF4444"
];
const EMOJI_OPTIONS = ["🍽️","🍺","🏨","🚗","🛒","🎉","🧳","☕","🎮","🏖️","💡","🚌","🎵","🏋️","🍕","🥗","🍣","🛵","⚽","🎬"];
const STORAGE_KEY = "split-app-v1";
const PHP = (n) => "₱" + Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const colorFor = (people, id) => { const i = people.findIndex(p => p.id === id); return COLORS[i % COLORS.length]; };
const initials = (name) => name.trim().split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
let _nextId = Date.now();
const uid = () => ++_nextId;

// ─── Debt simplification ─────────────────────────────────────────────────────
function computeBalances(people, expenses) {
  const bal = {};
  people.forEach(p => bal[p.id] = 0);
  expenses.forEach(exp => {
    if (!bal.hasOwnProperty(exp.paidBy)) return;
    if (exp.isSettlement) {
      bal[exp.paidBy] = (bal[exp.paidBy] || 0) + exp.amount;
      const receiver = exp.settleReceiver;
      if (bal.hasOwnProperty(receiver)) bal[receiver] = (bal[receiver] || 0) - exp.amount;
    } else {
      const validSplitters = exp.splitters.filter(s => bal.hasOwnProperty(s));
      if (!validSplitters.length) return;
      const share = exp.amount / validSplitters.length;
      bal[exp.paidBy] = (bal[exp.paidBy] || 0) + exp.amount;
      validSplitters.forEach(sid => { bal[sid] = (bal[sid] || 0) - share; });
    }
  });
  return bal;
}

function simplifyDebts(bal) {
  const creditors = [], debtors = [];
  Object.entries(bal).forEach(([id, b]) => {
    const v = Math.round(b * 100) / 100;
    if (v > 0.005) creditors.push({ id: Number(id), amt: v });
    else if (v < -0.005) debtors.push({ id: Number(id), amt: -v });
  });
  creditors.sort((a, b) => b.amt - a.amt);
  debtors.sort((a, b) => b.amt - a.amt);
  const txns = [];
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const pay = Math.min(creditors[i].amt, debtors[j].amt);
    txns.push({ from: debtors[j].id, to: creditors[i].id, amount: Math.round(pay * 100) / 100 });
    creditors[i].amt = Math.round((creditors[i].amt - pay) * 100) / 100;
    debtors[j].amt = Math.round((debtors[j].amt - pay) * 100) / 100;
    if (creditors[i].amt < 0.005) i++;
    if (debtors[j].amt < 0.005) j++;
  }
  return txns;
}

function getPersonBreakdown(personId, people, expenses) {
  const lines = [];
  expenses.forEach(exp => {
    if (exp.isSettlement) {
      if (exp.paidBy === personId) {
        const to = people.find(p => p.id === exp.settleReceiver);
        lines.push({ id: exp.id, label: `Settlement → ${to?.name || "?"}`, effect: +exp.amount, emoji: "💸" });
      } else if (exp.settleReceiver === personId) {
        const from = people.find(p => p.id === exp.paidBy);
        lines.push({ id: exp.id, label: `Settlement from ${from?.name || "?"}`, effect: -exp.amount, emoji: "💸" });
      }
      return;
    }
    const validSplitters = exp.splitters.filter(s => people.some(p => p.id === s));
    const isPayer = exp.paidBy === personId;
    const isSplitter = validSplitters.includes(personId);
    if (!isPayer && !isSplitter) return;
    const share = exp.amount / validSplitters.length;
    let effect = 0;
    if (isPayer) effect += exp.amount;
    if (isSplitter) effect -= share;
    lines.push({ id: exp.id, label: exp.desc, effect: Math.round(effect * 100) / 100, emoji: exp.emoji || "🧾", isPayer, isSplitter, share, amount: exp.amount });
  });
  return lines;
}

// ─── Storage ──────────────────────────────────────────────────────────────────
async function loadData() {
  try {
    const r = await window.storage.get(STORAGE_KEY, true);
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}
async function saveData(data) {
  try { await window.storage.set(STORAGE_KEY, JSON.stringify(data), true); } catch {}
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const S = {
  bg: "#F7F7F5", surface: "#FFFFFF", border: "#E8E8E4",
  text: "#1A1A1A", muted: "#888880", accent: "#1DB584",
  accentHover: "#17A373", danger: "#E5484D", dangerLight: "#FFF0F0",
  pillBg: "#EEFAF5", pillText: "#0F7A56",
};

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Inter', sans-serif; background: ${S.bg}; color: ${S.text}; font-size: 14px; }
  input, select, button { font-family: inherit; }
  .avatar { width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;color:#fff;flex-shrink:0; }
  .avatar-sm { width:24px;height:24px;font-size:10px; }
  .chip { display:flex;align-items:center;gap:6px;padding:5px 10px 5px 7px;border-radius:50px;border:1.5px solid ${S.border};background:${S.bg};cursor:pointer;font-size:13px;font-weight:500;color:${S.muted};user-select:none;transition:all .12s; }
  .chip.sel { border-color:${S.accent};background:${S.pillBg};color:${S.pillText}; }
  .chip:hover { border-color:${S.accent}; }
  .chip-dot { width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:10px;color:#fff; }
  .btn { border:none;border-radius:8px;padding:8px 16px;font-size:14px;font-weight:600;cursor:pointer;transition:background .12s,opacity .12s; }
  .btn-primary { background:${S.accent};color:#fff; }
  .btn-primary:hover { background:${S.accentHover}; }
  .btn-primary:disabled { opacity:.4;cursor:not-allowed; }
  .btn-ghost { background:none;color:${S.accent};border:1.5px solid ${S.accent}; }
  .btn-ghost:hover { background:${S.pillBg}; }
  .btn-icon { background:none;border:none;cursor:pointer;color:${S.muted};padding:4px;border-radius:5px;display:flex;align-items:center;font-size:15px;transition:color .12s,background .12s; }
  .btn-icon:hover { color:${S.danger};background:${S.dangerLight}; }
  .field label { display:block;font-size:11px;font-weight:600;color:${S.muted};margin-bottom:5px;text-transform:uppercase;letter-spacing:.05em; }
  input[type=text],input[type=number],select { background:${S.bg};border:1px solid ${S.border};border-radius:8px;padding:8px 12px;font-size:14px;color:${S.text};width:100%;outline:none;transition:border-color .15s; }
  input:focus,select:focus { border-color:${S.accent};background:#fff; }
  select { appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23888' d='M6 8L1 3h10z'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;padding-right:28px; }
  .card { background:${S.surface};border:1px solid ${S.border};border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.06);overflow:hidden; }
  .card-header { padding:13px 18px;border-bottom:1px solid ${S.border};font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:${S.muted};display:flex;align-items:center;justify-content:space-between; }
  .tag { display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;background:${S.pillBg};color:${S.pillText};padding:2px 8px;border-radius:50px; }
  .divider { border:none;border-top:1px solid ${S.border}; }
  .empty { padding:24px;text-align:center;color:${S.muted};font-size:13px; }
  .toast { position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1A1A1A;color:#fff;padding:10px 20px;border-radius:50px;font-size:13px;font-weight:500;z-index:9999;pointer-events:none;transition:opacity .3s; }
  .overlay { position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:200;display:flex;align-items:flex-end;justify-content:center; }
  @media(min-width:600px){.overlay{align-items:center;}}
  .drawer { background:#fff;border-radius:20px 20px 0 0;width:100%;max-width:520px;max-height:85vh;overflow-y:auto;padding:24px; }
  @media(min-width:600px){.drawer{border-radius:16px;}}
  .drawer-handle { width:40px;height:4px;background:${S.border};border-radius:2px;margin:0 auto 20px; }
`;

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [people, setPeople] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState(null);
  const [editingExp, setEditingExp] = useState(null);     // expense being edited
  const [breakdownPerson, setBreakdownPerson] = useState(null); // person id for breakdown drawer
  const [newName, setNewName] = useState("");
  const [form, setForm] = useState({ desc: "", amount: "", paidBy: "", emoji: "🍽️", splitters: new Set() });
  const [emojiPicker, setEmojiPicker] = useState(false);
  const [editEmojiPicker, setEditEmojiPicker] = useState(false);
  const saveTimeout = useRef(null);

  // Load
  useEffect(() => {
    loadData().then(d => {
      if (d) {
        setPeople(d.people || []);
        setExpenses((d.expenses || []).map(e => ({ ...e, splitters: Array.isArray(e.splitters) ? e.splitters : [] })));
      }
      setLoaded(true);
    });
  }, []);

  // Save (debounced)
  const persist = useCallback((p, e) => {
    clearTimeout(saveTimeout.current);
    saveTimeout.current = setTimeout(() => saveData({ people: p, expenses: e }), 600);
  }, []);

  useEffect(() => { if (loaded) persist(people, expenses); }, [people, expenses, loaded, persist]);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2200); };

  // Default splitters to all people when people changes
  useEffect(() => {
    setForm(f => ({ ...f, splitters: new Set(people.map(p => p.id)) }));
  }, [people.length]);

  // ── People ─────────────────────────────────────────────────────────────────
  const addPerson = () => {
    const name = newName.trim();
    if (!name) return;
    const id = uid();
    setPeople(prev => [...prev, { id, name }]);
    setNewName("");
    showToast(`${name} added`);
  };

  const removePerson = (id) => {
    if (!confirm("Remove this person? Their expenses will also be removed.")) return;
    setPeople(prev => prev.filter(p => p.id !== id));
    setExpenses(prev => prev.filter(e => e.paidBy !== id && !e.splitters.includes(id)));
  };

  // ── Form ───────────────────────────────────────────────────────────────────
  const toggleFormSplitter = (id) => {
    setForm(f => {
      const s = new Set(f.splitters);
      s.has(id) ? s.delete(id) : s.add(id);
      return { ...f, splitters: s };
    });
  };

  const addExpense = () => {
    const desc = form.desc.trim();
    const amount = parseFloat(form.amount);
    const paidBy = Number(form.paidBy) || (people[0]?.id);
    const splitters = [...form.splitters].filter(id => people.some(p => p.id === id));
    if (!desc) return showToast("Enter a description");
    if (!amount || amount <= 0) return showToast("Enter a valid amount");
    if (!paidBy) return showToast("Select who paid");
    if (!splitters.length) return showToast("Select at least one person to split");
    const exp = { id: uid(), desc, amount, paidBy, splitters, emoji: form.emoji, date: Date.now() };
    setExpenses(prev => [...prev, exp]);
    setForm(f => ({ ...f, desc: "", amount: "", emoji: "🍽️" }));
    showToast("Expense added");
  };

  // ── Edit expense ───────────────────────────────────────────────────────────
  const startEdit = (exp) => {
    setEditingExp({ ...exp, splitters: new Set(exp.splitters), amount: String(exp.amount) });
  };

  const saveEdit = () => {
    const e = editingExp;
    const amount = parseFloat(e.amount);
    const splitters = [...e.splitters].filter(id => people.some(p => p.id === id));
    if (!e.desc.trim()) return showToast("Enter a description");
    if (!amount || amount <= 0) return showToast("Enter a valid amount");
    if (!splitters.length) return showToast("Select at least one splitter");
    setExpenses(prev => prev.map(x => x.id === e.id
      ? { ...x, desc: e.desc.trim(), amount, emoji: e.emoji, splitters, paidBy: Number(e.paidBy) }
      : x));
    setEditingExp(null);
    showToast("Expense updated");
  };

  // ── Settle ─────────────────────────────────────────────────────────────────
  const settleUp = (fromId, toId, amount) => {
    const from = people.find(p => p.id === fromId)?.name;
    const to = people.find(p => p.id === toId)?.name;
    if (!confirm(`Mark ${from} paid ${PHP(amount)} to ${to}?`)) return;
    setExpenses(prev => [...prev, {
      id: uid(), desc: `${from} paid ${to}`, amount, paidBy: fromId,
      settleReceiver: toId, splitters: [fromId, toId], emoji: "💸", isSettlement: true, date: Date.now()
    }]);
    showToast("Settlement recorded");
  };

  // ── Derived ────────────────────────────────────────────────────────────────
  const bal = computeBalances(people, expenses);
  const txns = simplifyDebts(bal);
  const totalSpend = expenses.filter(e => !e.isSettlement).reduce((s, e) => s + e.amount, 0);

  // ── Breakdown data ─────────────────────────────────────────────────────────
  const breakdownLines = breakdownPerson ? getPersonBreakdown(breakdownPerson, people, expenses) : [];
  const breakdownPersonObj = people.find(p => p.id === breakdownPerson);

  if (!loaded) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", color: S.muted }}>
      Loading…
    </div>
  );

  return (
    <>
      <style>{css}</style>

      {/* Header */}
      <div style={{ background: S.surface, borderBottom: `1px solid ${S.border}`, padding: "0 20px", height: 54, display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ fontWeight: 700, fontSize: 17, color: S.accent, letterSpacing: "-0.5px" }}>✦ Split</div>
        <span className="tag">✓ Simplify On · Shared</span>
      </div>

      {/* Layout */}
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "20px 14px", display: "flex", flexDirection: "column", gap: 18 }}>

        {/* ── People ── */}
          <div className="card">
            <div className="card-header">
              People
              <span style={{ fontWeight: 700, color: S.text, fontSize: 14 }}>{people.length}</span>
            </div>

            {/* List */}
            <div style={{ padding: 8 }}>
              {people.length === 0 && <div className="empty">No people yet.</div>}
              {people.map(p => {
                const b = Math.round((bal[p.id] || 0) * 100) / 100;
                const cls = b > 0.005 ? S.accent : b < -0.005 ? S.danger : S.muted;
                const label = b > 0.005 ? `+${PHP(b)}` : b < -0.005 ? `-${PHP(b)}` : "even";
                return (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", borderRadius: 8 }}>
                    <div className="avatar" style={{ background: colorFor(people, p.id) }}>{initials(p.name)}</div>
                    <div style={{ flex: 1, fontWeight: 500, fontSize: 13 }}>{p.name}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: cls }}>{label}</div>
                    <button className="btn-icon" onClick={() => removePerson(p.id)} title="Remove">✕</button>
                  </div>
                );
              })}
            </div>

            {/* Add person */}
            <div style={{ padding: 10, borderTop: `1px solid ${S.border}`, display: "flex", gap: 6 }}>
              <input type="text" placeholder="Add name…" value={newName} maxLength={30}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addPerson()} />
              <button className="btn btn-primary" onClick={addPerson} style={{ whiteSpace: "nowrap", padding: "8px 12px" }}>Add</button>
            </div>
          </div>

        {/* ── Rest of sections (was "Right") ── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>

          {/* Add Expense */}
          <div className="card">
            <div className="card-header">Add Expense</div>
            {people.length < 2
              ? <div style={{ padding: 16 }}>
                  <div style={{ background: "#FFF9EC", border: "1px dashed #F0C040", borderRadius: 8, color: "#7A6020", fontSize: 13, padding: "12px 16px", textAlign: "center" }}>
                    Add at least 2 people to start.
                  </div>
                </div>
              : <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
                  {/* Row 1: emoji + desc + amount */}
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <div className="field">
                      <label>Icon</label>
                      <div style={{ position: "relative" }}>
                        <button onClick={() => setEmojiPicker(v => !v)}
                          style={{ background: S.bg, border: `1px solid ${S.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 20, cursor: "pointer", display: "block" }}>
                          {form.emoji}
                        </button>
                        {emojiPicker && (
                          <div style={{ position: "absolute", top: "110%", left: 0, zIndex: 50, background: "#fff", border: `1px solid ${S.border}`, borderRadius: 10, padding: 10, display: "flex", flexWrap: "wrap", gap: 6, width: 220, boxShadow: "0 4px 20px rgba(0,0,0,.12)" }}>
                            {EMOJI_OPTIONS.map(em => (
                              <button key={em} onClick={() => { setForm(f => ({ ...f, emoji: em })); setEmojiPicker(false); }}
                                style={{ background: form.emoji === em ? S.pillBg : "none", border: "none", cursor: "pointer", fontSize: 20, borderRadius: 6, padding: 4 }}>{em}</button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="field" style={{ flex: 1 }}>
                      <label>Description</label>
                      <input type="text" placeholder="e.g. Dinner, Hotel…" value={form.desc} maxLength={60}
                        onChange={e => setForm(f => ({ ...f, desc: e.target.value }))}
                        onKeyDown={e => e.key === "Enter" && addExpense()} />
                    </div>
                    <div className="field" style={{ maxWidth: 120 }}>
                      <label>Amount</label>
                      <div style={{ position: "relative" }}>
                        <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: S.muted, fontSize: 13, pointerEvents: "none" }}>₱</span>
                        <input type="number" placeholder="0.00" min="0" step="0.01" value={form.amount}
                          style={{ paddingLeft: 22 }}
                          onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
                      </div>
                    </div>
                  </div>

                  {/* Paid by */}
                  <div className="field">
                    <label>Paid by</label>
                    <select value={form.paidBy || people[0]?.id} onChange={e => setForm(f => ({ ...f, paidBy: e.target.value }))}>
                      {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>

                  {/* Split between */}
                  <div className="field">
                    <label>Split between</label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                      {people.map(p => (
                        <div key={p.id} className={`chip ${form.splitters.has(p.id) ? "sel" : ""}`} onClick={() => toggleFormSplitter(p.id)}>
                          <div className="chip-dot" style={{ background: colorFor(people, p.id) }}>{initials(p.name)}</div>
                          {p.name}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button className="btn btn-ghost" onClick={() => setForm(f => ({ ...f, desc: "", amount: "", emoji: "🍽️", splitters: new Set(people.map(p => p.id)) }))}>Clear</button>
                    <button className="btn btn-primary" onClick={addExpense}>Add Expense</button>
                  </div>
                </div>
            }
          </div>

          {/* Expenses list */}
          <div className="card">
            <div className="card-header">
              Expenses
              <span style={{ fontWeight: 700, color: S.text, fontSize: 14 }}>{PHP(totalSpend)}</span>
            </div>
            {expenses.length === 0
              ? <div className="empty">No expenses yet.</div>
              : <div style={{ padding: 8 }}>
                  {[...expenses].reverse().map((exp, idx) => {
                    const payer = people.find(p => p.id === exp.paidBy);
                    const splitNames = exp.splitters.map(s => people.find(p => p.id === s)?.name).filter(Boolean).join(", ");
                    const share = !exp.isSettlement && exp.splitters.length ? PHP(exp.amount / exp.splitters.length) : null;
                    return (
                      <div key={exp.id}>
                        {idx > 0 && <hr className="divider" style={{ margin: "2px 0" }} />}
                        <div style={{ display: "grid", gridTemplateColumns: "40px 1fr auto", gap: 10, alignItems: "center", padding: "10px 8px", borderRadius: 8, cursor: "pointer", transition: "background .12s" }}
                          onClick={() => !exp.isSettlement && startEdit(exp)}
                          onMouseEnter={e => !exp.isSettlement && (e.currentTarget.style.background = S.bg)}
                          onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                          <div style={{ width: 36, height: 36, background: S.pillBg, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>{exp.emoji || "🧾"}</div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{exp.desc}</div>
                            <div style={{ fontSize: 12, color: S.muted, marginTop: 1 }}>
                              {payer ? <><span style={{ fontWeight: 600, color: colorFor(people, payer.id) }}>{payer.name}</span> paid</> : "?"}
                              {!exp.isSettlement && <> · {splitNames}{share && ` · ${share}/ea`}</>}
                            </div>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontWeight: 700, fontSize: 15 }}>{PHP(exp.amount)}</div>
                            {!exp.isSettlement && <div style={{ fontSize: 11, color: S.muted, marginTop: 2 }}>tap to edit</div>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
            }
          </div>

          {/* Settlements */}
          <div className="card">
            <div className="card-header">
              Who Pays Who
              <span className="tag">Simplified</span>
            </div>
            {people.length < 2
              ? <div className="empty">Add at least 2 people.</div>
              : txns.length === 0
              ? <div style={{ padding: 24, textAlign: "center" }}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>🎉</div>
                  <div style={{ color: S.muted, fontSize: 13 }}>Everyone is settled up!</div>
                </div>
              : <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                  {txns.map((t, i) => {
                    const from = people.find(p => p.id === t.from);
                    const to = people.find(p => p.id === t.to);
                    if (!from || !to) return null;
                    return (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: S.bg, borderRadius: 9, border: `1px solid ${S.border}` }}>
                        <button title={`See ${from.name}'s breakdown`} onClick={() => setBreakdownPerson(from.id)}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", gap: 6 }}>
                          <div className="avatar" style={{ background: colorFor(people, from.id) }}>{initials(from.name)}</div>
                          <span style={{ fontWeight: 600, fontSize: 13, color: S.text, textDecoration: "underline dotted", textUnderlineOffset: 3 }}>{from.name}</span>
                        </button>
                        <span style={{ color: S.muted, fontSize: 16 }}>→</span>
                        <button title={`See ${to.name}'s breakdown`} onClick={() => setBreakdownPerson(to.id)}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", gap: 6 }}>
                          <div className="avatar" style={{ background: colorFor(people, to.id) }}>{initials(to.name)}</div>
                          <span style={{ fontWeight: 600, fontSize: 13, color: S.text, textDecoration: "underline dotted", textUnderlineOffset: 3 }}>{to.name}</span>
                        </button>
                        <div style={{ marginLeft: "auto", fontWeight: 700, fontSize: 14, color: S.accent, background: S.pillBg, padding: "3px 10px", borderRadius: 50 }}>{PHP(t.amount)}</div>
                        <button className="btn" style={{ background: "none", border: `1.5px solid ${S.border}`, color: S.muted, fontSize: 12, padding: "5px 10px", borderRadius: 7 }}
                          onClick={() => settleUp(t.from, t.to, t.amount)}>Mark Paid</button>
                      </div>
                    );
                  })}
                </div>
            }
          </div>
      </div>

      {/* ── Edit Expense Drawer ── */}
      {editingExp && (
        <div className="overlay" onClick={() => setEditingExp(null)}>
          <div className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-handle" />
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 18 }}>Edit Expense</div>

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <div className="field">
                  <label>Icon</label>
                  <div style={{ position: "relative" }}>
                    <button onClick={() => setEditEmojiPicker(v => !v)}
                      style={{ background: S.bg, border: `1px solid ${S.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 20, cursor: "pointer" }}>
                      {editingExp.emoji}
                    </button>
                    {editEmojiPicker && (
                      <div style={{ position: "absolute", top: "110%", left: 0, zIndex: 50, background: "#fff", border: `1px solid ${S.border}`, borderRadius: 10, padding: 10, display: "flex", flexWrap: "wrap", gap: 6, width: 220, boxShadow: "0 4px 20px rgba(0,0,0,.12)" }}>
                        {EMOJI_OPTIONS.map(em => (
                          <button key={em} onClick={() => { setEditingExp(e => ({ ...e, emoji: em })); setEditEmojiPicker(false); }}
                            style={{ background: editingExp.emoji === em ? S.pillBg : "none", border: "none", cursor: "pointer", fontSize: 20, borderRadius: 6, padding: 4 }}>{em}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Description</label>
                  <input type="text" value={editingExp.desc} maxLength={60}
                    onChange={e => setEditingExp(x => ({ ...x, desc: e.target.value }))} />
                </div>
                <div className="field" style={{ maxWidth: 120 }}>
                  <label>Amount</label>
                  <div style={{ position: "relative" }}>
                    <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: S.muted, fontSize: 13, pointerEvents: "none" }}>₱</span>
                    <input type="number" min="0" step="0.01" value={editingExp.amount} style={{ paddingLeft: 22 }}
                      onChange={e => setEditingExp(x => ({ ...x, amount: e.target.value }))} />
                  </div>
                </div>
              </div>

              <div className="field">
                <label>Paid by</label>
                <select value={editingExp.paidBy} onChange={e => setEditingExp(x => ({ ...x, paidBy: Number(e.target.value) }))}>
                  {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>

              <div className="field">
                <label>Split between</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                  {people.map(p => (
                    <div key={p.id} className={`chip ${editingExp.splitters.has(p.id) ? "sel" : ""}`}
                      onClick={() => setEditingExp(x => {
                        const s = new Set(x.splitters);
                        s.has(p.id) ? s.delete(p.id) : s.add(p.id);
                        return { ...x, splitters: s };
                      })}>
                      <div className="chip-dot" style={{ background: colorFor(people, p.id) }}>{initials(p.name)}</div>
                      {p.name}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, justifyContent: "space-between", paddingTop: 4 }}>
                <button className="btn" style={{ background: S.dangerLight, color: S.danger, border: "none" }}
                  onClick={() => {
                    if (!confirm("Delete this expense?")) return;
                    setExpenses(prev => prev.filter(e => e.id !== editingExp.id));
                    setEditingExp(null);
                    showToast("Expense deleted");
                  }}>Delete</button>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-ghost" onClick={() => setEditingExp(null)}>Cancel</button>
                  <button className="btn btn-primary" onClick={saveEdit}>Save</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Breakdown Drawer ── */}
      {breakdownPerson && breakdownPersonObj && (
        <div className="overlay" onClick={() => setBreakdownPerson(null)}>
          <div className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-handle" />
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
              <div className="avatar" style={{ background: colorFor(people, breakdownPersonObj.id), width: 40, height: 40, fontSize: 15 }}>
                {initials(breakdownPersonObj.name)}
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 17 }}>{breakdownPersonObj.name}</div>
                <div style={{ fontSize: 13, color: S.muted }}>Balance breakdown</div>
              </div>
              <div style={{ marginLeft: "auto", fontWeight: 700, fontSize: 16, color: (bal[breakdownPerson] || 0) >= 0 ? S.accent : S.danger }}>
                {(bal[breakdownPerson] || 0) >= 0 ? "+" : ""}{PHP(bal[breakdownPerson] || 0)}
              </div>
            </div>

            {breakdownLines.length === 0
              ? <div className="empty">No expenses involving {breakdownPersonObj.name}.</div>
              : <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {breakdownLines.map((line, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: S.bg, borderRadius: 8 }}>
                      <div style={{ fontSize: 18, width: 30, textAlign: "center" }}>{line.emoji}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{line.label}</div>
                        {!line.isSettlement && line.isPayer && line.isSplitter && (
                          <div style={{ fontSize: 11, color: S.muted }}>Paid {PHP(line.amount)} · own share {PHP(line.share)}</div>
                        )}
                        {!line.isSettlement && line.isPayer && !line.isSplitter && (
                          <div style={{ fontSize: 11, color: S.muted }}>Paid full amount</div>
                        )}
                        {!line.isSettlement && !line.isPayer && line.isSplitter && (
                          <div style={{ fontSize: 11, color: S.muted }}>Share: {PHP(line.share)}</div>
                        )}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: line.effect >= 0 ? S.accent : S.danger }}>
                        {line.effect >= 0 ? "+" : ""}{PHP(line.effect)}
                      </div>
                    </div>
                  ))}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 12px 4px", borderTop: `1px solid ${S.border}`, marginTop: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 13, color: S.muted }}>Net balance</span>
                    <span style={{ fontWeight: 700, fontSize: 16, color: (bal[breakdownPerson] || 0) >= 0 ? S.accent : S.danger }}>
                      {(bal[breakdownPerson] || 0) >= 0 ? "+" : ""}{PHP(bal[breakdownPerson] || 0)}
                    </span>
                  </div>
                </div>
            }

            <button className="btn btn-ghost" style={{ width: "100%", marginTop: 16 }} onClick={() => setBreakdownPerson(null)}>Close</button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
