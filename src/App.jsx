import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import Icon from './components/Icon.jsx';
import WarehousePage from './pages/WarehousePage.jsx';
import { useAuth } from './auth/AuthContext.jsx';
import { db } from './lib/firebase.js';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const navigation = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'command', label: 'Command Center', icon: 'command' },
  { id: 'fleet', label: 'Fleet', icon: 'fleet' },
  { id: 'vehicles', label: 'Vehicles', icon: 'vehicle' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'diagnostics' },
  { id: 'workshop', label: 'Workshop', icon: 'workshop' },
  { id: 'warehouse', label: 'Warehouse', icon: 'warehouse', admin: true },
  { id: 'assistant', label: 'ALIKO AI', icon: 'ai' },
  { id: 'admin', label: 'Administration', icon: 'admin', admin: true },
];

const titles = Object.fromEntries(navigation.map((item) => [item.id, item.label]));
const knownPages = new Set([...navigation.map((item) => item.id), 'login', 'register', 'profile']);
function pageFromLocation() {
  try {
    const candidate = decodeURIComponent(window.location.hash.slice(1));
    return knownPages.has(candidate) ? candidate : 'home';
  } catch { return 'home'; }
}
function friendlyError(error) {
  const messages = {
    'auth/invalid-credential': 'Email au password si sahihi.',
    'auth/email-already-in-use': 'Email hii tayari ina akaunti.',
    'auth/weak-password': 'Tumia password yenye angalau herufi 6.',
    'auth/invalid-email': 'Weka email sahihi.',
    'permission-denied': 'Huna ruhusa ya kufanya kitendo hiki.',
  };
  return messages[error?.code?.replace('firestore/', '')] || messages[error?.code] || error?.message || 'Hitilafu imetokea. Jaribu tena.';
}

function AuthForm({ mode, onModeChange, onDone }) {
  const { login, register } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isRegister = mode === 'register';

  async function submit(event) {
    event.preventDefault();
    setError(''); setBusy(true);
    try {
      const account = isRegister ? await register(form) : await login(form);
      onDone(isRegister ? 'register' : 'login', account);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); }
  }

  return <div className="auth-wrap"><form className="auth-card" onSubmit={submit}>
    <div className="brand-mark">AJ</div><p className="eyebrow">ALIKO-JB AUTOMOTIVE</p>
    <h1>{isRegister ? 'Create your account' : 'Welcome back'}</h1>
    <p className="muted">{isRegister ? 'Fungua akaunti ya kutumia huduma za magari.' : 'Ingia ili kuendelea na ALIKO-JB.'}</p>
    {isRegister && <label>Jina kamili<input required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>}
    <label>Email<input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
    <label>Password<input required type="password" minLength="6" autoComplete={isRegister ? 'new-password' : 'current-password'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
    {error && <p className="notice error">{error}</p>}
    <button className="button primary full" disabled={busy}>{busy ? 'Inasubiri…' : isRegister ? 'Fungua akaunti' : 'Ingia'}</button>
    <p className="muted auth-switch">{isRegister ? 'Tayari una akaunti?' : 'Huna akaunti?'} <button type="button" className="text-button" onClick={() => onModeChange(isRegister ? 'login' : 'register')}>{isRegister ? 'Ingia' : 'Jisajili'}</button></p>
  </form></div>;
}

function Sidebar({ page, setPage, onClose, mobileOpen, onLogout }) {
  const { user, profile, isAdmin } = useAuth();
  const items = navigation.filter((item) => (!item.admin || isAdmin) && (!item.auth || user));
  return <>
    {mobileOpen && <button aria-label="Funga menu" className="mobile-scrim" onClick={onClose} />}
    <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      <button className="brand" onClick={() => { setPage('home'); onClose(); }}><span className="brand-mark small">AJ</span><span><b>ALIKO JB</b><small>AUTOMOTIVE</small></span></button>
      {user && <div className="profile-chip"><span className="avatar">{(profile?.name || user.email || 'A').slice(0, 1).toUpperCase()}</span><span><b>{profile?.name || user.email}</b><small>{isAdmin ? 'Administrator' : 'User'}</small></span></div>}
      <p className="nav-label">MENU</p>
      <nav className="side-nav" aria-label="Main navigation">{items.map((item) => <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} aria-current={page === item.id ? 'page' : undefined} onClick={() => { setPage(item.id); onClose(); }}><Icon name={item.icon}/><span>{item.label}</span>{item.admin && <span className="nav-badge">ADMIN</span>}</button>)}</nav>
      <div className="sidebar-bottom">{user ? <button className="nav-item" onClick={async () => { await onLogout(); setPage('home'); onClose(); }}><Icon name="logout"/><span>Sign out</span></button> : <button className="nav-item" onClick={() => { setPage('login'); onClose(); }}><Icon name="user"/><span>Login / Register</span></button>}<small>ALIKO-JB • Automotive platform</small></div>
    </aside>
  </>;
}

function Header({ page, setPage, search, setSearch, onMenu, onBack, onSearchSubmit, suggestions, onSelectSuggestion, user, notifications, onReadNotification }) {
  const [showAlerts, setShowAlerts] = useState(false);
  const [showSearchSuggestions, setShowSearchSuggestions] = useState(false);
  const unread = notifications.filter((item) => !item.read).length;
  return <header className="topbar"><button className="icon-button back-button" aria-label="Rudi ukurasa uliopita" onClick={onBack}><Icon name="back"/></button><button className="icon-button menu-button" aria-label="Fungua menu" onClick={onMenu}><Icon name="menu"/></button><div className="breadcrumbs"><span>ALIKO-JB</span><Icon name="arrow" size={15}/><b>{titles[page] || 'Account'}</b></div><div className="search-area"><label className="searchbox"><Icon name="search" size={18}/><input aria-label="Tafuta magari na shughuli" placeholder="Tafuta gari, work order, mtumiaji…" value={search} onFocus={() => setShowSearchSuggestions(true)} onChange={(e) => { setSearch(e.target.value); setShowSearchSuggestions(true); }} onKeyDown={(e) => { if (e.key === 'Escape') setShowSearchSuggestions(false); if (e.key === 'Enter') { e.preventDefault(); onSearchSubmit(); setShowSearchSuggestions(false); } }}/></label>{showSearchSuggestions && search.trim() && <div className="search-suggestions" role="listbox" aria-label="Mapendekezo ya utafutaji">{suggestions.length ? suggestions.map((item) => <button key={item.id} className="search-suggestion" role="option" aria-selected="false" onClick={() => { onSelectSuggestion(item); setShowSearchSuggestions(false); }}><span className="suggestion-icon"><Icon name={item.icon} size={17}/></span><span><b>{item.title}</b><small>{item.detail}</small></span><small className="suggestion-type">{item.type}</small></button>) : <p className="search-no-results">Hakuna taarifa inayolingana.</p>}</div>}</div><div className="top-actions"><button className="icon-button notification-button" aria-label={`Arifa ${unread ? `(${unread} mpya)` : ''}`} aria-expanded={showAlerts} onClick={() => setShowAlerts(!showAlerts)}><Icon name="bell"/>{unread > 0 && <span className="notification-count">{unread > 9 ? '9+' : unread}</span>}</button>{showAlerts && <div className="notification-popover"><div className="notification-heading"><b>Arifa zako</b><small>{unread} mpya</small></div>{notifications.length ? <div className="notification-list">{notifications.map((item) => <button key={item.id} className={`notification-item ${item.read ? '' : 'unread'}`} onClick={() => onReadNotification(item)}><span className="notification-kind"><Icon name={item.kind === 'account' ? 'user' : item.kind === 'vehicle' ? 'vehicle' : item.kind === 'diagnostic' ? 'diagnostics' : item.kind === 'workshop' ? 'workshop' : 'bell'} size={16}/></span><span><b>{item.title}</b><small>{item.message}</small>{item.createdAt?.toDate && <time>{item.createdAt.toDate().toLocaleString()}</time>}</span></button>)}</div> : <p className="muted">Bado hakuna arifa. Matukio ya akaunti na mfumo yataonekana hapa.</p>}</div>}<button className="avatar top-avatar" aria-label={user ? 'Akaunti yangu' : 'Ingia'} onClick={() => setPage(user ? 'profile' : 'login')}><Icon name="user" size={18}/></button></div></header>;
}

function PageTitle({ eyebrow = 'ALIKO-JB AUTOMOTIVE', title, description, action }) {
  return <div className="page-title"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="muted">{description}</p>}</div>{action}</div>;
}

