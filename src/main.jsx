import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { addressEquals, connectLedger, euros, priceInCents, routeKey, wholePoints } from './ledger.js';
import { LedgerUnavailable, rpcNodes } from './network.js';
import './styles.css';

const labels = {
  cafe: { short: 'CAF', category: 'Food & drink' },
  gym: { short: 'GYM', category: 'Fitness' },
  cinema: { short: 'CIN', category: 'Entertainment' },
};

function PartnerMark({ partner }) {
  return <span className={`partner-mark ${partner.id}`} aria-hidden="true">{labels[partner.id].short}</span>;
}

function PanelHeading({ title, children }) {
  return <header className="panel-heading"><h2>{title}</h2>{children}</header>;
}

function Balances({ partners }) {
  return <section className="balance-section" aria-labelledby="balance-title">
    <h2 id="balance-title">Your balances</h2>
    <div className="balances">
      {partners.map((partner) => <article className="balance-card" key={partner.id}>
        <div className="balance-label"><PartnerMark partner={partner} /><div><h3>{partner.name}</h3><span>{labels[partner.id].category}</span></div></div>
        <p className="balance-total">{partner.balance.toLocaleString('en-IE')} <span>pts</span></p>
        <p className="balance-value">{euros(partner.balance * partner.redemptionValue)} in rewards</p>
      </article>)}
    </div>
  </section>;
}

