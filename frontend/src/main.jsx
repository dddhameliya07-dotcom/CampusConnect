import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const body = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || `Request failed (${response.status})`);
  return body;
}
const fmt = (value) => value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date to be announced';
const categories = ['All Events', 'Technology', 'Cultural', 'Workshop', 'Academic', 'Sports'];

function App() {
  const [role, setRole] = useState('Student');
  const [userId, setUserId] = useState(localStorage.getItem('campusconnect-user') || '');
  const [userDraft, setUserDraft] = useState(userId);
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All Events');
  const [view, setView] = useState('browse');
  const [editing, setEditing] = useState(null);
  const [attending, setAttending] = useState([]);
  const [busy, setBusy] = useState('');

  const refresh = useCallback(async (quiet = false, requestedUserId = userId) => {
    if (!quiet) setLoading(true);
    try {
      const [all, mine] = await Promise.all([
        request('/api/events'),
        requestedUserId ? request(`/api/me/registrations?user_id=${encodeURIComponent(requestedUserId)}`) : Promise.resolve([]),
      ]);
      setEvents(all); setRegistrations(mine); setError('');
    } catch (e) { setError(e.message); }
    finally { if (!quiet) setLoading(false); }
  }, [userId]);
  useEffect(() => { refresh(); const timer = setInterval(() => refresh(true), 12000); return () => clearInterval(timer); }, [refresh]);
  const registeredIds = useMemo(() => new Set(registrations.map(r => String(r.event_id))), [registrations]);
  const filtered = events.filter(e => (category === 'All Events' || (e.category || '').toLowerCase() === category.toLowerCase()) && `${e.title || ''} ${e.location || ''} ${e.description || ''}`.toLowerCase().includes(query.toLowerCase()));
  const capacity = (e) => Number(e.capacity ?? e.seat_capacity ?? e.max_attendees ?? 0);
  const count = (e) => Number(e.registration_count ?? e.applicant_count ?? 0);
  const remaining = (e) => Math.max(0, capacity(e) - count(e));

  const switchUser = (ev) => { ev.preventDefault(); const id = userDraft.trim(); setUserId(id); localStorage.setItem('campusconnect-user', id); setView('browse'); };
  const register = async (event) => {
    const activeUserId = (userDraft.trim() || userId).trim();
    if (!activeUserId) return setError('Enter your existing user ID in the header, then try again.');
    if (activeUserId !== userId) { setUserId(activeUserId); localStorage.setItem('campusconnect-user', activeUserId); }
    setBusy(String(event.id)); setError('');
    setNotice('');
    try {
      await request('/api/registrations', { method: 'POST', body: JSON.stringify({ user_id: activeUserId, event_id: event.id }) });
      await refresh(true, activeUserId);
      setNotice(`You’re registered for ${event.title}.`);
      setView('mine');
    }
    catch (e) { setError(e.message); await refresh(true); }
    finally { setBusy(''); }
  };
  const deregister = async (registration) => {
    const activeUserId = (userDraft.trim() || userId).trim();
    if (!activeUserId) return setError('Enter the existing user ID for this registration in the header.');
    if (activeUserId !== userId) { setUserId(activeUserId); localStorage.setItem('campusconnect-user', activeUserId); }
    setBusy(String(registration.event_id)); setError('');
    try { await request(`/api/registrations/${registration.id}?user_id=${encodeURIComponent(activeUserId)}`, { method: 'DELETE' }); await refresh(true, activeUserId); setNotice('Registration cancelled. Your seat is available again.'); }
    catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };
  const openForm = (event = null) => { setEditing(event); setView('form'); };
  const saveEvent = async (ev) => {
    ev.preventDefault(); const fd = new FormData(ev.currentTarget); const payload = Object.fromEntries(fd.entries()); payload.capacity = Number(payload.capacity); payload.is_open = editing ? editing.is_open !== false : true;
    setBusy('save'); setError('');
    try { await request(editing ? `/api/events/${editing.id}` : '/api/events', { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) }); await refresh(true); setView('manage'); }
    catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };
  const closeEvent = async (event) => { setBusy(String(event.id)); try { await request(`/api/events/${event.id}`, { method: 'PATCH', body: JSON.stringify({ is_open: !event.is_open }) }); await refresh(true); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const deleteEvent = async (event) => { if (!window.confirm(`Delete “${event.title}”? Existing registrations will also be removed.`)) return; setBusy(String(event.id)); try { await request(`/api/events/${event.id}`, { method: 'DELETE' }); await refresh(true); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const showAttendees = async (event) => { setBusy(String(event.id)); try { setAttending(await request(`/api/events/${event.id}/registrations`)); setEditing(event); setView('attendees'); } catch (e) { setError(e.message); } finally { setBusy(''); } };

  return <>
    <header className="topbar"><a className="brand" href="#" onClick={() => setView('browse')}><span className="brandmark">◆</span> CampusConnect</a><div className="headtools"><nav className="roles" aria-label="Switch role">{['Student', 'Organizer'].map(r => <button key={r} className={role === r ? 'active' : ''} onClick={() => { setRole(r); setView(r === 'Organizer' ? 'manage' : 'browse'); }}>{r}</button>)}</nav><form className="identity" onSubmit={switchUser}><input aria-label="Existing user ID" value={userDraft} onChange={e => setUserDraft(e.target.value)} placeholder="Existing user ID"/><button title="Use this user ID">Set user</button></form></div></header>
    <main className="page">
      {error && <div className="alert" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}{notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
      {role === 'Student' && view !== 'attendees' && <><section className="hero"><div><p className="eyebrow">YOUR CAMPUS, IN THE LOOP</p><h1>Discover what’s happening on campus</h1><p>Browse upcoming hackathons, cultural nights, hands-on workshops, and student club meetups. Reserve your spot in one click.</p></div><aside className="stat"><span>Available events</span><strong>{events.filter(e => e.is_open !== false && remaining(e) > 0).length}</strong><small>Open for student registration</small></aside></section><section className="searchrow"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="⌕  Search events by name, venue, or topic…" aria-label="Search events"/><div className="chips">{categories.map(c => <button className={category === c ? 'chosen' : ''} key={c} onClick={() => setCategory(c)}>{c}</button>)}</div></section><div className="sectionhead"><div><h2>{view === 'mine' ? 'My registrations' : 'Upcoming campus events'}</h2><p>{view === 'mine' ? 'Manage the events you have joined.' : `Showing ${filtered.length} event${filtered.length === 1 ? '' : 's'}`}</p></div><button className="textbutton" onClick={() => setView(view === 'mine' ? 'browse' : 'mine')}>{view === 'mine' ? 'Browse events' : `My registrations${registrations.length ? ` (${registrations.length})` : ''}`}</button></div>{view === 'mine' ? <div className="eventgrid">{registrations.map(reg => reg.events && <EventCard key={reg.id} event={{ ...reg.events, registration_count: count(events.find(e => String(e.id) === String(reg.event_id)) || {}) }} registered busy={busy === String(reg.event_id)} onAction={() => deregister(reg)}/>)}</div> : <div className="eventgrid">{loading ? <p className="empty">Loading events…</p> : filtered.map(e => <EventCard key={e.id} event={{...e, registration_count: count(e)}} registered={registeredIds.has(String(e.id))} busy={busy === String(e.id)} onAction={() => registeredIds.has(String(e.id)) ? setView('mine') : register(e)} onDetails={() => { setEditing(e); setView('detail'); }}/>)}</div>}{view === 'detail' && editing && <div className="modalback" onClick={() => setView('browse')}><section className="modal" onClick={e => e.stopPropagation()}><button className="close" onClick={() => setView('browse')}>×</button><span className="tag">{editing.category || 'Campus event'}</span><h2>{editing.title}</h2><p>{editing.description}</p><p>⌖ {editing.location || 'Location to be announced'}</p><p>◷ {fmt(editing.date)} {editing.time || ''}</p><p>{remaining(editing)} seats available · {count(editing)} registered</p><button className="primary" disabled={busy === String(editing.id) || editing.is_open === false || remaining(editing) < 1 || registeredIds.has(String(editing.id))} onClick={() => register(editing)}>{busy === String(editing.id) ? 'Registering?' : registeredIds.has(String(editing.id)) ? 'Already registered' : editing.is_open === false ? 'Registration closed' : remaining(editing) < 1 ? 'Event full' : 'Register now'}</button></section></div>}</>}
      {role === 'Organizer' && <><section className="orghead"><div><p className="eyebrow">ORGANIZER WORKSPACE</p><h1>Manage your campus events</h1><p>Create events, track registrations, and keep students up to date.</p></div><button className="primary" onClick={() => openForm()}>＋ Create event</button></section><div className="kpis"><div><span>Total events</span><strong>{events.length}</strong></div><div><span>Registered students</span><strong>{events.reduce((a,e) => a + count(e), 0)}</strong></div><div><span>Open events</span><strong>{events.filter(e => e.is_open !== false).length}</strong></div></div>{view === 'form' && <section className="formpanel"><div className="sectionhead"><h2>{editing ? 'Edit event' : 'Create an event'}</h2><button className="textbutton" onClick={() => setView('manage')}>Cancel</button></div><form className="eventform" onSubmit={saveEvent}><label>Event name<input name="title" required defaultValue={editing?.title || ''} placeholder="e.g., Spring Robotics Showcase"/></label><label>Description<textarea name="description" required defaultValue={editing?.description || ''} rows="4" placeholder="What will students learn, build, or experience?"/></label><div className="formrow"><label>Category<select name="category" defaultValue={editing?.category || 'Technology'}>{categories.slice(1).map(c => <option key={c}>{c}</option>)}</select></label><label>Location<input name="location" required defaultValue={editing?.location || ''} placeholder="Engineering Lab 204"/></label></div><div className="formrow"><label>Date<input name="date" type="date" required defaultValue={editing?.date ? String(editing.date).slice(0,10) : ''}/></label><label>Time<input name="time" type="time" defaultValue={editing?.time || ''}/></label><label>Seat capacity<input name="capacity" type="number" min="1" required defaultValue={editing ? capacity(editing) : ''}/></label></div><label>Image URL <span className="muted">(optional)</span><input name="image_url" type="url" defaultValue={editing?.image_url || ''} placeholder="https://…"/></label><button className="primary" disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : editing ? 'Save changes' : 'Create event'}</button></form></section>}{view === 'attendees' && <section className="formpanel"><div className="sectionhead"><div><h2>{editing?.title} · Registered students</h2><p>{attending.length} applicant{attending.length === 1 ? '' : 's'}</p></div><button className="textbutton" onClick={() => setView('manage')}>Back to events</button></div><div className="tablewrap"><table><thead><tr><th>Student</th><th>Email</th><th>Registration date</th><th>User ID</th></tr></thead><tbody>{attending.map(a => <tr key={a.id}><td>{a.users?.name || a.users?.full_name || a.users?.email || 'Student'}</td><td>{a.users?.email || '—'}</td><td>{fmt(a.created_at)}</td><td className="mono">{a.user_id}</td></tr>)}</tbody></table>{!attending.length && <p className="empty">No students have registered yet.</p>}</div></section>}{view !== 'form' && view !== 'attendees' && <section className="formpanel"><div className="sectionhead"><div><h2>Your events</h2><p>Event availability and applicant counts update automatically.</p></div></div>{loading ? <p className="empty">Loading events…</p> : <div className="tablewrap"><table><thead><tr><th>Event</th><th>Date</th><th>Applicants</th><th>Seats left</th><th>Status</th><th>Actions</th></tr></thead><tbody>{events.map(e => <tr key={e.id}><td><strong>{e.title}</strong><small className="cellsub">{e.location}</small></td><td>{fmt(e.date)}</td><td>{count(e)}</td><td>{remaining(e)} / {capacity(e)}</td><td><span className={`status ${e.is_open === false ? 'closed' : 'open'}`}>{e.is_open === false ? 'Closed' : 'Open'}</span></td><td><div className="actions"><button onClick={() => showAttendees(e)}>Students</button><button onClick={() => openForm(e)}>Edit</button><button onClick={() => closeEvent(e)}>{e.is_open === false ? 'Reopen' : 'Close'}</button><button className="danger" onClick={() => deleteEvent(e)}>Delete</button></div></td></tr>)}</tbody></table>{!events.length && <p className="empty">No events yet. Create your first campus event.</p>}</div>}</section>}</>}
      <footer>CampusConnect <span>·</span> Changes refresh automatically</footer>
    </main>
  </>;
}

function EventCard({ event, registered, busy, onAction, onDetails }) {
  const cap = Number(event.capacity ?? event.seat_capacity ?? event.max_attendees ?? 0); const left = Math.max(0, cap - Number(event.registration_count || 0)); const full = cap > 0 && left === 0;
  return <article className="eventcard"><div className="cover" style={event.image_url ? { backgroundImage: `linear-gradient(0deg,#0b1c3040,transparent),url("${event.image_url}")` } : {}}><span className="tag">{event.category || 'Campus event'}</span><span className={`status ${event.is_open === false || full ? 'closed' : 'open'}`}>{event.is_open === false ? 'Closed' : full ? 'Full' : left < 4 ? `${left} spots left` : 'Open'}</span></div><div className="cardbody"><h3>{event.title}</h3><p className="meta">▣ {fmt(event.date)} {event.time || ''}</p><p className="meta">⌖ {event.location || 'Location to be announced'}</p><p className="desc">{event.description || 'Join your campus community for this event.'}</p><div className="cardfoot"><span>♧ {event.registration_count || 0} registered</span><button className="primary small" onClick={onDetails || onAction} disabled={busy || (event.is_open === false && !registered) || (full && !registered)}>{busy ? 'Please wait…' : registered ? 'Registered' : event.is_open === false ? 'Closed' : full ? 'Full' : 'View details'}</button></div>{registered && <button className="cancel" onClick={onAction} disabled={busy}>Deregister</button>}</div></article>;
}

createRoot(document.getElementById('root')).render(<App/>);