function HomePage({ setPage, user, isAdmin }) {
  const actions = [
    ['fleet', 'fleet', 'Fleet management', 'Vehicles, drivers and GPS'],
    ['vehicles', 'vehicle', 'Vehicle profiles', 'View assigned vehicles and records'],
    ['diagnostics', 'diagnostics', 'Diagnostics', 'Inspect and record vehicle issues'],
    ['workshop', 'workshop', 'Workshop', 'Work orders, repairs and maintenance'],
    ...(isAdmin ? [['warehouse', 'warehouse', 'Warehouse', 'Incoming stock and parts control']] : []),
  ];
  return <>
    <section className="welcome-panel"><div><span className="status-pill"><i/> OPERATIONS PLATFORM</span><h1>{user ? `Karibu, ${user.displayName || user.email?.split('@')[0]}` : 'ALIKO-JB Vehicle Operations'}</h1><p>Simamia magari, madereva, workshop, ghala na matengenezo kwenye mfumo mmoja.</p><div className="welcome-actions"><button className="button white" onClick={() => setPage('workshop')}>Fungua Workshop <Icon name="arrow" size={17}/></button>{!user && <button className="button ghost" onClick={() => setPage('register')}>Fungua akaunti</button>}</div></div><div className="welcome-art"><span>AJ</span><div className="orbit orbit-one"/><div className="orbit orbit-two"/></div></section>
    <div className="stat-grid"><div className="stat-card"><span className="stat-icon blue"><Icon name="fleet"/></span><div><b>Fleet</b><small>Vehicles and drivers</small></div></div><div className="stat-card"><span className="stat-icon green"><Icon name="workshop"/></span><div><b>Workshop</b><small>Work orders and repairs</small></div></div><div className="stat-card"><span className="stat-icon orange"><Icon name="warehouse"/></span><div><b>Warehouse</b><small>Parts and incoming goods</small></div></div><div className="stat-card"><span className="stat-icon purple"><Icon name="admin"/></span><div><b>{isAdmin ? 'Manager' : user ? 'Team member' : 'Guest'}</b><small>Operations access</small></div></div></div>
    <div className="section-heading"><div><p className="eyebrow">OPERATIONS</p><h2>Fungua sehemu ya kazi</h2></div></div>
    <div className="action-grid">{actions.map(([id, icon, title, detail]) => <button key={id} className="action-card" onClick={() => setPage(id)}><span className="action-icon"><Icon name={icon}/></span><span><b>{title}</b><small>{detail}</small></span><Icon name="arrow" size={18}/></button>)}</div>
    {isAdmin && <section className="admin-callout"><Icon name="admin"/><div><b>Usimamizi wa timu</b><p>Dhibiti akaunti na majukumu ya watumiaji wa mfumo.</p></div><button className="button primary" onClick={() => setPage('admin')}>Fungua usimamizi</button></section>}
  </>;
}

function SignInPrompt({ setPage, title = 'Ingia ili kuendelea', description = 'Fungua akaunti yako ili taarifa na huduma binafsi zihifadhiwe kwa usalama.' }) {
  return <section className="guest-access-panel"><span className="empty-icon"><Icon name="user" size={26}/></span><div><h3>{title}</h3><p>{description}</p><small>Taarifa zako zinahifadhiwa kwenye akaunti yako pekee.</small></div><div className="guest-access-actions"><button className="button primary" onClick={() => setPage('login')}>Ingia</button><button className="button secondary" onClick={() => setPage('register')}>Jisajili bure</button></div></section>;
}

const markerIcon = L.divIcon({ className: 'vehicle-marker', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] });

function VehicleEditor({ initial, users, onClose, onSave }) {
  const [form, setForm] = useState(initial || { plate: '', make: '', model: '', year: '', driverId: '', vin: '', odometerKm: '', engine: '', transmission: '', trackerImei: '', traccarDeviceId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drivers = users.filter((item) => item.role === 'driver');
  async function submit(event) { event.preventDefault(); setBusy(true); setError(''); try { await onSave(form); onClose(); } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); } }
  return <div className="modal-backdrop"><form className="dialog course-editor" onSubmit={submit}><button type="button" className="icon-button dialog-close" aria-label="Funga" onClick={onClose}><Icon name="close"/></button><p className="eyebrow">ADMIN • FLEET</p><h2>{initial?.id ? 'Hariri gari' : 'Sajili gari'}</h2><div className="form-row"><label>Namba ya usajili<input required maxLength="20" value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}/></label><label>Mtengenezaji<input required value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })}/></label></div><div className="form-row"><label>Model<input required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}/></label><label>Mwaka<input type="number" min="1950" max="2100" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}/></label></div><label>Driver assigned<select value={form.driverId || ''} onChange={(e) => setForm({ ...form, driverId: e.target.value })}><option value="">Hakuna driver</option>{drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name || driver.email}</option>)}</select>{!drivers.length && <small className="muted">Weka role ya Driver kwenye sehemu ya Watumiaji kwanza.</small>}</label><div className="form-row"><label>VIN<input maxLength="40" value={form.vin || ''} onChange={(e) => setForm({ ...form, vin: e.target.value.toUpperCase() })}/></label><label>Odometer (km)<input type="number" min="0" value={form.odometerKm ?? ''} onChange={(e) => setForm({ ...form, odometerKm: e.target.value })}/></label></div><div className="form-row"><label>Injini<input value={form.engine || ''} onChange={(e) => setForm({ ...form, engine: e.target.value })} placeholder="mf. 2KD-FTV"/></label><label>Transmission<input value={form.transmission || ''} onChange={(e) => setForm({ ...form, transmission: e.target.value })} placeholder="mf. Manual 5-speed"/></label></div><div className="form-row"><label>Tracker IMEI<input maxLength="40" value={form.trackerImei || ''} onChange={(e) => setForm({ ...form, trackerImei: e.target.value })}/></label><label>Traccar device ID<input maxLength="40" value={form.traccarDeviceId || ''} onChange={(e) => setForm({ ...form, traccarDeviceId: e.target.value })}/></label></div>{error && <p className="notice error">{error}</p>}<div className="dialog-actions"><button type="button" className="button secondary" onClick={onClose}>Ghairi</button><button className="button primary" disabled={busy}>{busy ? 'Inahifadhi…' : 'Hifadhi gari'}</button></div></form></div>;
}

function FleetPage({ vehicles, users, isAdmin, user, loading, isMap, onCreate, onEdit, onDelete, onShareLocation, sharingId, onStopSharing, setPage }) {
  const located = vehicles.filter((vehicle) => Number.isFinite(vehicle.location?.lat) && Number.isFinite(vehicle.location?.lng));
  const center = located.length ? [located[0].location.lat, located[0].location.lng] : [-6.7924, 39.2083];
  const assigned = (vehicle) => vehicle.driverId === user?.uid;
  return <><PageTitle title={isMap ? 'Fleet Management' : 'Vehicles'} description={isMap ? 'Magari yaliyosajiliwa na GPS location zinazotumwa na driver au GPS ingest.' : 'Rekodi za magari na driver assignments.'} action={isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Sajili gari</button>}/>
    {!user ? <SignInPrompt setPage={setPage} title="Ingia ili kufungua Fleet" description="Taarifa za magari na GPS ni za akaunti yenye ruhusa."/> : <>{isMap && <section className="fleet-map"><MapContainer center={center} zoom={located.length ? 11 : 6} scrollWheelZoom className="map-view"><TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>{located.map((vehicle) => <Marker key={vehicle.id} position={[vehicle.location.lat, vehicle.location.lng]} icon={markerIcon}><Popup><b>{vehicle.plate}</b><br/>{vehicle.make} {vehicle.model}<br/>Speed: {vehicle.speed || 0} km/h</Popup></Marker>)}</MapContainer>{!located.length && <div className="map-empty">Hakuna location ya GPS iliyotumwa bado.</div>}</section>}{loading ? <p className="empty-state">Inapakia magari…</p> : !vehicles.length ? <div className="empty-state"><span className="empty-icon"><Icon name="fleet" size={28}/></span><h3>{isAdmin ? 'Bado hakuna magari' : 'Hakuna gari lililopangiwa akaunti yako'}</h3><p>{isAdmin ? 'Sajili gari na umchague driver ili aanze kutuma GPS.' : 'Admin akikipangia gari akaunti yako, litaonekana hapa.'}</p>{isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Sajili gari</button>}</div> : <div className="vehicle-grid">{vehicles.map((vehicle) => <article className="vehicle-card" key={vehicle.id}><div className="vehicle-card-head"><span className="stat-icon blue"><Icon name="vehicle"/></span><span className={`vehicle-state ${vehicle.status === 'online' ? 'online' : ''}`}>{vehicle.status === 'online' ? 'GPS LIVE' : 'OFFLINE'}</span></div><h3>{vehicle.plate}</h3><p className="muted">{vehicle.make} {vehicle.model}{vehicle.year ? ` • ${vehicle.year}` : ''}</p><div className="vehicle-facts"><span><small>DRIVER</small><b>{users.find((item) => item.id === vehicle.driverId)?.name || users.find((item) => item.id === vehicle.driverId)?.email || (assigned(vehicle) ? profileName(user) : 'Hajapangiwa')}</b></span><span><small>SPEED</small><b>{vehicle.speed || 0} km/h</b></span><span><small>LAST GPS</small><b>{vehicle.lastUpdatedAt?.toDate ? vehicle.lastUpdatedAt.toDate().toLocaleString() : 'Bado'}</b></span></div><div className="vehicle-actions">{assigned(vehicle) && (sharingId === vehicle.id ? <button className="button secondary" onClick={onStopSharing}>Simamisha GPS</button> : <button className="button primary" onClick={() => onShareLocation(vehicle)}>Anza kushiriki GPS</button>)}{isAdmin && <><button className="icon-button" aria-label={`Hariri ${vehicle.plate}`} onClick={() => onEdit(vehicle)}><Icon name="edit" size={17}/></button><button className="icon-button danger" aria-label={`Futa ${vehicle.plate}`} onClick={() => onDelete(vehicle)}><Icon name="trash" size={17}/></button></>}</div></article>)}</div>}</>}
  </>;
}

