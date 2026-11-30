import { useState } from 'react';
import { releaseFromGoal, unrelease } from '../bag';
import { accountBalance, addMonthsYm, cutOf, firstPaymentMonth, ledgerStatus, money, monthLabel, planStatus, splitAt, stmtMonthAt, today, ym } from '../calc';
import { remove, save } from '../store';
import { CAT_HINT, CAT_ICON, EXPENSE_CATS, INCOME_CATS, Txn, TxnType, catLabel, normCat } from '../types';
import { Card, Data, Empty, Field, num, ownerLabel } from '../ui';

const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function Movements({ d }: { d: Data }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TxnType>('expense');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('');
  const [catErr, setCatErr] = useState(false);
  const [note, setNote] = useState('');
  const [shared, setShared] = useState(false);
  const [payer, setPayer] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [goalId, setGoalId] = useState('');
  const [markPlans, setMarkPlans] = useState(true);
  const [filterAcc, setFilterAcc] = useState('');
  const [savePct, setSavePct] = useState('50');
  const [loanPerson, setLoanPerson] = useState('');
  const [collectId, setCollectId] = useState('');
  // al elegir una cuenta de deudas, el egreso es algo que pago otra persona y yo le debo (aparece en "Yo debo")
  const [owedPerson, setOwedPerson] = useState('Iván');
  const [owedMonths, setOwedMonths] = useState('1');
  const [owedFirst, setOwedFirst] = useState(addMonthsYm(ym(new Date()), 1));
  const [owedCard, setOwedCard] = useState('');

  // cuentas disponibles: las mias y las de la casa (sin importar el filtro)
  const accs = d.allAccounts.filter(a => a.owner === d.me || a.owner === null);
  const accName = (id?: string) => d.allAccounts.find(a => a.id === id)?.data.name ?? '—';
  const cats = type === 'income' ? INCOME_CATS : EXPENSE_CATS;

  const selectedAcc = accs.find(a => a.id === (accountId || accs[0]?.id));
  const isDebtAcc = (a?: (typeof accs)[number]) => !!a && a.data.type === 'other' && (/deuda/i.test(a.data.name) || a.data.initial < 0);
  const debtAcc = isDebtAcc(selectedAcc) ? selectedAcc : undefined;
  const knownPersons = [...new Set(d.ledger.map(l => l.data.person))];
  const useOwed = !editId && type === 'expense' && !shared && !!debtAcc;

  const rows = d.txns
    .filter(t => t.data.date.startsWith(month))
    .filter(t => !filterAcc || t.data.accountId === filterAcc || t.data.toAccountId === filterAcc)
    .sort((a, b) => b.data.date.localeCompare(a.data.date));

  // resumen de la cuenta filtrada, para conciliar contra la app del banco
  const fAcc = filterAcc ? d.allAccounts.find(a => a.id === filterAcc) : undefined;
  const fSum = fAcc ? (() => {
    let inn = 0, out = 0, adj = 0;
    for (const t of rows) {
      const x = t.data;
      if (x.type === 'income' && x.accountId === fAcc.id) inn += x.amount;
      if (x.type === 'expense' && x.accountId === fAcc.id) out += x.amount;
      if (x.type === 'adjust' && x.accountId === fAcc.id) adj += x.amount;
      if ((x.type === 'loan' || x.type === 'payout') && x.accountId === fAcc.id) out += x.amount;
      if (x.type === 'collect' && x.accountId === fAcc.id) inn += x.amount;
      if (x.type === 'transfer') { if (x.accountId === fAcc.id) out += x.amount; if (x.toAccountId === fAcc.id) inn += x.amount; }
    }
    return { inn, out, adj, balance: accountBalance(fAcc, d.allTxns, d.allPlans, d.oweLeft) };
  })() : null;

  function resetForm() {
    setEditId(null); setOpen(false); setCatErr(false); setAmount(''); setNote(''); setCategory(''); setToAccountId(''); setAccountId('');
    setShared(false); setPayer(''); setDate(today()); setType('expense'); setGoalId(''); setSavePct('50'); setLoanPerson(''); setCollectId('');
  }

  function startEdit(t: (typeof rows)[number]) {
    setEditId(t.id); setOpen(true);
    setType(t.data.type); setAmount(String(t.data.amount)); setDate(t.data.date);
    setAccountId(t.data.accountId); setToAccountId(t.data.toAccountId ?? '');
    setCategory(t.data.type === 'transfer' || t.data.type === 'adjust' ? '' : t.data.type === 'expense' ? normCat(t.data.category) : t.data.category);
    setNote(t.data.note); setShared(t.owner === null); setPayer(t.data.paidBy ?? ''); setGoalId(t.data.goalId ?? ''); setSavePct(String(t.data.savePct ?? 50));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const [toM, setToM] = useState<null | { id: string; months: string; goalId: string }>(null);
  function toPlan(t: (typeof rows)[number]) { setToM({ id: t.id, months: '', goalId: t.data.goalId ?? '' }); }
  function finishToPlan() {
    if (!toM) return;
    const t = rows.find(x => x.id === toM.id);
    const n = parseInt(toM.months, 10);
    if (!t || !n || n < 2) return;
    const acc = d.allAccounts.find(a => a.id === t.data.accountId);
    const firstMonth = acc?.data.cutDay && acc.data.payDay ? firstPaymentMonth(t.data.date, cutOf(acc.data)!, acc.data.payDay) : t.data.date.slice(0, 7);
    save('plan', { description: t.data.note || t.data.category, total: t.data.amount, months: n, startDate: t.data.date, firstMonth, paid: [], accountId: t.data.accountId, category: t.data.category, paidBy: t.data.paidBy, txnId: t.id, goalId: toM.goalId || undefined }, t.owner);
    setToM(null);
  }

  const planOf = (txnId: string) => d.allPlans.find(p => p.data.txnId === txnId);

  function submitOwed() {
    const mine = num(amount);
    if (!mine || !debtAcc || !owedPerson.trim()) return;
    if (!category) { setCatErr(true); return; }
    const concept = note.trim() || category;
    const cat = category;
    // el gasto cuenta como mio (mi parte) y aumenta mi deuda
    const months = Math.max(1, Math.round(num(owedMonths)));
    let lid = '';
    if (months > 1) {
      lid = save('ledger', { person: owedPerson.trim(), dir: 'owe', concept, card: owedCard.trim() || undefined, kind: 'installments', monthly: Math.round((mine / months) * 100) / 100, months, firstMonth: owedFirst, paid: [] }, d.me);
    } else {
      lid = save('ledger', { person: owedPerson.trim(), dir: 'owe', concept, kind: 'lump', amount: mine, settled: 0 }, d.me);
    }
    // el gasto cuenta como mio (mi parte) y aumenta mi deuda; su pago se cuenta por mensualidades
    save('txn', { type: 'expense', amount: mine, date, accountId: debtAcc.id, category: cat, note: `${concept} (pago ${owedPerson.trim()})`, ledgerId: lid } as Txn, d.me);
    setAmount(''); setNote(''); setOpen(false);
  }

  function submit() {
    if (useOwed) return submitOwed();
    const amt = num(amount);
    const acc = accountId || accs[0]?.id;
    if (!amt || !acc) return;
    if (type === 'expense' && !category) { setCatErr(true); return; }
    // prestar y cobrar son movimientos entre la cuenta y "por cobrar": ni gasto ni ingreso
    if (!editId && type === 'loan') {
      const who = loanPerson.trim() || 'Persona';
      const lid = save('ledger', { person: who, dir: 'owed', concept: note.trim() || 'Prestamo', kind: 'lump', amount: amt, settled: 0 }, d.me);
      save('txn', { type: 'loan', amount: amt, date, accountId: acc, category: 'Prestamo', note: `${note.trim() || 'Prestamo'} · ${who}`, ledgerId: lid } as Txn, d.me);
      resetForm(); return;
    }
    if (!editId && type === 'collect') {
      const item = d.ledger.find(l => l.id === collectId);
      if (!item) return;
      save('ledger', { ...item.data, settled: (item.data.settled ?? 0) + amt }, d.me, item.id);
      save('txn', { type: 'collect', amount: amt, date, accountId: acc, category: 'Cobro', note: `${item.data.concept} · ${item.data.person}`, ledgerId: item.id } as Txn, d.me);
      resetForm(); return;
    }
    const t: Txn = {
      type, amount: amt, date, accountId: acc,
      toAccountId: type === 'transfer' ? (toAccountId || accs.find(a => a.id !== acc)?.id) : undefined,
      category: type === 'transfer' ? 'Transferencia' : type === 'adjust' ? 'Ajuste' : (category || cats[cats.length - 1]),
      note: note.trim(),
      paidBy: shared ? (payer || d.myKey || d.people[0]?.key || d.me) : undefined,
      goalId: type === 'expense' && goalId ? goalId : undefined
    };
    if (type === 'income' && t.category !== 'Nomina' && t.category !== 'Reembolso') t.savePct = Math.max(0, Math.min(100, num(savePct)));
    const tid = save('txn', t, shared ? null : d.me, editId ?? undefined);
    if (t.goalId) releaseFromGoal(d, 'txn:' + tid, t.goalId, amt, t.note || t.category, date); else unrelease(d, 'txn:' + tid);
    if (!editId && payInfo && markPlans) for (const x of payInfo.plansDue) {
      save('plan', { ...x.p.data, paid: [...new Set([...(x.p.data.paid ?? []), payMonth])].sort() }, x.p.owner, x.p.id);
      if (x.p.data.goalId) releaseFromGoal(d, `${x.p.id}:${payMonth}`, x.p.data.goalId, x.st.monthly, x.p.data.description);
    }
    if (!editId && payInfo && markPlans) for (const x of payInfo.others) if (!x.l.data.bankThrough || x.l.data.bankThrough < payMonth) save('ledger', { ...x.l.data, bankThrough: payMonth }, d.me, x.l.id);
    const linked = editId ? planOf(editId) : undefined;
    if (linked) save('plan', { ...linked.data, total: amt, startDate: date, description: t.note || t.category, category: t.category, accountId: acc }, linked.owner, linked.id);
    resetForm();
  }

  // pago de tarjeta: que parte son mensualidades de este mes y cual es el resto (lo calcula la app)
  const payTo = type === 'transfer' && !editId ? d.allAccounts.find(a => a.id === toAccountId) : undefined;
  const payMonth = stmtMonthAt(date, payTo?.data.cutDay);  // el pago cubre el estado de cuenta del ultimo corte
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const payInfo = payTo && payTo.data.type === 'credit' ? (() => {
    const plansDue = d.allPlans.filter(p => (p.data.cardId ?? p.data.accountId) === payTo.id).map(p => ({ p, st: planStatus(p.data, payMonth) })).filter(x => x.st.due && !x.st.paidThisMonth);
    const others = d.ledger.filter(l => l.data.dir === 'owed' && l.data.card && norm(l.data.card) === norm(payTo.data.name)).map(l => ({ l, st: ledgerStatus(l.data, payMonth) })).filter(x => x.st.due);
    const sumPlans = plansDue.reduce((a, x) => a + x.st.monthly, 0);
    const sumOthers = others.reduce((a, x) => a + x.st.monthly, 0);
    return { plansDue, others, sumPlans, sumOthers };
  })() : null;

  return (
    <>
      <div className="month-nav">
        <button onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <b>{month}</b>
        <button onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        <button className="primary" onClick={() => { if (open) resetForm(); else { if (filterAcc) setAccountId(filterAcc); setOpen(true); } }}>{open ? 'Cerrar' : '+ Nuevo'}</button>
      </div>

      {toM && (
        <Card title="Pasar este gasto a meses">
          <Field label="¿A cuantos meses?"><input inputMode="numeric" value={toM.months} onChange={e => setToM({ ...toM, months: e.target.value })} placeholder="12" /></Field>
          {d.goals.length > 0 && (
            <>
              <label className="check"><input type="checkbox" checked={toM.goalId !== ''} onChange={e => setToM({ ...toM, goalId: e.target.checked ? d.goals[0].id : '' })} /> Pagar con una meta (las mensualidades no restan de mi libre)</label>
              {toM.goalId !== '' && (
                <Field label="Meta">
                  <select value={toM.goalId} onChange={e => setToM({ ...toM, goalId: e.target.value })}>
                    {d.goals.map(g => <option key={g.id} value={g.id}>{g.data.name}</option>)}
                  </select>
                </Field>
              )}
            </>
          )}
          <div className="row-actions" style={{ justifyContent: 'flex-start', gap: 8 }}><button className="primary" onClick={finishToPlan} disabled={!(parseInt(toM.months, 10) >= 2)}>Pasar a meses</button><button onClick={() => setToM(null)}>Cancelar</button></div>
        </Card>
      )}

      <div className="filterbar">
        <select value={filterAcc} onChange={e => setFilterAcc(e.target.value)}>
          <option value="">Todas las cuentas</option>
          {accs.map(a => <option key={a.id} value={a.id}>{a.data.name}</option>)}
        </select>
      </div>

      {fAcc && fSum && (
        <Card title={`${fAcc.data.name} · conciliacion`}>
          <div className="row"><small>{fAcc.data.type === 'credit' ? 'Deuda segun la app' : 'Saldo segun la app'} (hoy)</small><b className={fSum.balance < 0 ? 'neg' : ''}>{fAcc.data.type === 'credit' && fSum.balance < 0 ? money(-fSum.balance) : money(fSum.balance)}</b></div>
          <div className="row"><small>Entradas del mes</small><span className="pos">{money(fSum.inn)}</span></div>
          <div className="row"><small>Salidas del mes</small><span className="neg">{money(fSum.out)}</span></div>
          {fSum.adj !== 0 && <div className="row"><small>Ajustes del mes</small><span>{money(fSum.adj)}</span></div>}
          <p className="hint">Compara con tu app del banco. Si no coincide, revisa que la lista tenga todo lo que aparece en el estado de cuenta; lo que falte, lo registras aqui.</p>
        </Card>
      )}

      {open && (
        <Card title={editId ? 'Editar movimiento' : 'Nuevo movimiento'}>
          {accs.length === 0 && <p className="error">Primero crea una cuenta en la pestana Cuentas.</p>}
          <div className="seg">
            {(['expense', 'income', 'transfer', 'loan', 'collect', 'adjust'] as TxnType[]).map(k => (
              <button key={k} className={type === k ? 'on' : ''} onClick={() => { setType(k); setCategory(''); setCatErr(false); }}>
                {k === 'expense' ? 'Egreso' : k === 'income' ? 'Ingreso' : k === 'transfer' ? 'Transfer. / pago tarjeta' : k === 'loan' ? 'Prestamo' : k === 'collect' ? 'Cobro' : 'Ajuste'}
              </button>
            ))}
          </div>
          <Field label="Concepto (que fue: tacos, uber, renta…)"><input list="conceptos" value={note} onChange={e => setNote(e.target.value)} placeholder="Concepto" /><datalist id="conceptos">{[...new Set(d.allTxns.map(t => t.data.note).filter(n => n && n.length < 40))].slice(0, 300).map(n => <option key={n} value={n} />)}</datalist></Field>
          <Field label={type === 'adjust' ? 'Monto del ajuste (+ suma, - resta al saldo)' : 'Monto'}><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" /></Field>
          <Field label="Fecha"><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Field label={type === 'transfer' ? 'Desde la cuenta' : 'Cuenta'}>
            <select value={accountId || accs[0]?.id || ''} onChange={e => setAccountId(e.target.value)}>
              {accs.map(a => <option key={a.id} value={a.id}>{a.data.name} ({ownerLabel(a.owner)})</option>)}
            </select>
          </Field>
          {type === 'transfer' && (
            <Field label="Hacia la cuenta (para pagar una tarjeta, elige la tarjeta)">
              <select value={toAccountId} onChange={e => setToAccountId(e.target.value)}>
                <option value="">— elegir —</option>
                {accs.map(a => <option key={a.id} value={a.id}>{a.data.name}</option>)}
              </select>
            </Field>
          )}
          {payInfo && (payInfo.plansDue.length + payInfo.others.length) > 0 && (
            <div className="settle">
              <small>MENSUALIDADES DE {monthLabel(payMonth).toUpperCase()} EN {payTo!.data.name.toUpperCase()}</small>
              {payInfo.plansDue.map(x => <div key={x.p.id} className="row"><small>{x.p.data.description}</small><span>{money(x.st.monthly)}</span></div>)}
              {payInfo.others.map(x => <div key={x.l.id} className="row"><small>{x.l.data.concept} ({x.l.data.person}; te lo deben)</small><span>{money(x.st.monthly)}</span></div>)}
              <div className="row"><small>Total de mensualidades</small><b>{money(payInfo.sumPlans + payInfo.sumOthers)}</b></div>
              {num(amount) > 0 && <div className="row"><small>El resto del pago (gastos normales)</small><b>{money(num(amount) - payInfo.sumPlans - payInfo.sumOthers)}</b></div>}
              {num(amount) > 0 && num(amount) < payInfo.sumPlans + payInfo.sumOthers - 0.5 && <p className="error">El pago es menor que las mensualidades; revisa el monto.</p>}
              {payInfo.plansDue.length > 0 && <label className="check"><input type="checkbox" checked={markPlans} onChange={e => setMarkPlans(e.target.checked)} /> Marcar mis mensualidades como pagadas</label>}
            </div>
          )}
          {type !== 'transfer' && type !== 'adjust' && type !== 'loan' && type !== 'collect' && (
            <Field label={type === 'expense' ? 'Categoria (obligatoria)' : 'Categoria'}>
              <select value={type === 'expense' ? category : (category || cats[cats.length - 1])} onChange={e => { setCategory(e.target.value); setCatErr(false); }}>
                {type === 'expense' && <option value="" disabled>— elegir categoria —</option>}
                {cats.map(c => <option key={c} value={c}>{type === 'expense' && CAT_ICON[c] ? `${CAT_ICON[c]} ${c}` : c}{type === 'expense' && CAT_HINT[c] ? ` (${CAT_HINT[c]})` : ''}</option>)}
              </select>
              {catErr && type === 'expense' && !category && <small className="error">Elige una categoria para guardar el egreso.</small>}
              {type === 'expense' && category === 'Imprevistos' && <small>Es solo una etiqueta. Para pagarlo con tu ahorro de imprevistos, marca abajo "Pagar con una meta".</small>}
            </Field>
          )}
          {type === 'expense' && !shared && d.goals.length > 0 && (
            <>
              <label className="check"><input type="checkbox" checked={goalId !== ''} onChange={e => setGoalId(e.target.checked ? d.goals[0].id : '')} /> Pagar con una meta (no resta de mi libre del mes)</label>
              {goalId !== '' && (
                <Field label="Meta">
                  <select value={goalId} onChange={e => setGoalId(e.target.value)}>
                    {d.goals.map(g => <option key={g.id} value={g.id}>{g.data.name}</option>)}
                  </select>
                </Field>
              )}
            </>
          )}
          {type === 'income' && (category || cats[cats.length - 1]) === 'Nomina' && !shared && (() => { const sp = splitAt(d.setting?.data ?? null, date); return <p className="hint">Esta nomina se reparte sola: {sp.ahorro}% ahorro · {sp.presupuesto}% presupuesto · {sp.reserva}% reserva (la reserva se aparta, no entra al libre y se usa sola si el libre llega a $0). Tambien alimenta el porcentaje de Casa (solo se comparte el total del mes).</p>; })()}
          {type === 'income' && !shared && (category || cats[cats.length - 1]) !== 'Nomina' && (category || cats[cats.length - 1]) !== 'Reembolso' && (
            <Field label="% de este ingreso que va a ahorro"><input inputMode="decimal" value={savePct} onChange={e => setSavePct(e.target.value)} /></Field>
          )}
          {type === 'loan' && (
            <>
              <Field label="¿A quien le prestas?"><input list="personas-loan" value={loanPerson} onChange={e => setLoanPerson(e.target.value)} /></Field>
              <datalist id="personas-loan">{knownPersons.map(p => <option key={p} value={p} />)}</datalist>
              <p className="hint">No es un gasto: el dinero pasa de tu cuenta a "Por cobrar".</p>
            </>
          )}
          {type === 'collect' && (
            <Field label="¿Que te pagan?">
              <select value={collectId} onChange={e => { setCollectId(e.target.value); const it = d.ledger.find(l => l.id === e.target.value); if (it) setAmount(String(Math.max(0, (it.data.amount ?? 0) - (it.data.settled ?? 0)))); }}>
                <option value="">— elegir —</option>
                {d.ledger.filter(l => l.data.dir === 'owed' && l.data.kind === 'lump' && ledgerStatus(l.data).left > 0).map(l => <option key={l.id} value={l.id}>{l.data.person} · {l.data.concept} ({money(ledgerStatus(l.data).left)})</option>)}
              </select>
              <p className="hint">No es un ingreso: baja el "Por cobrar" y sube tu cuenta.</p>
            </Field>
          )}
          {useOwed && (
            <>
              <p className="hint">Como la cuenta es "{debtAcc?.data.name}", este egreso es algo que pago otra persona y tu le debes: se suma a esa cuenta y se crea la deuda en "Yo debo". El monto es lo que tu debes.</p>
              <Field label="Quien lo pago"><input list="personas-mov" value={owedPerson} onChange={e => setOwedPerson(e.target.value)} /></Field>
              <datalist id="personas-mov">{knownPersons.map(p => <option key={p} value={p} />)}</datalist>
              <Field label="Meses para pagarlo (1 = un solo pago)"><input inputMode="numeric" value={owedMonths} onChange={e => setOwedMonths(e.target.value)} /></Field>
              {num(owedMonths) > 1 && (
                <>
                  <Field label="Mes de la primera mensualidad"><input type="month" value={owedFirst} onChange={e => setOwedFirst(e.target.value)} /></Field>
                  <Field label="Tarjeta (opcional)"><input value={owedCard} onChange={e => setOwedCard(e.target.value)} placeholder="Invex, BBVA…" /></Field>
                  <p className="hint">Mensualidad: {money(num(amount) / Math.max(1, Math.round(num(owedMonths))))}</p>
                </>
              )}
            </>
          )}
          <label className="check"><input type="checkbox" checked={shared} disabled={Boolean(editId)} onChange={e => setShared(e.target.checked)} /> Es un movimiento comun de la casa (lo ven los dos){editId ? ' — no se puede cambiar al editar' : ''}</label>
          {shared && d.people.length > 0 && (
            <Field label="Quien pago">
              <select value={payer || d.myKey || d.people[0].key} onChange={e => setPayer(e.target.value)}>
                {d.people.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <button className="primary" onClick={submit} disabled={!num(amount) || accs.length === 0 || (type === 'collect' && !collectId)}>{editId ? 'Guardar cambios' : 'Guardar'}</button>
        </Card>
      )}

      <Card>
        {rows.length === 0 ? <Empty>{filterAcc ? 'Sin movimientos de esta cuenta este mes.' : 'Sin movimientos este mes.'}</Empty> : rows.map(t => (
          <div key={t.id} className="tx">
            <div>
              <b>{t.data.note || <span style={{ opacity: 0.6 }}>{t.data.type === 'expense' ? normCat(t.data.category) : t.data.category} (sin concepto)</span>}</b>
              <small>{t.data.date} · {t.data.type === 'expense' ? catLabel(t.data.category) : t.data.category} · {accName(t.data.accountId)}{t.data.toAccountId ? ` → ${accName(t.data.toAccountId)}` : ''} · {ownerLabel(t.owner)}{t.owner === null && t.data.paidBy ? ` · pago ${d.people.find(p => p.key === t.data.paidBy)?.name ?? ''}` : ''}</small>
              {(() => { const pl = planOf(t.id); if (pl) { const st = planStatus(pl.data); return <span className="chip ontrack" style={{ marginTop: 4, display: 'inline-block' }}>A {pl.data.months} meses · {st.paidCount} de {pl.data.months} pagadas · {money(st.monthly)}/mes</span>; } return t.data.type === 'expense' ? <button className="link" style={{ padding: 0, marginTop: 2 }} onClick={() => toPlan(t)}>Pasar este gasto a meses</button> : null; })()}
            </div>
            <div className="tx-r">
              <b className={t.data.type === 'income' || t.data.type === 'collect' || (t.data.type === 'adjust' && t.data.amount > 0) ? 'pos' : t.data.type === 'expense' || t.data.type === 'loan' || t.data.type === 'payout' || t.data.type === 'adjust' ? 'neg' : ''}>
                {t.data.type === 'income' || t.data.type === 'collect' || (t.data.type === 'adjust' && t.data.amount > 0) ? '+' : t.data.type === 'expense' || t.data.type === 'loan' || t.data.type === 'payout' ? '−' : ''}{money(t.data.amount)}
              </b>
              <button className="link" onClick={() => startEdit(t)}>Editar</button>
              <button className="x" onClick={() => { const pl = planOf(t.id); if (confirm(pl ? '¿Borrar movimiento? Tambien se borra su compra a meses.' : '¿Borrar movimiento?')) { remove(t.id); unrelease(d, 'txn:' + t.id); if (pl) remove(pl.id); } }}>🗑</button>
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}
