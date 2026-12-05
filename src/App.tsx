import { useEffect, useState, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';
import { stringsHe as s } from './strings.he';

// Initialize Supabase Client
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const adminPasscode = import.meta.env.VITE_ADMIN_PASSCODE as string | undefined;
const missingSupabaseConfig = !supabaseUrl || !supabaseAnonKey;
const supabase = missingSupabaseConfig ? null : createClient(supabaseUrl, supabaseAnonKey);

// =============================================================================
// SHARED iOS-SAFE AUDIO CONTEXT
// =============================================================================
let sharedAudioContext: AudioContext | null = null;

const getSharedAudioContext = () => {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioContext) {
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextCtor) return null;
    sharedAudioContext = new AudioContextCtor();
  }
  return sharedAudioContext;
};

const unlockSharedAudio = async () => {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  await ctx.resume();
  if (ctx.state !== 'running') return false;

  const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
  source.stop(ctx.currentTime + 0.01);
  return true;
};

const playNotificationBeep = () => {
  const ctx = getSharedAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(880, ctx.currentTime);
  gain.gain.setValueAtTime(0.18, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(ctx.currentTime);
  oscillator.stop(ctx.currentTime + 0.25);

  navigator.vibrate?.(200);
};
// ============================================================================

type Topping = {
  id: string;
  name: string;
  color: string;
};

type Submission = {
  id: string;
  guestName: string;
  toppings: string[];
  timestamp: string;
  ready: boolean;
  vegan: boolean;
};

type ReadyNotice = {
  id: string;
  message: string;
  timestamp: string;
};

const toppingColors = ['#e07a5f', '#3d5a80', '#81b29a', '#b5838d', '#f4a261', '#5f0f40'];

const defaultToppings: Topping[] = [];

function getCurrentRoute() {
  if (typeof window === 'undefined') {
    return 'user' as const;
  }
  return window.location.pathname.startsWith('/admin') ? ('admin' as const) : ('user' as const);
}

export default function App() {
  const [toppings, setToppings] = useState<Topping[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [notices, setNotices] = useState<ReadyNotice[]>([]);
  const [guestName, setGuestName] = useState('');
  const [selectedToppings, setSelectedToppings] = useState<string[]>([]);
  const [newTopping, setNewTopping] = useState('');
  const [route, setRoute] = useState<'user' | 'admin'>(getCurrentRoute);
  const [status, setStatus] = useState(s.statusInitial);
  const [adminPasscodeInput, setAdminPasscodeInput] = useState('');
  const [adminUnlocked, setAdminUnlocked] = useState(() =>
    typeof window !== 'undefined' && window.sessionStorage.getItem('pizza-admin-unlocked') === 'true'
  );
  const [gateError, setGateError] = useState('');
  const [nameError, setNameError] = useState(false);
  const [isVegan, setIsVegan] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Submission | null>(null);
  const [readyNoticeName, setReadyNoticeName] = useState<string | null>(null);
  const [ownOrderIds, setOwnOrderIds] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem('pizza-own-order-ids') || '[]') as string[];
    } catch {
      return [];
    }
  });
  const [surpriseLoading, setSurpriseLoading] = useState(false);
  const [surpriseResult, setSurpriseResult] = useState<{ toppings: string[]; funnyLine: string } | null>(null);
  const [surpriseOpened, setSurpriseOpened] = useState(false);
  
  // Audio Permission Tracking
  const [soundEnabled, setSoundEnabled] = useState(false);

  const channelRef = useRef<any>(null);
  // CRITICAL FIX: Track active routing dynamically for real-time sound routing
  const routeRef = useRef(route);
  const ownOrderIdsRef = useRef<string[]>(ownOrderIds);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  useEffect(() => {
    ownOrderIdsRef.current = ownOrderIds;
  }, [ownOrderIds]);

  useEffect(() => {
    const fetchData = async () => {
      const [toppingData, orderData] = await Promise.all([
        supabase.from('toppings').select('*').order('created_at', { ascending: true }),
        supabase.from('orders').select('*').order('created_at', { ascending: false }),
      ]);

      if (toppingData.data) {
        setToppings(toppingData.data.map((item: any) => ({
          id: item.id,
          name: item.name,
          color: item.color,
        })));
      }

      if (orderData.data) {
        setSubmissions(orderData.data.map((item: any) => ({
          id: item.id,
          guestName: item.guest_name,
          toppings: item.toppings ?? [],
          timestamp: new Date(item.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
          ready: item.ready,
          vegan: Boolean(item.vegan),
        })));
      }
    };

    if (!missingSupabaseConfig) {
      void fetchData();

      const handlePop = () => setRoute(getCurrentRoute());
      window.addEventListener('popstate', handlePop);

      const channel = supabase
        .channel('pizza-party-db')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'toppings' }, (payload) => {
          if (payload.eventType === 'INSERT') {
            const item = payload.new as any;
            setToppings((current) => [...current, { id: item.id, name: item.name, color: item.color }]);
          } else if (payload.eventType === 'UPDATE') {
            const item = payload.new as any;
            setToppings((current) => current.map((topping) => topping.id === item.id
              ? { id: item.id, name: item.name, color: item.color }
              : topping));
          } else if (payload.eventType === 'DELETE') {
            const item = payload.old as any;
            setToppings((current) => current.filter((topping) => topping.id !== item.id));
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
          if (payload.eventType === 'INSERT') {
            const item = payload.new as any;
            setSubmissions((current) => [{
              id: item.id,
              guestName: item.guest_name,
              toppings: item.toppings ?? [],
              timestamp: new Date(item.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
              ready: item.ready,
              vegan: Boolean(item.vegan),
            }, ...current]);
            if (routeRef.current === 'admin') playNotificationBeep();
          } else if (payload.eventType === 'UPDATE') {
            const item = payload.new as any;
            setSubmissions((current) => current.map((submission) => submission.id === item.id
              ? {
                  id: item.id,
                  guestName: item.guest_name,
                  toppings: item.toppings ?? [],
                  timestamp: new Date(item.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
                  ready: item.ready,
                  vegan: Boolean(item.vegan),
                }
              : submission));
            if (item.ready && routeRef.current === 'user' && ownOrderIdsRef.current.includes(item.id)) {
              playNotificationBeep();
              setStatus(s.readyStatus(item.guest_name));
              setReadyNoticeName(item.guest_name);
              setConfirmedOrder((current) => current?.id === item.id
                ? { id: current.id, guestName: current.guestName, toppings: current.toppings, timestamp: current.timestamp, ready: true, vegan: current.vegan }
                : current);
            }
          } else if (payload.eventType === 'DELETE') {
            const item = payload.old as any;
            setSubmissions((current) => current.filter((submission) => submission.id !== item.id));
          }
        });

      channel.subscribe();
      channelRef.current = channel;

      return () => {
        window.removeEventListener('popstate', handlePop);
        void supabase.removeChannel(channel);
      };
    }
  }, []);

  const handleAdminUnlock = (event: React.FormEvent) => {
    event.preventDefault();

    if (!adminPasscode) {
      setGateError(s.adminPasscodeNotConfigured);
      return;
    }

    if (adminPasscodeInput !== adminPasscode) {
      setGateError(s.incorrectPasscode);
      return;
    }

    window.sessionStorage.setItem('pizza-admin-unlocked', 'true');
    setAdminUnlocked(true);
    setAdminPasscodeInput('');
    setGateError('');
  };

  const navigate = (nextRoute: 'user' | 'admin') => {
    setRoute(nextRoute);
    const targetPath = nextRoute === 'admin' ? '/admin' : '/';
    window.history.pushState({}, '', targetPath);
  };

  // Count total pizzas ordered (from submissions)
  const totalPizzas = submissions.filter((submission) => !submission.ready).length;

  const toggleSelection = (toppingId: string) => {
    setSelectedToppings((prev) =>
      prev.includes(toppingId) ? prev.filter((item) => item !== toppingId) : [...prev, toppingId],
    );
  };

  const handleSurpriseMe = async () => {
    setSurpriseOpened(true);
    if (toppings.length === 0) return;

    const shuffled = [...toppings].sort(() => Math.random() - 0.5);
    const count = 1 + Math.floor(Math.random() * Math.min(4, shuffled.length));
    const chosenToppings = shuffled.slice(0, count);

    setSelectedToppings(chosenToppings.map((topping) => topping.id));
    setSurpriseLoading(true);
    setSurpriseResult(null);

    try {
      const response = await fetch('/api/surprise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toppings: chosenToppings.map((topping) => topping.name),
        }),
      });

      if (!response.ok) throw new Error(`Surprise request failed: ${response.status}`);

      const result = await response.json() as { text?: string };
      const text = result.text?.trim();

      setSurpriseResult({
        toppings: chosenToppings.map((topping) => topping.name),
        funnyLine: text || s.surpriseFallbackSentences[
          Math.floor(Math.random() * s.surpriseFallbackSentences.length)
        ],
      });
    } catch (_error) {
      setSurpriseResult({
        toppings: chosenToppings.map((topping) => topping.name),
        funnyLine: s.surpriseFallbackSentences[
          Math.floor(Math.random() * s.surpriseFallbackSentences.length)
        ],
      });
    } finally {
      setSurpriseLoading(false);
    }
  };

  const handleAcceptSurprise = () => {
    setSurpriseResult(null);
  };

  const handleSubmitChoice = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!guestName.trim()) {
      setNameError(true);
      setStatus(s.emptyName);
      return;
    }

    setNameError(false);

    if (selectedToppings.length === 0) {
      setStatus(s.noToppingsSelected);
      return;
    }

    const chosenToppingNames = toppings
      .filter((topping) => selectedToppings.includes(topping.id))
      .map((topping) => topping.name);

    const { data, error } = await supabase.from('orders').insert({
      guest_name: guestName.trim(),
      toppings: chosenToppingNames,
      ready: false,
      vegan: isVegan,
    }).select().single();

    if (error) {
      setStatus(s.orderSendError(error.message));
      return;
    }

    setConfirmedOrder({
      id: data.id,
      guestName: data.guest_name,
      toppings: data.toppings ?? [],
      timestamp: new Date(data.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
      ready: data.ready,
      vegan: Boolean(data.vegan),
    });
    const nextOwnOrderIds = [...ownOrderIdsRef.current.filter((id) => id !== data.id), data.id];
    ownOrderIdsRef.current = nextOwnOrderIds;
    setOwnOrderIds(nextOwnOrderIds);
    window.localStorage.setItem('pizza-own-order-ids', JSON.stringify(nextOwnOrderIds));
    setStatus(s.orderSubmittedStatus(guestName.trim()));
    setGuestName('');
    setSelectedToppings([]);
    setIsVegan(false);
  };

  const handleAddTopping = async (event: React.FormEvent) => {
    event.preventDefault();

    const value = newTopping.trim();
    if (!value) {
      setStatus(s.toppingNameRequired);
      return;
    }

    const { error } = await supabase.from('toppings').insert({
      name: value,
      color: toppingColors[toppings.length % toppingColors.length],
    });

    if (error) {
      setStatus(s.toppingAddError(error.message));
      return;
    }

    setNewTopping('');
    setStatus(s.toppingAddedStatus(value));
  };

  const handleDeleteTopping = async (toppingId: string) => {
    const deletedTopping = toppings.find(t => t.id === toppingId);
    const { error } = await supabase.from('toppings').delete().eq('id', toppingId);

    if (error) {
      setStatus(s.toppingRemoveError(error.message));
      return;
    }

    setSelectedToppings((prev) => prev.filter((id) => id !== toppingId));
    setStatus(deletedTopping ? s.toppingRemovedStatus(deletedTopping.name) : s.toppingRemoved);
  };

  const handleNotifyReady = async (submissionId: string) => {
    const submission = submissions.find((item) => item.id === submissionId);
    if (!submission || submission.ready) return;

    const { error } = await supabase
      .from('orders')
      .update({ ready: true })
      .eq('id', submissionId);

    if (error) {
      setStatus(s.readyError(error.message));
      return;
    }
  };

  const handleResetParty = async () => {
    if (window.confirm(s.resetConfirmation)) {
      const { error } = await supabase
        .from('orders')
        .delete()
        .not('id', 'is', null);

      if (error) {
        setStatus(s.resetError(error.message));
        return;
      }

      setSubmissions([]);
      setStatus(s.resetStatus);
    }
  };

  const enableSoundsClick = async () => {
    const unlocked = await unlockSharedAudio();
    if (!unlocked) return;

    window.localStorage.setItem('pizza-sound-enabled', 'true');
    setSoundEnabled(true);
    playNotificationBeep();
  };

  useEffect(() => {
    if (window.localStorage.getItem('pizza-sound-enabled') !== 'true') return;

    const unlockOnFirstTap = () => {
      void unlockSharedAudio().then((unlocked) => {
        if (unlocked) setSoundEnabled(true);
      });
      window.removeEventListener('pointerdown', unlockOnFirstTap);
    };

    window.addEventListener('pointerdown', unlockOnFirstTap, { once: true });
    return () => window.removeEventListener('pointerdown', unlockOnFirstTap);
  }, []);

  const [seenReadyIds, setSeenReadyIds] = useState<string[]>([]);

  if (missingSupabaseConfig) {
    return (
      <div className="app-shell">
        <section className="card" style={{ maxWidth: '620px', margin: '80px auto' }}>
          <div className="card-header"><h2>{s.supabaseConfigTitle}</h2></div>
          <p>{s.supabaseConfigMessage}</p>
        </section>
      </div>
    );
  }

  if (!supabase) return null;

  return (
    <div className="app-shell">
      <header className={`hero-card${route === 'user' ? ' guest-hero' : ''}`}>
        <div>
          <p className="eyebrow">{s.eyebrow}</p>
          <h1>{s.appTitle}</h1>
          <p className="subtitle">{s.subtitle}</p>
        </div>
        {route === 'admin' ? (
          <div className="hero-actions">
            <button className="pill" onClick={() => navigate('user')}>{s.guestView}</button>
            <button className="pill active" onClick={() => navigate('admin')}>{s.hostDashboard}</button>
          </div>
        ) : null}
      </header>

      {route !== 'user' ? (
        <section className="status-banner">{status}</section>
      ) : null}

      {route === 'user' && !soundEnabled ? (
        <button type="button" className="ghost-btn" onClick={enableSoundsClick} style={{ marginBottom: '16px' }}>{s.enableSounds}</button>
      ) : null}

      {route === 'admin' && !adminUnlocked ? (
        <section className="card" style={{ maxWidth: '480px', margin: '40px auto' }}>
          <div className="card-header"><h2>{s.hostAccess}</h2></div>
          <form onSubmit={handleAdminUnlock} className="stack">
            <label>
              <span>{s.adminPasscode}</span>
              <input
                type="password"
                value={adminPasscodeInput}
                onChange={(event) => setAdminPasscodeInput(event.target.value)}
                placeholder={s.passcodePlaceholder}
                autoComplete="current-password"
              />
            </label>
            {gateError ? <p style={{ color: '#c5221f', margin: 0 }}>{gateError}</p> : null}
            <button className="primary-btn" type="submit">{s.unlockDashboard}</button>
          </form>
        </section>
      ) : route === 'user' ? (
        confirmedOrder ? (
          <section className="card" style={{ maxWidth: '680px', margin: '40px auto' }}>
            <div className="card-header">
              <h2>{s.confirmationTitle}</h2>
              <span>{s.confirmationSubtitle}</span>
            </div>
            {readyNoticeName && confirmedOrder.ready ? (
              <div className="ready-notice-banner" role="status">
                <strong dir="auto">{s.readyNotice(readyNoticeName)} · {confirmedOrder.toppings.join(', ') || s.plainPizza}</strong>
                <button type="button" onClick={() => setReadyNoticeName(null)} aria-label={s.readyDismissLabel}>×</button>
              </div>
            ) : null}
            <div className="confirmation-order">
              <strong dir="auto">{confirmedOrder.guestName}</strong>
              <p dir="auto">{confirmedOrder.toppings.join(', ') || s.plainPizza}</p>
              {confirmedOrder.vegan ? <span className="vegan-pill">{s.veganBadge}</span> : null}
              <span>{confirmedOrder.ready ? s.readyStatus(confirmedOrder.guestName) : s.orderSubmittedStatus(confirmedOrder.guestName)}</span>
              <span>{confirmedOrder.timestamp}</span>
            </div>
            <button type="button" className="primary-btn" onClick={() => {
              setConfirmedOrder(null);
              setSeenReadyIds((current) => [...current, ...submissions.filter((x) => x.ready && ownOrderIds.includes(x.id)).map((x) => x.id)]);
              setReadyNoticeName(null);
              setSurpriseOpened(false);
              setSurpriseLoading(false);
              setSurpriseResult(null);
            }}>{s.newOrder}</button>
          </section>
          
        ) : (
        <div className="grid-layout guest-grid">
          <aside className="guest-notifications">
            <section className="card notifications-card">
              <div className="card-header">
                <h2>{s.queuePreview}</h2>
                <button
                  type="button"
                  className="sound-icon-btn"
                  onClick={enableSoundsClick}
                  aria-label={s.enableSounds}
                  title={s.enableSounds}
                  disabled={soundEnabled}
                >
                  {soundEnabled ? '🔔' : '🔇'}
                </button>
              </div>
              <div className="notice-stack">
                {submissions.filter((submission) => submission.ready && ownOrderIds.includes(submission.id) && !seenReadyIds.includes(submission.id)).map((submission) => (
                  <div key={submission.id} className="notice-pill">
                    <strong dir="auto">{s.readyNotice(submission.guestName)} · {submission.toppings.join(', ') || s.plainPizza}</strong>
                    <span>{submission.timestamp}</span>
                  </div>
                ))}
                {submissions.filter((submission) => !submission.ready).map((submission) => (
                  <div key={`oven-${submission.id}`} className="notice-pill">
                    <strong dir="auto">{submission.guestName}</strong>
                    <span dir="auto">{submission.toppings.join(', ') || s.plainPizza} · {submission.timestamp}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="card guest-list-card">
              <div className="card-header">
                <h2>{s.whoOrdered}</h2>
                <span>{submissions.length}</span>
              </div>
              <div className="results-list guest-order-list">
                {submissions.length === 0 ? (
                  <p className="muted">{s.noOrders}</p>
                ) : (
                  submissions.map((submission) => (
                    <div key={submission.id} className="queue-row">
                      <strong dir="auto">{submission.guestName}</strong>
                      <span className={submission.ready ? 'ready-pill' : 'waiting-pill'}>{submission.ready ? 'מוכנה' : s.orderInTheOven}</span>
                    </div>
                  ))
               ) }
              </div>
            </section>
          </aside>

          <section className="card order-card">
            <div className="card-header">
              <h2>{s.buildPizza}</h2>
              <span>{s.orderCount(totalPizzas)}</span>
            </div>

            <form onSubmit={handleSubmitChoice} className="order-form order-card-stack">
              <label>
                <span>{s.nameLabel}</span>
                <input
                  value={guestName}
                  onChange={(event) => {
                    setGuestName(event.target.value);
                    if (event.target.value.trim()) setNameError(false);
                  }}
                  placeholder={s.namePlaceholder}
                  maxLength={40}
                  dir="rtl"
                  aria-invalid={nameError}
                  style={nameError ? { borderColor: '#c5221f', backgroundColor: '#fff5f5', boxShadow: '0 0 0 3px rgba(197,34,31,.12)' } : undefined}
                />
              </label>
              {nameError ? <p role="alert" style={{ color: '#c5221f', margin: 0 }}>{s.emptyName}</p> : null}

              <div className="pizza-card">
                <div className="pizza-title">
                  <span style={{ fontWeight: 600, color: '#4a4238' }}>{s.toppingsBar}</span>
                </div>

                <div className="topping-list">
                  {toppings.map((topping) => (
                    <button
                      key={topping.id}
                      type="button"
                      className={`topping-option ${selectedToppings.includes(topping.id) ? 'selected' : ''}`}
                      style={{ borderColor: selectedToppings.includes(topping.id) ? topping.color : '#eae5dc' }}
                      onClick={() => toggleSelection(topping.id)}
                    >
                      <span className="chip-name">
                        <span className="dot" style={{ backgroundColor: topping.color }} />
                        <span dir="auto">{topping.name}</span>
                      </span>
                      <strong>{selectedToppings.includes(topping.id) ? s.selected : s.add}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <button type="button" className="ghost-btn surprise-button" onClick={handleSurpriseMe} disabled={surpriseLoading}>{s.surpriseMe}</button>

              <div className="order-details-stack">
                {surpriseOpened ? (
                  <div className="surprise-slot" aria-live="polite">
                    {surpriseLoading ? (
                      <div className="surprise-loading" aria-label="loading" role="status">
                        <span /><span /><span />
                      </div>
                    ) : surpriseResult ? (
                      <div className="surprise-result">
                        <div className="surprise-copy">
                          <p dir="auto"><strong>{surpriseResult.funnyLine}</strong></p>
                          <p dir="auto">{surpriseResult.toppings.join(', ')}</p>
                        </div>
                        <div className="inline-actions surprise-actions">
                          <button type="button" className="surprise-action-btn surprise-action-primary" onClick={handleAcceptSurprise}>{s.surpriseAccept}</button>
                          <button type="button" className="surprise-action-btn surprise-action-secondary" onClick={handleSurpriseMe} disabled={surpriseLoading}>{s.surpriseAnother}</button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <label className="vegan-toggle">
                  <input type="checkbox" checked={isVegan} onChange={(event) => setIsVegan(event.target.checked)} />
                  <span>{s.veganPizza}</span>
                </label>

                <div className="order-summary">
                  <h3>{s.orderSummary}</h3>
                  <p><strong>{s.summaryName}:</strong> <span dir="auto">{guestName.trim() || '—'}</span></p>
                  <p><strong>{s.summaryToppings}:</strong> <span dir="auto">{toppings.filter((topping) => selectedToppings.includes(topping.id)).map((topping) => topping.name).join(', ') || s.plainPizza}</span></p>
                  <p><strong>{s.summaryVegan}:</strong> {isVegan ? s.yes : s.no}</p>
                </div>
              </div>

              <div className="sticky-send-bar">
                <button className="primary-btn" type="submit">{s.stickySendOrder}</button>
              </div>
            </form>
          </section>
        </div>
        )
      ) : (
        <div className="grid-layout">
          <section className="card">
            <div className="card-header">
              <h2>{s.hostDashboard}</h2>
              <span>{s.manageToppings}</span>
            </div>

            <div className="stack">
              <div style={{ background: soundEnabled ? '#e6f4ea' : '#fce8e6', color: soundEnabled ? '#137333' : '#c5221f', padding: '12px 16px', borderRadius: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: '600', fontSize: '0.9rem', border: `1px solid ${soundEnabled ? '#81c995' : '#f28b82'}` }}>
                <span>{soundEnabled ? s.soundActive : s.soundBlocked}</span>
                {!soundEnabled && <button type="button" onClick={enableSoundsClick} style={{ background: '#c5221f', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold' }}>{s.enableSounds}</button>}
              </div>

              {!adminUnlocked ? (
                <form onSubmit={handleAdminUnlock} className="stack">
                  <label><span>{s.adminPasscode}</span><input type="password" value={adminPasscodeInput} onChange={(event) => setAdminPasscodeInput(event.target.value)} placeholder={s.adminPasscodePlaceholder} /></label>
                  {gateError && <p className="error-message">{gateError}</p>}
                  <button className="primary-btn" type="submit">{s.unlockDashboard}</button>
                </form>
              ) : (
                <>
                  <form onSubmit={handleAddTopping} className="stack">
                    <label><span>{s.addToppingLabel}</span><input value={newTopping} onChange={(event) => setNewTopping(event.target.value)} placeholder={s.addToppingPlaceholder} /></label>
                    <button className="primary-btn" type="submit">{s.addTopping}</button>
                  </form>

                  <div className="menu-section">
                    <h3>{s.availableToppings}</h3>
                    <div className="chip-list">
                      {toppings.map((topping) => (
                        <div key={topping.id} className="chip-row">
                          <span className="chip-name"><span className="dot" style={{ backgroundColor: topping.color }} /><span dir="auto">{topping.name}</span></span>
                          <button type="button" className="ghost-btn danger" onClick={() => handleDeleteTopping(topping.id)}>{s.remove}</button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="reset-container"><button type="button" className="reset-btn" onClick={handleResetParty}>{s.resetParty}</button></div>
                </>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-header"><h2>{s.ovenQueue}</h2><span>{s.activeOrders}</span></div>
            <div className="results-list">
              {submissions.filter((submission) => !submission.ready).length === 0 ? (
                <p className="muted">{s.noActiveOrders}</p>
              ) : (
                submissions.filter((submission) => !submission.ready).map((submission) => (
                  <div key={submission.id} className="queue-row">
                    <div className="queue-row-name">
                      <strong dir="auto">{submission.guestName}</strong>
                      <p dir="auto">{submission.toppings.join(', ') || s.plainPizza}</p>
                    </div>
                    <button type="button" className="waiting-pill mark-ready-btn" onClick={() => handleNotifyReady(submission.id)}>{s.markReady}</button>
                  </div>
                ))
               ) }
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