function profileName(user) { return user?.displayName || user?.email || 'Driver'; }

function AdminPage({ users, usersLoading, onRoleChange, currentUserId, initialTab, setInitialTab }) {
  const [tab, setTab] = useState(initialTab || 'overview');
  const adminCount = users.filter((account) => account.role === 'admin').length;
  const driverCount = users.filter((account) => account.role === 'driver').length;
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  function selectTab(nextTab) { setTab(nextTab); setInitialTab(nextTab); }
  return <><PageTitle eyebrow="ADMINISTRATION" title="Usimamizi wa mfumo" description="Dhibiti akaunti, roles na timu ya workshop na fleet."/><div className="admin-tabs"><button className={tab === 'overview' ? 'selected' : ''} onClick={() => selectTab('overview')}>Muhtasari</button><button className={tab === 'users' ? 'selected' : ''} onClick={() => selectTab('users')}>Watumiaji ({users.length})</button></div>{tab === 'overview' ? <><div className="admin-summary-grid"><button className="admin-summary-card" onClick={() => selectTab('users')}><span>WATUMIAJI WOTE</span><b>{users.length}</b><small>{usersLoading ? 'Inapakia…' : 'Akaunti zilizosajiliwa'}</small></button><button className="admin-summary-card" onClick={() => selectTab('users')}><span>ADMIN</span><b>{adminCount}</b><small>Wanaweza kusimamia mfumo</small></button><button className="admin-summary-card" onClick={() => selectTab('users')}><span>MADEREVA</span><b>{driverCount}</b><small>Waliopewa role ya Driver</small></button></div><div className="admin-toolbar"><div><h2>Uongozi wa mfumo</h2><p className="muted">Teua admin, driver au user. Role ya admin inatoa ruhusa ya kusimamia fleet, workshop, warehouse na akaunti.</p></div></div><div className="admin-control-grid"><button className="action-card" onClick={() => selectTab('users')}><span className="action-icon"><Icon name="admin"/></span><span><b>Dhibiti watumiaji na admin</b><small>Badilisha role za akaunti zilizosajiliwa</small></span><Icon name="arrow"/></button><button className="action-card" onClick={() => selectTab('users')}><span className="action-icon"><Icon name="user"/></span><span><b>Weka role ya Driver</b><small>Driver anaona gari lake na Workshop</small></span><Icon name="arrow"/></button></div><p className="notice">Watumiaji wapya hujisajili kwanza kama User; admin anaweza kuwapa role ya User, Driver au Admin hapa.</p></> : <><div className="admin-toolbar"><div><h2>Watumiaji na admin</h2><p className="muted">Mtu huonekana baada ya kujisajili. Badilisha role yake kwenye orodha hii.</p></div></div>{usersLoading ? <p className="empty-state">Inapakia watumiaji…</p> : <div className="table-wrap"><table><thead><tr><th>Jina</th><th>Email</th><th>Role</th></tr></thead><tbody>{users.map((account) => <tr key={account.id}><td><b>{account.name || 'User'}</b></td><td>{account.email || '—'}</td><td><select aria-label={`Role ya ${account.email}`} disabled={account.id === currentUserId} value={['admin', 'driver'].includes(account.role) ? account.role : 'user'} onChange={(e) => onRoleChange(account.id, e.target.value)}><option value="user">User</option><option value="driver">Driver</option><option value="admin">Admin</option></select></td></tr>)}{!users.length && <tr><td colSpan="3">Bado hakuna watumiaji.</td></tr>}</tbody></table></div>}</>}</>;
}

function DiagnosticsPage({ vehicles, records, user, loading, onSave, setPage }) {
  const [form, setForm] = useState({ vehicleId: '', plate: '', coolantTempC: '', batteryV: '', fuelLevel: '' });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function scan(event) {
    event.preventDefault(); setBusy(true); setError('');
    const readings = { coolantTempC: Number(form.coolantTempC), batteryV: Number(form.batteryV), fuelLevel: Number(form.fuelLevel) };
    const findings = [];
    if (readings.coolantTempC > 100) findings.push({ code: 'TEMP-201', severity: 'high', message: 'Joto la injini liko juu.' });
    if (readings.batteryV < 12.2) findings.push({ code: 'BAT-302', severity: 'medium', message: 'Voltage ya battery iko chini.' });
    if (readings.fuelLevel < 15) findings.push({ code: 'FUEL-101', severity: 'low', message: 'Mafuta yamekaribia kuisha.' });
    if (!findings.length) findings.push({ code: 'SYS-000', severity: 'ok', message: 'Hakuna tatizo lililoonekana kwenye vipimo hivi.' });
    const healthScore = Math.max(0, 100 - findings.reduce((score, item) => score + ({ high: 40, medium: 20, low: 10 }[item.severity] || 0), 0));
    const report = { vehicleId: form.vehicleId || null, plate: form.plate.trim().toUpperCase(), readings, findings, healthScore, riskLevel: healthScore > 80 ? 'good' : healthScore > 50 ? 'warning' : 'critical' };
    try { await onSave(report); setResult(report); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); }
  }
  if (!user) return <><PageTitle title="Diagnostics" description="Ukaguzi wa vipimo vya gari."/><SignInPrompt setPage={setPage} title="Ingia kuhifadhi ukaguzi wako" description="Ripoti za gari na historia yake ni binafsi. Kozi za bure na preview zinabaki wazi bila kuingia."/></>;
  return <><PageTitle title="Diagnostics" description="Weka vipimo ulivyosoma kwenye gari. OBD live bado haijaunganishwa."/><form className="diagnostic-form" onSubmit={scan}><label>Gari<select value={form.vehicleId} onChange={(e) => { const vehicle = vehicles.find((item) => item.id === e.target.value); setForm({ ...form, vehicleId: e.target.value, plate: vehicle?.plate || form.plate }); }}><option value="">Ingiza plate mwenyewe</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plate} • {vehicle.make} {vehicle.model}</option>)}</select></label>{!form.vehicleId && <label>Namba ya usajili<input required value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}/></label>}<label>Coolant temperature (°C)<input type="number" required min="-40" max="250" step="0.1" value={form.coolantTempC} onChange={(e) => setForm({ ...form, coolantTempC: e.target.value })}/></label><label>Battery voltage (V)<input type="number" required min="0" max="40" step="0.1" value={form.batteryV} onChange={(e) => setForm({ ...form, batteryV: e.target.value })}/></label><label>Fuel level (%)<input type="number" required min="0" max="100" step="1" value={form.fuelLevel} onChange={(e) => setForm({ ...form, fuelLevel: e.target.value })}/></label><button className="button primary" disabled={busy}>{busy ? 'Inakagua…' : 'Fanya ukaguzi'}</button></form>{error && <p className="notice error">{error}</p>}{result && <section className={`diagnostic-result ${result.riskLevel}`}><div><p className="eyebrow">RIPOTI • {result.plate || 'GARI'}</p><h2>Health score: {result.healthScore}/100</h2><span className="status-pill">{result.riskLevel.toUpperCase()}</span></div><ul>{result.findings.map((finding) => <li key={finding.code}><b>{finding.code}</b> {finding.message}</li>)}</ul></section>}<div className="section-heading"><h2>Ukaguzi uliopita</h2></div>{loading ? <p className="empty-state">Inapakia rekodi…</p> : records.length ? <div className="table-wrap"><table><thead><tr><th>Gari</th><th>Health</th><th>Hali</th><th>Tarehe</th><th>Matokeo</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{record.plate || '—'}</td><td>{record.healthScore}/100</td><td>{record.riskLevel}</td><td>{record.createdAt?.toDate ? record.createdAt.toDate().toLocaleDateString() : 'Sasa hivi'}</td><td>{(record.findings || []).map((item) => item.code).join(', ')}</td></tr>)}</tbody></table></div> : <p className="muted">Bado hakuna ripoti zilizohifadhiwa.</p>}</>;
  }

    function WorkshopPage({ orders, vehicles, user, isAdmin, loading, messages, onMessage, onCreate, onStatus, onPlan, onDelete, schedules, records, onSaveSchedule, onRecord, setPage }) {
  const [form, setForm] = useState({ vehicleId: '', plate: '', issue: '', issueType: 'engine', priority: 'normal', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) { event.preventDefault(); setBusy(true); setError(''); try { await onCreate(form); setForm({ vehicleId: '', plate: '', issue: '', issueType: 'engine', priority: 'normal', description: '' }); } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); } }
  if (!user) return <><PageTitle title="Workshop" description="Tuma ombi la huduma au fuatilia repair order."/><SignInPrompt setPage={setPage} title="Ingia kuomba huduma na kufuatilia" description="Ombi la workshop na taarifa za matengenezo zinahusishwa na akaunti yako mwenyewe."/></>;
  return <><PageTitle title="Workshop" description={isAdmin ? 'Panga kazi, jibu madereva na rekodi huduma za magari.' : 'Ripoti tatizo, fuatilia majibu na tarehe za matengenezo.'}/><form className="workshop-form" onSubmit={submit}><h2>Ripoti tatizo / omba huduma</h2><div className="form-row"><label>Gari<select value={form.vehicleId} onChange={(e) => { const vehicle = vehicles.find((item) => item.id === e.target.value); setForm({ ...form, vehicleId: e.target.value, plate: vehicle?.plate || form.plate }); }}><option value="">Nyingine / andika plate</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plate} • {vehicle.make} {vehicle.model}</option>)}</select></label>{!form.vehicleId && <label>Namba ya usajili<input required value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}/></label>}<label>Aina ya tatizo<input required maxLength="100" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })}/></label><label>Kundi<select value={form.issueType} onChange={(e) => setForm({ ...form, issueType: e.target.value })}><option value="engine">Injini</option><option value="transmission">Gearbox / transmission</option><option value="electrical">Umeme</option><option value="brakes">Breki</option><option value="tires">Matairi</option><option value="body">Body / chassis</option><option value="other">Nyingine</option></select></label><label>Uharaka<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="normal">Kawaida</option><option value="urgent">Haraka</option><option value="emergency">Dharura</option></select></label></div><label>Maelezo<textarea required rows="3" maxLength="1200" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></label>{error && <p className="notice error">{error}</p>}<button className="button primary" disabled={busy}>{busy ? 'Inatuma…' : 'Tuma ombi kwa workshop'}</button></form><div className="section-heading"><h2>{isAdmin ? 'Kazi za workshop' : 'Ripoti zangu'}</h2></div>{loading ? <p className="empty-state">Inapakia maombi…</p> : orders.length ? <div className="workorder-list">{orders.map((order) => { const thread = messages.filter((message) => message.workOrderId === order.id); return <article className="workorder-card" key={order.id}><div><span className={`course-status ${order.status === 'completed' ? '' : 'draft'}`}>{({ open: 'Mpya', triage: 'Inachunguzwa', awaiting_parts: 'Inasubiri parts', scheduled: 'Imepangwa', in_progress: 'Inaendelea', quality_check: 'Ukaguzi wa mwisho', completed: 'Imekamilika', cancelled: 'Imefungwa' })[order.status] || order.status || 'Mpya'}</span>{order.priority && <span className={`priority-pill ${order.priority}`}>{({ normal: 'Kawaida', urgent: 'Haraka', emergency: 'Dharura' })[order.priority] || order.priority}</span>}<h3>{order.issue}</h3><p className="muted">{order.plate} • {order.issueType || 'other'} • {order.description}</p><small>{order.email || ''}{order.createdAt?.toDate ? ` • ${order.createdAt.toDate().toLocaleString()}` : ''}</small>{isAdmin && <WorkPlanEditor order={order} onSave={onPlan}/>}<div className="workorder-thread">{thread.map((message) => <p key={message.id}><b>{message.senderName || (message.senderId === order.userId ? 'Dereva' : 'Workshop')}:</b> {message.body}</p>)}<form onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.message; if (input.value.trim()) { onMessage(order, input.value.trim()); input.value = ''; } }}><input name="message" maxLength="1200" placeholder={isAdmin ? 'Jibu dereva / taarifa ya hatua…' : 'Ongeza taarifa au jibu…'} required/><button className="button small secondary">Tuma ujumbe</button></form></div></div>{isAdmin && <div className="workorder-actions"><select aria-label={`Hali ya ${order.issue}`} value={order.status || 'open'} onChange={(e) => onStatus(order, e.target.value)}><option value="open">Mpya</option><option value="triage">Inachunguzwa</option><option value="awaiting_parts">Inasubiri parts</option><option value="scheduled">Imepangwa</option><option value="in_progress">Inaendelea</option><option value="quality_check">Ukaguzi wa mwisho</option><option value="completed">Imekamilika</option><option value="cancelled">Imefungwa</option></select><button className="icon-button danger" aria-label="Futa ombi" onClick={() => onDelete(order)}><Icon name="trash" size={17}/></button></div>}</article>; })}</div> : <div className="empty-state"><h3>Bado hakuna maombi</h3><p>Ripoti mpya zitaonekana hapa na kusubiri workshop izishughulikie.</p></div>}<MaintenancePanel vehicles={vehicles} schedules={schedules} records={records} isAdmin={isAdmin} onSaveSchedule={onSaveSchedule} onRecord={onRecord}/></>;
}