function Exchange({ state, busy, onExchange }) {
  const [fromId, setFromId] = useState('cafe');
  const [toId, setToId] = useState('cinema');
  const [input, setInput] = useState('100');
  const from = state.partners.find((partner) => partner.id === fromId);
  const to = state.partners.find((partner) => partner.id === toId);
  const rate = state.exchanges[routeKey(from, to)];
  const amount = wholePoints(input);
  const output = rate.denominator > 0n ? amount * rate.numerator / rate.denominator : 0n;
  const exceedsBalance = amount > from.balance;
  const isValid = output > 0n && !exceedsBalance;

  function changeFrom(id) {
    if (toId === id) setToId(fromId);
    setFromId(id);
  }

  function submit(event) {
    event.preventDefault();
    if (isValid && !busy) onExchange(from, to, amount, output);
  }

  return <section className="panel" aria-labelledby="exchange-title">
    <h2 id="exchange-title">Exchange points</h2>
    <p className="section-note">Convert points from one partner into points you can use at another.</p>
    <form className="exchange-form" onSubmit={submit}>
      <div className="route-fields">
        <label>From<select value={fromId} onChange={(event) => changeFrom(event.target.value)}>
          {state.partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
        </select></label>
        <span className="route-arrow" aria-hidden="true">→</span>
        <label>To<select value={toId} onChange={(event) => setToId(event.target.value)}>
          {state.partners.filter((partner) => partner.id !== fromId).map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
        </select></label>
      </div>
      <label>Points to exchange<input inputMode="numeric" value={input} onChange={(event) => setInput(event.target.value)} /></label>
      <div className="exchange-preview">
        <div><span>You'll receive</span><strong>{output.toLocaleString('en-IE')} pts</strong></div>
        <div><span>Exchange rate</span><strong>{rate.denominator > 0n ? `${rate.denominator} ${labels[from.id].short} → ${rate.numerator} ${labels[to.id].short}` : 'Unavailable'}</strong></div>
        <div><span>Fee</span><strong>None</strong></div>
      </div>
      {exceedsBalance && <p className="field-note">{from.name} balance is {from.balance.toString()} pts.</p>}
      <button type="submit" className="primary full" disabled={busy || !isValid}>Confirm exchange <span aria-hidden="true">→</span></button>
    </form>
  </section>;
}

function Purchase({ purchase, partner, customerView, busy, onRedeem, onComplete }) {
  const [input, setInput] = useState(null);
  const priceLimit = (purchase.price + partner.redemptionValue - 1n) / partner.redemptionValue;
  const maxPoints = partner.balance < priceLimit ? partner.balance : priceLimit;
  const effectivePoints = input === null ? maxPoints : wholePoints(input);
  const canEdit = customerView && !purchase.completed && purchase.redeemed === 0n && maxPoints > 0n;
  const isValid = effectivePoints > 0n && effectivePoints <= maxPoints;
  const pointsValue = effectivePoints * partner.redemptionValue;
  const cappedValue = pointsValue < purchase.price ? pointsValue : purchase.price;
  const previewDiscount = canEdit && isValid ? cappedValue : purchase.discount;

  return <article className="purchase-card">
    <div className="purchase-head">
      <div className="balance-label"><PartnerMark partner={partner} /><div><h3>{partner.name}</h3><span>Purchase #{purchase.id.toString()}</span></div></div>
      <span className={`purchase-status${purchase.completed ? ' completed' : ''}`}>{purchase.completed ? 'Completed' : 'Open'}</span>
    </div>
    <div className="purchase-total">
      <div><span>Price</span><strong>{euros(purchase.price)}</strong></div>
      <div><span>{canEdit ? 'Discount preview' : 'Discount'}</span><strong>{euros(previewDiscount)}</strong></div>
      <div><span>{purchase.completed ? 'Paid' : 'Amount due'}</span><strong>{euros(purchase.price - previewDiscount)}</strong></div>
    </div>
    {canEdit && <form className="redeem-form" onSubmit={(event) => {
      event.preventDefault();
      if (isValid && !busy) onRedeem(purchase.id, effectivePoints);
    }}>
      <label>Points to use<input inputMode="numeric" value={input ?? maxPoints.toString()} onChange={(event) => setInput(event.target.value)} /></label>
      <button type="submit" className="primary" disabled={busy || !isValid}>Apply points</button>
      {!isValid && <p className="field-note">Use between 1 and {maxPoints.toString()} pts.</p>}
    </form>}
    {customerView && !purchase.completed && purchase.redeemed > 0n && <p className="field-note">{purchase.redeemed.toString()} pts applied. Waiting for the partner to complete the purchase.</p>}
    {customerView && !purchase.completed && purchase.redeemed === 0n && maxPoints === 0n && <p className="field-note">You have no eligible points for this purchase.</p>}
    {!customerView && !purchase.completed && <button className="primary" disabled={busy} onClick={() => onComplete(purchase.id)}>Complete purchase</button>}
  </article>;
}

function Purchases({ state, items, partner, onCreate, ...actions }) {
  const [price, setPrice] = useState(partner?.id === 'cafe' ? '10.00' : '6.00');
  const [showHistory, setShowHistory] = useState(false);
  const cents = priceInCents(price);
  const open = items.filter((purchase) => !purchase.completed);
  const completed = items.filter((purchase) => purchase.completed);
  const displayed = showHistory ? [...open, ...completed] : open;

  return <section className="panel purchases-panel">
    <PanelHeading title="Purchases">
      {completed.length > 0 && <button className="text-button" onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Hide completed' : 'Show completed'}</button>}
    </PanelHeading>
    {partner && <form className="purchase-form" onSubmit={(event) => {
      event.preventDefault();
      if (cents > 0n && !actions.busy) onCreate(cents);
    }}>
      <label>Test purchase price (€)<input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
      <button className="primary" disabled={actions.busy || cents <= 0n} type="submit">Open purchase</button>
    </form>}
    {displayed.length === 0 && <div className="empty"><p>No open purchases</p><span>{partner ? 'Open a test purchase for the demo customer.' : 'Open a purchase from a partner portal to apply points here.'}</span></div>}
    <div className="purchase-list">{displayed.map((purchase) => <Purchase
      key={purchase.id.toString()} purchase={purchase} customerView={!partner}
      partner={state.partners.find((candidate) => addressEquals(candidate.address, purchase.partner))} {...actions}
    />)}</div>
  </section>;
}

function describeEvent(log, partners) {
  const name = (address) => partners.find((partner) => addressEquals(partner.address, address))?.name ?? 'Partner';
  const args = log.args;
  switch (log.eventName) {
    case 'PurchaseCreated':
      return ['Purchase opened', `${name(args.partner)} · #${args.purchaseId}`, euros(args.priceCents)];
    case 'PurchaseCompleted':
      return ['Purchase completed', `${name(args.partner)} · #${args.purchaseId}`, `+${args.pointsEarned} pts`];
    case 'PointsRedeemed':
      return ['Points applied', `${name(args.partner)} · #${args.purchaseId}`, `−${euros(args.discountCents)}`];
    case 'PointsExchanged':
      return ['Points exchanged', `${name(args.fromPartner)} → ${name(args.toPartner)}`, `${args.pointsIn} → ${args.pointsOut} pts`];
    default:
      return null;
  }
}

function Activity({ state, account, partner }) {
  const filtered = state.logs.filter((log) => {
    if (!partner) return addressEquals(log.args.customer, account);
    return [log.args.partner, log.args.fromPartner, log.args.toPartner].some((value) => addressEquals(value, account));
  });
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? filtered : filtered.slice(0, 6);
  return <section className="panel activity-panel">
    <PanelHeading title={partner ? 'Audit trail' : 'Recent activity'}>
      {filtered.length > 6 && <button className="text-button" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'View all'}</button>}
    </PanelHeading>
    {filtered.length === 0 && <div className="empty"><p>No activity yet</p><span>Confirmed operations will appear here.</span></div>}
    <ul className="activity-list">{visible.map((log) => {
      const description = describeEvent(log, state.partners);
      if (!description) return null;
      const [title, detail, amount] = description;
      return <li key={`${log.transactionHash}:${log.logIndex}`}>
        <div><strong>{title}</strong><span>{detail}</span></div><strong>{amount}</strong>
      </li>;
    })}</ul>
  </section>;
}

function Obligations({ state, partner }) {
  const related = Object.values(state.exchanges).filter((route) => route.from.id === partner.id || route.to.id === partner.id);
  const incoming = related.filter((route) => route.to.id === partner.id).reduce((sum, route) => sum + route.obligation, 0n);
  const outgoing = related.filter((route) => route.from.id === partner.id).reduce((sum, route) => sum + route.obligation, 0n);
  const outstanding = related.filter((route) => route.obligation > 0n);

  return <section className="panel">
    <PanelHeading title="Partner reconciliation" />
    <div className="purchase-total reconciliation">
      <div><span>Owed to you</span><strong>{euros(incoming)}</strong></div>
      <div><span>You owe</span><strong>{euros(outgoing)}</strong></div>
    </div>
    <p className="section-note">Amounts are recorded when points are exchanged. Settlement is simulated.</p>
    <ul className="activity-list">{outstanding.map((route) => <li key={routeKey(route.from, route.to)}>
      <span>{route.from.name} → {route.to.name}</span><strong>{euros(route.obligation)}</strong>
    </li>)}</ul>
  </section>;
}

function Dashboard({ ledger, initialState }) {
  const { config } = ledger;
  const [state, setState] = useState(initialState);
  const [role, setRole] = useState('customer');
  const [mode, setMode] = useState('auto');
  const [connection, setConnection] = useState({ node: initialState.node, stalled: initialState.stalled });
  const [pending, setPending] = useState(() => ledger.loadPending());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const pendingRef = useRef(pending);
  const block = useRef(initialState.blockNumber);
  const working = useRef(false);
  const partner = state.partners.find((candidate) => candidate.id === role);
  const account = partner?.address ?? config.customer;
  const purchases = state.purchases.filter((purchase) => partner
    ? addressEquals(purchase.partner, partner.address)
    : addressEquals(purchase.customer, config.customer));

  function updatePending(value) {
    pendingRef.current = value;
    setPending(value);
  }

  useEffect(() => {
    let active = true;
    let refreshing = false;
    async function refresh() {
      if (working.current || refreshing) return;
      refreshing = true;
      try {
        const transaction = pendingRef.current;
        if (transaction) {
          const { receipt, rejected, detail } = await ledger.advancePending(mode, transaction, block.current);
          if (!active) return;
          if (receipt || rejected) {
            if (receipt && receipt.blockNumber > block.current) block.current = receipt.blockNumber;
            ledger.savePending(null);
            updatePending(null);
            const success = receipt?.status === 'success';
            setNotice({
              style: success ? 'success' : 'error',
              message: success ? transaction.success : rejected ?? 'The transaction reverted.',
            });
          } else if (detail) {
            setNotice({ style: 'working', message: detail });
          }
        }
        const fresh = await ledger.readState(mode, block.current);
        if (active) {
          if (fresh.blockNumber >= block.current) {
            block.current = fresh.blockNumber;
            setState(fresh);
          }
          setConnection({ node: fresh.node, stalled: fresh.stalled });
        }
      } catch (error) {
        if (active) setConnection({
          node: error instanceof LedgerUnavailable ? error.node : null,
          error: error.shortMessage ?? error.message,
        });
      } finally {
        refreshing = false;
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ledger, mode, pending, busy]);

  async function transact(functionName, args, success) {
    if (working.current || pendingRef.current || connection.error || connection.stalled || connection.connecting) return;
    working.current = true;
    setBusy(true);
    setNotice({ style: 'working', message: 'Confirming on the local ledger…' });
    try {
      if (ledger.isBesu) {
        updatePending(await ledger.prepareWrite(mode, account, functionName, args, success, block.current));
        setNotice(null);
      } else {
        await ledger.writeHardhat(account, functionName, args);
        setNotice({ style: 'success', message: success });
      }
    } catch (error) {
      setNotice({ style: 'error', message: error.shortMessage ?? error.message });
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const actionsDisabled = busy || Boolean(pending || connection.error || connection.stalled || connection.connecting);
  const nodeName = rpcNodes[connection.node];
  const networkLabel = connection.connecting ? 'Connecting…'
    : connection.error ? (nodeName ? `${nodeName} unavailable` : 'Ledger unavailable')
      : connection.stalled ? `${nodeName} · waiting for blocks` : nodeName ?? 'Local Hardhat';

  return <>
    <div className="topbar"><div className="topbar-inner">
      <Brand />
      <div className="topbar-controls">
        {ledger.isBesu && <label className="role-field">RPC node
          <select value={mode} disabled={busy} onChange={(event) => {
            setConnection({ connecting: true });
            setMode(event.target.value);
          }}>
            <option value="auto">Auto</option>
            {Object.entries(rpcNodes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        <label className="role-field">Demo role<select value={role} disabled={busy} onChange={(event) => { setRole(event.target.value); setNotice(null); }}>
          <option value="customer">Customer</option>
          {state.partners.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
    </div></div>
    <main className="workspace">
      <header className="workspace-header">
        <div><h1>{partner ? `${partner.name} portal` : 'Rewards wallet'}</h1>
          <p>{partner ? 'Manage demo purchases and view your partner ledger.' : 'Earn, exchange and spend points across your local partners.'}</p></div>
        <span role="status" className={`network-status${connection.error || connection.stalled || connection.connecting ? ' degraded' : ''}`}>
          <span aria-hidden="true" />{networkLabel}
        </span>
      </header>
      {notice && <div className={`notice ${notice.style}`} role={notice.style === 'error' ? 'alert' : 'status'}>
        {notice.message}{!busy && <button className="text-button" onClick={() => setNotice(null)}>Dismiss</button>}
      </div>}
      {connection.error && <p className="notice error" role="status">{connection.error} Showing the last loaded data.</p>}
      {connection.stalled && <p className="notice" role="status">No recent blocks. Ledger history is readable. New actions resume when blocks return.</p>}
      {pending && <p className="notice" role="status">Awaiting confirmation <code>{pending.hash}</code></p>}
      {!partner && <Balances partners={state.partners} />}
      <div className="workspace-grid">
        <div className="column">
          {partner ? <Purchases key={`purchases:${role}`} state={state} items={purchases} partner={partner} busy={actionsDisabled}
            onCreate={(cents) => transact('createPurchase', [config.customer, cents], 'Purchase opened for the customer.')}
            onComplete={(id) => transact('completePurchase', [id], 'Purchase completed. Rewards balance updated.')} />
            : <Exchange state={state} busy={actionsDisabled} onExchange={(from, to, input, output) =>
              transact('exchange', [from.address, to.address, input, output], `Exchange confirmed. You received ${output.toString()} ${to.name} points.`)} />}
          <Activity key={`activity:${role}`} state={state} partner={partner} account={account} />
        </div>
        <div className="column">
          {partner ? <Obligations state={state} partner={partner} />
            : <Purchases state={state} items={purchases} busy={actionsDisabled}
              onRedeem={(id, points) => transact('redeem', [id, points], 'Points applied to the purchase.')} />}
        </div>
      </div>
      <footer><span>LoyaltyLink demo</span><span>Block {state.blockNumber.toString()}</span></footer>
    </main>
  </>;
}

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /></span><span>LoyaltyLink</span></div>;
}

function App() {
  const [ready, setReady] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function start() {
      try {
        const ledger = await connectLedger();
        const initialState = await ledger.readState();
        if (active) setReady({ ledger, initialState });
      } catch (failure) {
        if (active) setError(failure.shortMessage ?? failure.message);
      }
    }
    start();
    return () => { active = false; };
  }, [retry]);

  if (ready) return <Dashboard {...ready} />;
  return <main className="launch"><Brand /><section className="panel" aria-live="polite">
    <h1>{error ? 'Ledger unavailable' : 'Connecting to the ledger'}</h1>
    {error && <><p className="section-note">{error}</p><button className="primary" onClick={() => { setError(''); setRetry(retry + 1); }}>Try again</button></>}
  </section></main>;
}

createRoot(document.getElementById('root')).render(<App />);