function WorkPlanEditor({ order, onSave }) {
  const [form, setForm] = useState({ technician: order.technician || '', bay: order.bay || '', scheduledFor: order.scheduledFor || '', estimatedHours: order.estimatedHours ?? '', diagnosis: order.diagnosis || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) { event.preventDefault(); setBusy(true); setError(''); try { await onSave(order, form); } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); } }
  return <details className="workplan-details"><summary>Mpango wa matengenezo {order.technician ? `· ${order.technician}` : ''}</summary><form className="workplan-form" onSubmit={submit}><label>Fundi / technician<input maxLength="100" value={form.technician} onChange={(e) => setForm({ ...form, technician: e.target.value })} placeholder="Jina au email ya fundi"/></label><label>Bay / eneo<input maxLength="40" value={form.bay} onChange={(e) => setForm({ ...form, bay: e.target.value })} placeholder="Bay 1"/></label><label>Muda uliopangwa<input type="datetime-local" value={form.scheduledFor} onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })}/></label><label>Makadirio ya kazi (saa)<input type="number" min="0" step="0.25" value={form.estimatedHours} onChange={(e) => setForm({ ...form, estimatedHours: e.target.value })}/></label><label>Utambuzi / kazi iliyopangwa<textarea rows="2" maxLength="1200" value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })}/></label>{error && <p className="notice error">{error}</p>}<button className="button small secondary" disabled={busy}>{busy ? 'Inahifadhi…' : 'Hifadhi mpango'}</button></form></details>;
}

function MaintenancePanel({ vehicles, schedules, records, isAdmin, onSaveSchedule, onRecord }) {
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id || '');
  const [schedule, setSchedule] = useState({ serviceType: 'Engine oil and filter', intervalKm: '', intervalMonths: '', dueKm: '', dueDate: '' });
  const [record, setRecord] = useState({ scheduleId: '', odometerKm: '', notes: '', cost: '' });
  const [error, setError] = useState('');
  useEffect(() => { if (!vehicles.some((v) => v.id === vehicleId)) setVehicleId(vehicles[0]?.id || ''); }, [vehicles, vehicleId]);
  const forVehicle = schedules.filter((item) => item.vehicleId === vehicleId);
  const now = Date.now();
  const due = (item) => (Number.isFinite(Number(item.dueKm)) && Number(vehicles.find((v) => v.id === item.vehicleId)?.odometerKm) >= Number(item.dueKm)) || (item.dueDate && new Date(item.dueDate).getTime() <= now + 30 * 86400000);
  const dateValue = (value) => value?.toDate ? value.toDate().toLocaleDateString() : value ? new Date(value).toLocaleDateString() : '—';
  async function save(e) { e.preventDefault(); setError(''); try { await onSaveSchedule({ ...schedule, vehicleId, intervalKm: schedule.intervalKm ? Number(schedule.intervalKm) : null, intervalMonths: schedule.intervalMonths ? Number(schedule.intervalMonths) : null, dueKm: schedule.dueKm ? Number(schedule.dueKm) : null }); setSchedule({ ...schedule, intervalKm: '', intervalMonths: '', dueKm: '', dueDate: '' }); } catch (cause) { setError(friendlyError(cause)); } }
  async function complete(e) { e.preventDefault(); setError(''); try { await onRecord({ ...record, vehicleId, odometerKm: Number(record.odometerKm), cost: record.cost ? Number(record.cost) : null }); setRecord({ scheduleId: '', odometerKm: '', notes: '', cost: '' }); } catch (cause) { setError(friendlyError(cause)); } }
  return <section className="maintenance-panel"><div className="section-heading"><div><h2>Ratiba na historia ya service</h2><p className="muted">Vikumbusho hutumia odometer na tarehe ya gari husika. Weka vipindi kulingana na mwongozo wa mtengenezaji.</p></div></div><label>Chagua gari<select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>)}</select></label>{!vehicles.length ? <p className="muted">Hakuna gari uliloweza kufuatilia service.</p> : <>{forVehicle.map((item) => { const overdue = due(item); return <article className={`service-row ${overdue ? 'service-due' : ''}`} key={item.id}><div><span className="course-status">{overdue ? 'SERVICE INAKARIBIA / IMEFIKA' : 'IMEPANGWA'}</span><h3>{item.serviceType}</h3><p className="muted">Inayofuata: {item.dueKm ? `${Number(item.dueKm).toLocaleString()} km` : '—'} · {dateValue(item.dueDate)}</p><small>Kila {item.intervalKm ? `${Number(item.intervalKm).toLocaleString()} km` : '—'} / {item.intervalMonths || '—'} miezi</small></div>{isAdmin && <button className="button secondary" onClick={() => setRecord({ ...record, scheduleId: item.id })}>Rekodi service</button>}</article>; })}{!forVehicle.length && <p className="muted">Bado hakuna ratiba ya service ya gari hili.</p>}
    {isAdmin && <><form className="workshop-form" onSubmit={save}><h3>Weka ratiba ya service</h3><div className="form-row"><label>Aina ya service<input required value={schedule.serviceType} onChange={(e) => setSchedule({ ...schedule, serviceType: e.target.value })} placeholder="Engine oil, gearbox oil, brakes…"/></label><label>Interval (km)<input type="number" min="1" value={schedule.intervalKm} onChange={(e) => setSchedule({ ...schedule, intervalKm: e.target.value })}/></label><label>Interval (miezi)<input type="number" min="1" value={schedule.intervalMonths} onChange={(e) => setSchedule({ ...schedule, intervalMonths: e.target.value })}/></label></div><div className="form-row"><label>Odometer inayofuata km<input type="number" min="0" value={schedule.dueKm} onChange={(e) => setSchedule({ ...schedule, dueKm: e.target.value })}/></label><label>Tarehe inayofuata<input type="date" value={schedule.dueDate} onChange={(e) => setSchedule({ ...schedule, dueDate: e.target.value })}/></label></div><button className="button primary">Hifadhi ratiba</button></form><form className="workshop-form" onSubmit={complete}><h3>Hifadhi huduma iliyofanyika</h3><div className="form-row"><label>Ratiba<select value={record.scheduleId} onChange={(e) => setRecord({ ...record, scheduleId: e.target.value })} required><option value="">Chagua service</option>{forVehicle.map((item) => <option key={item.id} value={item.id}>{item.serviceType}</option>)}</select></label><label>Odometer wakati wa service (km)<input type="number" min="0" required value={record.odometerKm} onChange={(e) => setRecord({ ...record, odometerKm: e.target.value })}/></label><label>Gharama (hiari)<input type="number" min="0" value={record.cost} onChange={(e) => setRecord({ ...record, cost: e.target.value })}/></label></div><label>Kazi/fundi/maelezo<input value={record.notes} onChange={(e) => setRecord({ ...record, notes: e.target.value })}/></label><button className="button secondary">Hifadhi rekodi na weka due ijayo</button></form></>}{error && <p className="notice error">{error}</p>}<h3>Historia ya matengenezo</h3>{records.filter((item) => item.vehicleId === vehicleId).map((item) => <article className="service-row" key={item.id}><div><b>{item.serviceType}</b><p className="muted">{Number(item.odometerKm).toLocaleString()} km · {dateValue(item.serviceDate)}{item.cost != null ? ` · ${item.cost} gharama` : ''}</p><small>{item.notes || ''}</small></div></article>)}</>}</section>;
}

function ModulePage({ page, setPage, user, profile, onLogout }) {
  const modules = {
    command: ['Command Center', 'Kituo cha kuingia kwenye huduma kuu za ALIKO-JB.'],
    fleet: ['Fleet Management', 'Muhtasari wa magari na ufuatiliaji wa GPS.'],
    vehicles: ['Vehicles', 'Orodha na taarifa za magari ya mfumo.'],
    diagnostics: ['Diagnostics', 'Uchunguzi na historia ya matatizo ya gari.'],
    workshop: ['Workshop', 'Kazi za matengenezo na repair orders.'],
    assistant: ['ALIKO AI Assistant', 'Uliza kuhusu diagnostics, automotive engineering au huduma za workshop.'],
    profile: ['Akaunti yangu', user?.email || 'Ingia ili kuona taarifa za akaunti.'],
  };
  const [title, description] = modules[page] || modules.command;
  const icon = navigation.find((item) => item.id === page)?.icon || 'user';
  const moduleActions = {
    command: [['fleet', 'Fungua Fleet', 'fleet'], ['vehicles', 'Magari', 'vehicles'], ['diagnostics', 'Diagnostics', 'diagnostics'], ['workshop', 'Workshop', 'workshop']],
    fleet: [['vehicle', 'Orodha ya magari', 'vehicles'], ['diagnostics', 'Fungua Diagnostics', 'diagnostics']],
    vehicles: [['fleet', 'Rudi Fleet', 'fleet'], ['workshop', 'Kazi za Workshop', 'workshop']],
    diagnostics: [['vehicle', 'Chagua gari', 'vehicles'], ['fleet', 'Fungua Fleet', 'fleet']],
    workshop: [['vehicle', 'Angalia magari', 'vehicles'], ['warehouse', 'Fungua Warehouse', 'warehouse']],
  };
  return <><PageTitle title={title} description={description}/>{page === 'profile' && user ? <section className="module-panel profile-summary"><span className="module-icon"><Icon name="user" size={30}/></span><h2>{profile?.name || user.displayName || 'ALIKO-JB User'}</h2><p>{user.email}</p><span className="status-pill">{profile?.role === 'admin' ? 'ADMINISTRATOR' : 'USER ACCOUNT'}</span><button className="button secondary" onClick={onLogout}>Toka kwenye akaunti</button></section> : page === 'profile' ? <section className="module-panel"><span className="module-icon"><Icon name="user" size={30}/></span><h2>Ingia kwenye akaunti</h2><p>Ingia au fungua akaunti ili kuona kozi zako na huduma za user.</p><button className="button primary" onClick={() => setPage('login')}>Ingia</button></section> : <><section className="module-panel"><span className="module-icon"><Icon name={icon} size={30}/></span><h2>{page === 'assistant' ? 'Msaidizi wa ALIKO-JB' : title}</h2><p>{page === 'assistant' ? 'Muunganisho wa AI unahitaji huduma ya backend na API key salama. Hapa hatuonyeshi majibu ya kubuni.' : page === 'fleet' || page === 'vehicles' ? 'Ramani na taarifa za magari zinahitaji data ya GPS kutoka kwenye kifaa au mfumo wa backend. Sehemu hii haitaonyesha location ya kubuni.' : page === 'diagnostics' ? 'Huduma ya diagnostics itahitaji backend inayopatikana na data ya gari; endpoint ya sasa inahitaji kurekebishwa kwanza.' : page === 'workshop' ? 'Rekodi za repair orders na matengenezo zitaunganishwa baada ya kuweka data model na ruhusa zake.' : 'Tumia njia za mkato hapa kufungua sehemu kuu za mfumo.'}</p>{page === 'assistant' && <button className="button secondary" disabled title="Inahitaji kuunganishwa na AI backend">AI integration inahitajika</button>}</section>{moduleActions[page] && <div className="module-actions">{moduleActions[page].map(([iconName, label, target]) => <button className="action-card" key={target} onClick={() => setPage(target)}><span className="action-icon"><Icon name={iconName}/></span><b>{label}</b><Icon name="arrow" size={18}/></button>)}</div>}</>}</>;
}

export default function App() {
  const { user, profile, loading: authLoading, isAdmin, logout } = useAuth();
  const [page, setPageState] = useState(pageFromLocation);
  const [search, setSearch] = useState('');
  const [adminTab, setAdminTab] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState([]);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [workOrders, setWorkOrders] = useState([]);
  const [workOrdersLoading, setWorkOrdersLoading] = useState(false);
  const [workOrderMessages, setWorkOrderMessages] = useState([]);
  const [serviceSchedules, setServiceSchedules] = useState([]);
  const [maintenanceRecords, setMaintenanceRecords] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [inventoryTransactions, setInventoryTransactions] = useState([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [toast, setToast] = useState('');
  const [sharingVehicleId, setSharingVehicleId] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const locationWatchId = useRef(null);
  const lastLocationWrite = useRef(0);
  const pageRef = useRef(page);
  const pageStack = useRef([]);
  const historyIndex = useRef(0);

  function setPage(nextPage) {
    const target = knownPages.has(nextPage) ? nextPage : 'home';
    if (target === pageRef.current) return;
    pageStack.current.push(pageRef.current);
    historyIndex.current += 1;
    window.history.pushState({ alikoPage: target, alikoIndex: historyIndex.current }, '', `${window.location.pathname}${window.location.search}#${encodeURIComponent(target)}`);
    pageRef.current = target;
    setPageState(target);
  }

  function goBack() {
    if (pageStack.current.length) window.history.back();
    else setPage('home');
  }

  async function notifyActivity(kind, title, message, userId = user?.uid) {
    if (!userId) return;
    try {
      await addDoc(collection(db, 'users', userId, 'notifications'), {
        kind, title: String(title).slice(0, 100), message: String(message).slice(0, 500),
        read: false, createdAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn('Unable to save in-app notification:', error);
    }
  }

  async function readNotification(item) {
    if (item.read || !user) return;
    try { await updateDoc(doc(db, 'users', user.uid, 'notifications', item.id), { read: true }); }
    catch (error) { setToast(friendlyError(error)); }
  }

  useEffect(() => {
    window.history.replaceState({ alikoPage: pageRef.current, alikoIndex: historyIndex.current }, '', `${window.location.pathname}${window.location.search}#${encodeURIComponent(pageRef.current)}`);
    const handlePopState = (event) => {
      const target = knownPages.has(event.state?.alikoPage) ? event.state.alikoPage : pageFromLocation();
      const targetIndex = Number.isInteger(event.state?.alikoIndex) ? event.state.alikoIndex : 0;
      if (targetIndex < historyIndex.current) {
        for (let step = historyIndex.current; step > targetIndex; step -= 1) pageStack.current.pop();
      } else if (targetIndex > historyIndex.current) pageStack.current.push(pageRef.current);
      historyIndex.current = targetIndex;
      pageRef.current = target;
      setPageState(target);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    setNotifications([]);
    if (!user) { setNotifications([]); return undefined; }
    const notificationQuery = query(collection(db, 'users', user.uid, 'notifications'), orderBy('createdAt', 'desc'), limit(20));
    return onSnapshot(notificationQuery, (snapshot) => {
      setNotifications(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, (error) => console.warn('Unable to load notifications:', error));
  }, [user]);

  useEffect(() => {
    if (!authLoading && page === 'admin' && !isAdmin) setPage('home');
  }, [authLoading, page, isAdmin]);



  useEffect(() => {
    setUsers([]);
    if (!isAdmin) { setUsersLoading(false); return undefined; }
    setUsersLoading(true);
    return onSnapshot(collection(db, 'users'), (snapshot) => {
      setUsers(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      setUsersLoading(false);
    }, (error) => { console.error('Users:', error); setUsersLoading(false); setToast(friendlyError(error)); });
  }, [isAdmin]);

  useEffect(() => {
    setVehicles([]);
    if (!user) { setVehiclesLoading(false); return undefined; }
    setVehiclesLoading(true);
    const vehicleQuery = isAdmin ? collection(db, 'vehicles') : query(collection(db, 'vehicles'), where('driverId', '==', user.uid));
    return onSnapshot(vehicleQuery, (snapshot) => {
      setVehicles(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      setVehiclesLoading(false);
    }, (error) => { console.error('Vehicles:', error); setVehiclesLoading(false); setToast(friendlyError(error)); });
  }, [user, isAdmin]);

  useEffect(() => {
    setDiagnostics([]);
    if (!user) { setDiagnosticsLoading(false); return undefined; }
    setDiagnosticsLoading(true);
    const reportsQuery = isAdmin ? collection(db, 'diagnostics') : query(collection(db, 'diagnostics'), where('userId', '==', user.uid));
    return onSnapshot(reportsQuery, (snapshot) => {
      setDiagnostics(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      setDiagnosticsLoading(false);
    }, (error) => { console.error('Diagnostics:', error); setDiagnosticsLoading(false); setToast(friendlyError(error)); });
  }, [user, isAdmin]);

  useEffect(() => {
    setWorkOrders([]);
    if (!user) { setWorkOrdersLoading(false); return undefined; }
    setWorkOrdersLoading(true);
    const ordersQuery = isAdmin ? collection(db, 'workOrders') : query(collection(db, 'workOrders'), where('userId', '==', user.uid));
    return onSnapshot(ordersQuery, (snapshot) => {
      setWorkOrders(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      setWorkOrdersLoading(false);
    }, (error) => { console.error('Workshop orders:', error); setWorkOrdersLoading(false); setToast(friendlyError(error)); });
  }, [user, isAdmin]);

  useEffect(() => {
    setWorkOrderMessages([]);
    if (!user) return undefined;
    const messagesQuery = isAdmin ? query(collection(db, 'workOrderMessages'), limit(500)) : query(collection(db, 'workOrderMessages'), where('ownerId', '==', user.uid), limit(200));
    return onSnapshot(messagesQuery, (snapshot) => setWorkOrderMessages(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))), (error) => console.error('Workshop messages:', error));
  }, [user, isAdmin]);

  useEffect(() => {
    setServiceSchedules([]); setMaintenanceRecords([]);
    if (!user) return undefined;
    const vehicleIds = vehicles.map((item) => item.id);
    if (!isAdmin && !vehicleIds.length) return undefined;
    const readScoped = (name, setter) => {
      if (isAdmin) return onSnapshot(collection(db, name), (snapshot) => setter(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), (error) => console.error(`${name}:`, error));
      if (vehicleIds.length > 30) return undefined;
      return onSnapshot(query(collection(db, name), where('vehicleId', 'in', vehicleIds)), (snapshot) => setter(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), (error) => console.error(`${name}:`, error));
    };
    const unsubs = [readScoped('serviceSchedules', setServiceSchedules), readScoped('maintenanceRecords', setMaintenanceRecords)].filter(Boolean);
    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [user, isAdmin, vehicles]);

  useEffect(() => {
    setInventoryItems([]); setInventoryTransactions([]);
    if (!user || !isAdmin) return undefined;
    setInventoryLoading(true);
    const stopItems = onSnapshot(collection(db, 'inventoryItems'), (snapshot) => { setInventoryItems(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || ''))); setInventoryLoading(false); }, (error) => { console.error('Warehouse items:', error); setInventoryLoading(false); setToast(friendlyError(error)); });
    const stopTransactions = onSnapshot(query(collection(db, 'inventoryTransactions'), orderBy('createdAt', 'desc'), limit(200)), (snapshot) => setInventoryTransactions(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), (error) => { console.error('Warehouse transactions:', error); setToast(friendlyError(error)); });
    return () => { stopItems(); stopTransactions(); };
  }, [user, isAdmin]);

  useEffect(() => () => {
    if (locationWatchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(locationWatchId.current);
  }, []);

  useEffect(() => { if (!toast) return undefined; const timer = setTimeout(() => setToast(''), 3500); return () => clearTimeout(timer); }, [toast]);
  const searchSuggestions = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return [];
    const entries = [
      ...navigation.filter((item) => (!item.auth || user) && (!item.admin || isAdmin)).map((item) => ({ id: `page-${item.id}`, type: 'Sehemu', title: item.label, detail: `Fungua sehemu ya ${item.label}`, icon: item.icon, page: item.id })),
      ...vehicles.map((vehicle) => ({ id: `vehicle-${vehicle.id}`, type: 'Gari', title: vehicle.plate, detail: `${vehicle.make || ''} ${vehicle.model || ''}`.trim(), icon: 'vehicle', page: 'vehicles' })),
      ...workOrders.map((order) => ({ id: `work-${order.id}`, type: 'Workshop', title: order.issue || 'Ombi la matengenezo', detail: `${order.plate || ''} · ${order.status || 'open'}`, icon: 'workshop', page: 'workshop' })),
      ...diagnostics.map((report) => ({ id: `diagnostic-${report.id}`, type: 'Ukaguzi', title: `Ripoti ${report.plate || 'ya gari'}`, detail: `Health ${report.healthScore ?? '—'}/100 · ${report.riskLevel || ''}`, icon: 'diagnostics', page: 'diagnostics' })),
      ...(isAdmin ? users.map((account) => ({ id: `user-${account.id}`, type: 'Akaunti', title: account.name || account.email || 'Mtumiaji', detail: `${account.email || ''} · ${account.role || 'user'}`, icon: 'user', page: 'admin', adminTab: 'users' })) : []),
      ...(!user ? [{ id: 'page-login', type: 'Akaunti', title: 'Ingia au jisajili', detail: 'Fungua akaunti au ingia', icon: 'user', page: 'login' }] : []),
    ];
    return entries.filter((item) => `${item.title} ${item.detail}`.toLocaleLowerCase().includes(term))
      .sort((a, b) => Number(!a.title.toLocaleLowerCase().startsWith(term)) - Number(!b.title.toLocaleLowerCase().startsWith(term)))
      .slice(0, 8);
  }, [search, vehicles, workOrders, diagnostics, users, user, isAdmin]);

  function selectSearchSuggestion(item) {
    setSearch('');
    if (item.adminTab) setAdminTab(item.adminTab);
    setPage(item.page);
  }

  function submitSearch() {
    if (searchSuggestions.length) selectSearchSuggestion(searchSuggestions[0]);
    else { setPage('fleet'); }
  }

  async function logoutFromApp() {
    if (locationWatchId.current !== null) {
      const activeVehicle = vehicles.find((vehicle) => vehicle.id === sharingVehicleId);
      await stopGpsSharing(activeVehicle, null);
    }
    await notifyActivity('account', 'Umetoka kwenye akaunti', 'Session yako imefungwa kwenye kifaa hiki.');
    await logout();
    setToast('Umetoka kwenye akaunti.');
  }

  async function changeRole(userId, role) {
    if (!window.confirm(`Unataka kubadilisha role ya akaunti hii kuwa ${role}?`)) return;
    if (!['admin', 'driver', 'user'].includes(role)) { setToast('Role hii haijaruhusiwa.'); return; }
    try { await updateDoc(doc(db, 'users', userId), { role, updatedAt: serverTimestamp() }); setToast('Role imebadilishwa.'); await notifyActivity('account', 'Role imebadilishwa', `Role mpya ni ${role}.`); }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function saveVehicle(form) {
    const data = { plate: form.plate.trim().toUpperCase(), make: form.make.trim(), model: form.model.trim(), year: form.year ? Number(form.year) : null, driverId: form.driverId || null, vin: form.vin?.trim().toUpperCase() || '', odometerKm: form.odometerKm !== '' && form.odometerKm != null ? Number(form.odometerKm) : null, engine: form.engine?.trim() || '', transmission: form.transmission?.trim() || '', trackerImei: form.trackerImei?.trim() || '', traccarDeviceId: form.traccarDeviceId?.trim() || '', updatedAt: serverTimestamp() };
    if (form.id) await updateDoc(doc(db, 'vehicles', form.id), data);
    else await addDoc(collection(db, 'vehicles'), { ...data, location: null, speed: 0, status: 'offline', createdAt: serverTimestamp() });
    setToast('Taarifa za gari zimehifadhiwa.');
    await notifyActivity('vehicle', form.id ? 'Taarifa za gari zimesasishwa' : 'Gari jipya limesajiliwa', `${data.plate} · ${data.make} ${data.model}`);
  }

  async function saveDiagnostic(report) {
    await addDoc(collection(db, 'diagnostics'), { ...report, userId: user.uid, createdAt: serverTimestamp() });
    setToast('Ripoti ya ukaguzi imehifadhiwa.');
    await notifyActivity('diagnostic', 'Ripoti ya ukaguzi imehifadhiwa', `${report.plate} · afya ${report.healthScore}/100.`);
  }

  async function createWorkOrder(form) {
    const vehicle = vehicles.find((item) => item.id === form.vehicleId);
    await addDoc(collection(db, 'workOrders'), {
      userId: user.uid,
      email: user.email,
      vehicleId: vehicle?.id || null,
      plate: (vehicle?.plate || form.plate).trim().toUpperCase(),
      issue: form.issue.trim(),
      issueType: form.issueType,
      priority: form.priority,
      description: form.description.trim(),
      status: 'open',
      createdAt: serverTimestamp(),
    });
    setToast('Ombi la workshop limetumwa.');
    await notifyActivity('workshop', 'Ombi limetumwa', `${form.issue.trim()} · ${vehicle?.plate || form.plate}`);
  }

  async function saveServiceSchedule(form) {
    const vehicle = vehicles.find((item) => item.id === form.vehicleId);
    await addDoc(collection(db, 'serviceSchedules'), { ...form, plate: vehicle?.plate || '', active: true, updatedAt: serverTimestamp(), createdAt: serverTimestamp() });
    setToast('Ratiba ya service imehifadhiwa.');
  }

  async function recordMaintenance(form) {
    const schedule = serviceSchedules.find((item) => item.id === form.scheduleId);
    const vehicle = vehicles.find((item) => item.id === form.vehicleId);
    if (!schedule || !vehicle) throw new Error('Chagua gari na ratiba sahihi.');
    await addDoc(collection(db, 'maintenanceRecords'), { vehicleId: vehicle.id, plate: vehicle.plate, scheduleId: schedule.id, serviceType: schedule.serviceType, odometerKm: form.odometerKm, cost: form.cost, notes: form.notes.trim(), serviceDate: new Date().toISOString(), createdBy: user.uid, createdAt: serverTimestamp() });
    const nextDueKm = schedule.intervalKm ? form.odometerKm + Number(schedule.intervalKm) : null;
    const months = Number(schedule.intervalMonths || 0);
    const nextDate = months ? new Date(Date.now() + months * 30.4375 * 86400000).toISOString().slice(0, 10) : '';
    await updateDoc(doc(db, 'serviceSchedules', schedule.id), { lastDoneKm: form.odometerKm, lastDoneAt: serverTimestamp(), dueKm: nextDueKm, dueDate: nextDate, updatedAt: serverTimestamp() });
    if (vehicle.odometerKm == null || form.odometerKm > vehicle.odometerKm) await updateDoc(doc(db, 'vehicles', vehicle.id), { odometerKm: form.odometerKm, updatedAt: serverTimestamp() });
    setToast(`${schedule.serviceType} imehifadhiwa; due ijayo imesasishwa.`);
  }

  async function addInventoryItem(form) {
    const sku = form.sku.trim().toUpperCase();
    if (inventoryItems.some((item) => item.sku?.toUpperCase() === sku)) throw new Error('SKU hii tayari imesajiliwa.');
    const itemRef = doc(db, 'inventoryItems', encodeURIComponent(sku));
    await runTransaction(db, async (transaction) => {
      if ((await transaction.get(itemRef)).exists()) throw new Error('SKU hii tayari imesajiliwa.');
      transaction.set(itemRef, { sku, name: form.name.trim(), category: form.category.trim(), unit: form.unit, quantity: 0, reorderLevel: Number(form.reorderLevel || 0), bin: form.bin.trim().toUpperCase(), supplier: form.supplier.trim(), unitCost: form.unitCost === '' ? null : Number(form.unitCost), active: true, createdBy: user.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    });
    setToast(`${sku} imesajiliwa; tumia Incoming Stock kurekodi kiasi kilichofika.`);
  }

  async function receiveInventory(form) {
    const quantity = Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Kiasi cha kupokea lazima kiwe zaidi ya sifuri.');
    const itemRef = doc(db, 'inventoryItems', form.itemId);
    const transactionRef = doc(collection(db, 'inventoryTransactions'));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(itemRef);
      if (!snapshot.exists() || snapshot.data().active === false) throw new Error('Bidhaa haipo au haifanyi kazi.');
      const item = snapshot.data(); const oldQuantity = Number(item.quantity || 0); const balanceAfter = oldQuantity + quantity;
      const unitCost = form.unitCost === '' || form.unitCost == null ? Number(item.unitCost || 0) : Number(form.unitCost);
      if (!Number.isFinite(unitCost) || unitCost < 0) throw new Error('Gharama kwa unit isiwe chini ya sifuri.');
      const weightedUnitCost = balanceAfter ? ((oldQuantity * Number(item.unitCost || 0)) + (quantity * unitCost)) / balanceAfter : unitCost;
      transaction.update(itemRef, { quantity: balanceAfter, unitCost: weightedUnitCost, supplier: form.supplier.trim() || item.supplier || '', updatedAt: serverTimestamp() });
      transaction.set(transactionRef, { itemId: form.itemId, sku: item.sku, itemName: item.name, unit: item.unit, type: 'receive', quantity, delta: quantity, balanceAfter, unitCost, totalCost: quantity * unitCost, supplier: form.supplier.trim() || item.supplier || '', reference: form.reference.trim(), note: form.note.trim(), workOrderId: null, createdBy: user.uid, createdByEmail: user.email, createdAt: serverTimestamp() });
    });
    setToast('Goods receiving imerekodiwa na stock imeongezeka.');
  }

  async function issueInventory(form) {
    const quantity = Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Kiasi cha kutoa lazima kiwe zaidi ya sifuri.');
    const itemRef = doc(db, 'inventoryItems', form.itemId);
    const transactionRef = doc(collection(db, 'inventoryTransactions'));
    const linkedOrder = workOrders.find((order) => order.id === form.workOrderId);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(itemRef);
      if (!snapshot.exists() || snapshot.data().active === false) throw new Error('Bidhaa haipo au haifanyi kazi.');
      const item = snapshot.data(); const balance = Number(item.quantity || 0);
      if (quantity > balance) throw new Error(`Stock haitoshi. Salio la ${item.sku} ni ${balance} ${item.unit}.`);
      const balanceAfter = balance - quantity;
      transaction.update(itemRef, { quantity: balanceAfter, updatedAt: serverTimestamp() });
      const unitCost = Number(item.unitCost || 0);
      transaction.set(transactionRef, { itemId: form.itemId, sku: item.sku, itemName: item.name, unit: item.unit, type: 'issue', quantity, delta: -quantity, balanceAfter, unitCost, totalCost: quantity * unitCost, supplier: '', reference: form.reference.trim(), note: form.note.trim(), workOrderId: linkedOrder?.id || null, workOrderPlate: linkedOrder?.plate || '', createdBy: user.uid, createdByEmail: user.email, createdAt: serverTimestamp() });
    });
    setToast(`Stock imetolewa${linkedOrder ? ` kwa work order ${linkedOrder.plate}` : ''}.`);
  }

  async function adjustInventory(form) {
    const countedQuantity = Number(form.countedQuantity);
    if (!Number.isFinite(countedQuantity) || countedQuantity < 0) throw new Error('Hesabu halisi lazima iwe sifuri au zaidi.');
    const itemRef = doc(db, 'inventoryItems', form.itemId);
    const transactionRef = doc(collection(db, 'inventoryTransactions'));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(itemRef);
      if (!snapshot.exists()) throw new Error('Bidhaa haipatikani.');
      const item = snapshot.data(); const previous = Number(item.quantity || 0); const delta = countedQuantity - previous;
      if (delta === 0) throw new Error('Hesabu halisi inalingana na stock ya mfumo; hakuna adjustment ya kurekodi.');
      transaction.update(itemRef, { quantity: countedQuantity, updatedAt: serverTimestamp() });
      const unitCost = Number(item.unitCost || 0);
      transaction.set(transactionRef, { itemId: form.itemId, sku: item.sku, itemName: item.name, unit: item.unit, type: 'adjustment', quantity: Math.abs(delta), delta, balanceAfter: countedQuantity, unitCost, totalCost: Math.abs(delta) * unitCost, supplier: '', reference: form.reference.trim(), note: form.note.trim(), workOrderId: null, createdBy: user.uid, createdByEmail: user.email, createdAt: serverTimestamp() });
    });
    setToast('Stock count na sababu yake zimehifadhiwa.');
  }

  async function saveWorkOrderPlan(order, form) {
    const estimatedHours = form.estimatedHours === '' ? null : Number(form.estimatedHours);
    if (estimatedHours != null && (!Number.isFinite(estimatedHours) || estimatedHours < 0)) throw new Error('Estimated hours iwe sifuri au zaidi.');
    await updateDoc(doc(db, 'workOrders', order.id), { technician: form.technician.trim(), bay: form.bay.trim(), scheduledFor: form.scheduledFor || '', estimatedHours, diagnosis: form.diagnosis.trim(), updatedAt: serverTimestamp() });
    setToast(`Mpango wa kazi ${order.plate} umehifadhiwa.`);
  }

  async function sendWorkOrderMessage(order, body) {
    try {
      await addDoc(collection(db, 'workOrderMessages'), { workOrderId: order.id, ownerId: order.userId, senderId: user.uid, senderName: profile?.name || user.displayName || (isAdmin ? 'Workshop' : 'Dereva'), body: body.slice(0, 1200), createdAt: serverTimestamp() });
      setToast('Ujumbe umetumwa kwa mhusika wa ombi.');
    } catch (error) { setToast(friendlyError(error)); }
  }

  async function updateWorkOrderStatus(order, status) {
    if (!['open', 'triage', 'awaiting_parts', 'scheduled', 'in_progress', 'quality_check', 'completed', 'cancelled'].includes(status)) return;
    try { await updateDoc(doc(db, 'workOrders', order.id), { status, updatedAt: serverTimestamp() }); setToast('Hali ya ombi imesasishwa.'); await notifyActivity('workshop', 'Hali ya ombi imesasishwa', `${order.plate} · hali mpya: ${status}.`, order.userId); }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function deleteWorkOrder(order) {
    if (!window.confirm(`Una uhakika unataka kufuta ombi la ${order.plate}?`)) return;
    try { await deleteDoc(doc(db, 'workOrders', order.id)); setToast('Ombi limefutwa.'); await notifyActivity('workshop', 'Ombi limefutwa', `${order.plate} · ${order.issue}`); }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function deleteVehicle(vehicle) {
    if (!window.confirm(`Una uhakika unataka kufuta gari ${vehicle.plate}?`)) return;
    try {
      await deleteDoc(doc(db, 'vehicles', vehicle.id));
      if (sharingVehicleId === vehicle.id) {
        if (locationWatchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(locationWatchId.current);
        locationWatchId.current = null;
        setSharingVehicleId(null);
      }
      setToast('Gari limefutwa.');
      await notifyActivity('vehicle', 'Gari limefutwa', vehicle.plate);
    }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function stopGpsSharing(vehicle, message = 'Kushiriki GPS kumesimamishwa.') {
    if (locationWatchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(locationWatchId.current);
    locationWatchId.current = null;
    setSharingVehicleId(null);
    if (vehicle?.id) {
      try { await updateDoc(doc(db, 'vehicles', vehicle.id), { status: 'offline', lastUpdatedAt: serverTimestamp() }); }
      catch (error) { setToast(friendlyError(error)); return; }
    }
    if (message) setToast(message);
  }

  function startGpsSharing(vehicle) {
    if (!user) { setPage('login'); setToast('Ingia kwanza ili kushiriki GPS.'); return; }
    if (!navigator.geolocation) { setToast('Browser hii haitoi huduma ya location.'); return; }
    if (locationWatchId.current !== null) navigator.geolocation.clearWatch(locationWatchId.current);
    lastLocationWrite.current = 0;
    locationWatchId.current = navigator.geolocation.watchPosition(async (position) => {
      const now = Date.now();
      if (now - lastLocationWrite.current < 10000) return;
      lastLocationWrite.current = now;
      try {
        await updateDoc(doc(db, 'vehicles', vehicle.id), {
          location: { lat: position.coords.latitude, lng: position.coords.longitude },
          speed: Math.max(0, Math.round((position.coords.speed || 0) * 3.6)),
          status: 'online',
          lastUpdatedAt: serverTimestamp(),
        });
      } catch (error) { setToast(friendlyError(error)); stopGpsSharing(null); }
    }, (error) => {
      stopGpsSharing(vehicle, error.code === 1 ? 'Ruhusu location kwenye browser ili kushiriki GPS.' : 'Imeshindikana kupata location ya kifaa.');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    setSharingVehicleId(vehicle.id);
    setToast('GPS inaanza. Ruhusu location ikiwa browser itauliza.');
  }

  if (authLoading) return <div className="boot-screen"><span className="brand-mark">AJ</span><p>Inafungua ALIKO-JB…</p></div>;
  if (page === 'login' || page === 'register') return <AuthForm mode={page} onModeChange={setPage} onDone={(kind, account) => {
    setPage('home');
    const title = kind === 'login' ? 'Umeingia kwenye ALIKO-JB' : 'Akaunti mpya imefunguliwa';
    const message = `Akaunti: ${account?.email || 'mtumiaji'}.`;
    setToast(kind === 'login' ? 'Umeingia vizuri.' : 'Akaunti imefunguliwa vizuri.');
    notifyActivity('account', title, message, account?.uid);
  }}/>
  const activePage = (page === 'admin' || page === 'warehouse') && !isAdmin ? 'home' : page;
  const body = activePage === 'home'
    ? <HomePage setPage={setPage} user={user} isAdmin={isAdmin}/>
    : activePage === 'fleet' || activePage === 'vehicles'
      ? <FleetPage vehicles={vehicles} users={users} isAdmin={isAdmin} user={user} loading={vehiclesLoading} isMap={activePage === 'fleet'} onCreate={() => setEditingVehicle({ plate: '', make: '', model: '', year: '', driverId: '' })} onEdit={(vehicle) => setEditingVehicle({ ...vehicle })} onDelete={deleteVehicle} onShareLocation={startGpsSharing} sharingId={sharingVehicleId} onStopSharing={() => stopGpsSharing(vehicles.find((vehicle) => vehicle.id === sharingVehicleId))} setPage={setPage}/>
      : activePage === 'diagnostics'
        ? <DiagnosticsPage vehicles={vehicles} records={diagnostics} user={user} loading={diagnosticsLoading} onSave={saveDiagnostic} setPage={setPage}/>
        : activePage === 'workshop'
          ? <WorkshopPage orders={workOrders} vehicles={vehicles} user={user} isAdmin={isAdmin} loading={workOrdersLoading} messages={workOrderMessages} onMessage={sendWorkOrderMessage} onCreate={createWorkOrder} onStatus={updateWorkOrderStatus} onPlan={saveWorkOrderPlan} onDelete={deleteWorkOrder} schedules={serviceSchedules} records={maintenanceRecords} onSaveSchedule={saveServiceSchedule} onRecord={recordMaintenance} setPage={setPage}/>
          : activePage === 'warehouse'
            ? <WarehousePage user={user} isAdmin={isAdmin} items={inventoryItems} transactions={inventoryTransactions} workOrders={workOrders} loading={inventoryLoading} onAddItem={addInventoryItem} onReceive={receiveInventory} onIssue={issueInventory} onAdjust={adjustInventory}/>
            : activePage === 'admin' && isAdmin
              ? <AdminPage users={users} usersLoading={usersLoading} onRoleChange={changeRole} currentUserId={user.uid} initialTab={adminTab} setInitialTab={setAdminTab}/>
              : <ModulePage page={activePage} setPage={setPage} user={user} profile={profile} onLogout={logoutFromApp}/>;
  return <div className="app-shell"><Sidebar page={activePage} setPage={setPage} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} onLogout={logoutFromApp}/><main className="main-area"><Header page={activePage} setPage={setPage} search={search} setSearch={setSearch} onMenu={() => setMobileOpen(true)} onBack={goBack} onSearchSubmit={submitSearch} suggestions={searchSuggestions} onSelectSuggestion={selectSearchSuggestion} user={user} notifications={notifications} onReadNotification={readNotification}/><div className="page-content">{body}</div></main>{editingVehicle && <VehicleEditor initial={editingVehicle} users={users} onClose={() => setEditingVehicle(null)} onSave={saveVehicle}/>} {toast && <div className="toast" role="status">{toast}<button aria-label="Funga ujumbe" onClick={() => setToast('')}><Icon name="close" size={16}/></button></div>}</div>;
}
