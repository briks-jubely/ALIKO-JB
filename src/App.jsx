import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { deleteObject, getBlob, getDownloadURL, listAll, ref, uploadBytesResumable } from 'firebase/storage';
import Icon from './components/Icon.jsx';
import { useAuth } from './auth/AuthContext.jsx';
import { db, storage } from './lib/firebase.js';
import { efiCourse, isEfiCourse } from './data/efiCourse.js';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const navigation = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'command', label: 'Command Center', icon: 'command' },
  { id: 'academy', label: 'Academy', icon: 'academy' },
  { id: 'learning', label: 'My Learning', icon: 'learning', auth: true },
  { id: 'fleet', label: 'Fleet', icon: 'fleet' },
  { id: 'vehicles', label: 'Vehicles', icon: 'vehicle' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'diagnostics' },
  { id: 'workshop', label: 'Workshop', icon: 'workshop' },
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
const blankCourse = { title: '', category: 'Automotive Engineering', description: '', duration: '', price: 'Free', imageUrl: '', published: false };
const isFreeCourse = (course) => ['free', 'bure', '0', '0.00'].includes(String(course?.price ?? 'free').trim().toLowerCase());
const MAX_COURSE_FILE_BYTES = 50 * 1024 * 1024;
const MAX_COURSE_FILES = 15;
const courseFileTypes = {
  jpg: ['image/jpeg', 'Picha'], jpeg: ['image/jpeg', 'Picha'], png: ['image/png', 'Picha'],
  webp: ['image/webp', 'Picha'], gif: ['image/gif', 'Picha'], avif: ['image/avif', 'Picha'],
  pdf: ['application/pdf', 'PDF'], doc: ['application/msword', 'Hati'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Hati'],
  xls: ['application/vnd.ms-excel', 'Hati'], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Hati'],
  ppt: ['application/vnd.ms-powerpoint', 'Hati'], pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'Hati'],
  txt: ['text/plain', 'Maandishi'], csv: ['text/csv', 'Maandishi'], rtf: ['application/rtf', 'Hati'], epub: ['application/epub+zip', 'eBook'],
  zip: ['application/zip', 'Archive'], mp3: ['audio/mpeg', 'Sauti'], wav: ['audio/wav', 'Sauti'], ogg: ['audio/ogg', 'Sauti'],
  m4a: ['audio/mp4', 'Sauti'], mp4: ['video/mp4', 'Video'], webm: ['video/webm', 'Video'], mov: ['video/quicktime', 'Video'],
};
const courseFileAccept = Object.keys(courseFileTypes).map((extension) => `.${extension}`).join(',');

function getCourseFileType(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return courseFileTypes[extension] ? { extension, contentType: courseFileTypes[extension][0], label: courseFileTypes[extension][1] } : null;
}

function formatFileSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function uploadCourseAsset(courseId, file, onProgress, onTask) {
  const fileType = getCourseFileType(file);
  const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-120) || `file.${fileType.extension}`;
  const objectId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const objectRef = ref(storage, `courses/${courseId}/${objectId}-${safeName}`);
  const task = uploadBytesResumable(objectRef, file, { contentType: fileType.contentType, customMetadata: { originalName: file.name.slice(0, 200) } });
  onTask(task);
  return new Promise((resolve, reject) => {
    task.on('state_changed', (snapshot) => {
      onProgress(file.name, Math.floor(snapshot.bytesTransferred / snapshot.totalBytes * 100), snapshot.state);
    }, reject, () => {
      onTask(null);
      resolve({ path: objectRef.fullPath, name: file.name, category: fileType.label, contentType: fileType.contentType, size: file.size });
    });
  });
}

function friendlyError(error) {
  const messages = {
    'auth/invalid-credential': 'Email au password si sahihi.',
    'auth/email-already-in-use': 'Email hii tayari ina akaunti.',
    'auth/weak-password': 'Tumia password yenye angalau herufi 6.',
    'auth/invalid-email': 'Weka email sahihi.',
    'permission-denied': 'Huna ruhusa ya kufanya kitendo hiki.',
    'storage/unauthorized': 'Firebase Storage imekataa faili hii. Hakikisha role yako ya admin na Storage Rules zimewekwa.',
    'storage/canceled': 'Utumaji wa faili umesimamishwa.',
    'storage/quota-exceeded': 'Nafasi ya kuhifadhi Firebase imefika kikomo.',
    'storage/object-not-found': 'Faili hili halipo tena kwenye hifadhi.',
    'storage/unknown': 'Imeshindikana kuwasiliana na Firebase Storage. Angalia muunganisho na mipangilio ya CORS.',
    'storage/retry-limit-exceeded': 'Muunganisho umekatika mara nyingi. Jaribu kutuma faili tena.',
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
    <p className="muted">{isRegister ? 'Jiunge na Academy na huduma za magari.' : 'Ingia ili kuendelea na ALIKO-JB.'}</p>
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
  return <header className="topbar"><button className="icon-button back-button" aria-label="Rudi ukurasa uliopita" onClick={onBack}><Icon name="back"/></button><button className="icon-button menu-button" aria-label="Fungua menu" onClick={onMenu}><Icon name="menu"/></button><div className="breadcrumbs"><span>ALIKO-JB</span><Icon name="arrow" size={15}/><b>{titles[page] || 'Account'}</b></div><div className="search-area"><label className="searchbox"><Icon name="search" size={18}/><input aria-label="Tafuta kozi na taarifa" placeholder="Tafuta kozi, gari, sehemu…" value={search} onFocus={() => setShowSearchSuggestions(true)} onChange={(e) => { setSearch(e.target.value); setShowSearchSuggestions(true); }} onKeyDown={(e) => { if (e.key === 'Escape') setShowSearchSuggestions(false); if (e.key === 'Enter') { e.preventDefault(); onSearchSubmit(); setShowSearchSuggestions(false); } }}/></label>{showSearchSuggestions && search.trim() && <div className="search-suggestions" role="listbox" aria-label="Mapendekezo ya utafutaji">{suggestions.length ? suggestions.map((item) => <button key={item.id} className="search-suggestion" role="option" aria-selected="false" onClick={() => { onSelectSuggestion(item); setShowSearchSuggestions(false); }}><span className="suggestion-icon"><Icon name={item.icon} size={17}/></span><span><b>{item.title}</b><small>{item.detail}</small></span><small className="suggestion-type">{item.type}</small></button>) : <p className="search-no-results">Hakuna data inayolingana. Bonyeza Enter kuona matokeo ya kozi.</p>}</div>}</div><div className="top-actions"><button className="icon-button notification-button" aria-label={`Arifa ${unread ? `(${unread} mpya)` : ''}`} aria-expanded={showAlerts} onClick={() => setShowAlerts(!showAlerts)}><Icon name="bell"/>{unread > 0 && <span className="notification-count">{unread > 9 ? '9+' : unread}</span>}</button>{showAlerts && <div className="notification-popover"><div className="notification-heading"><b>Arifa zako</b><small>{unread} mpya</small></div>{notifications.length ? <div className="notification-list">{notifications.map((item) => <button key={item.id} className={`notification-item ${item.read ? '' : 'unread'}`} onClick={() => onReadNotification(item)}><span className="notification-kind"><Icon name={item.kind === 'account' ? 'user' : item.kind === 'course' || item.kind === 'learning' ? 'academy' : item.kind === 'vehicle' ? 'vehicle' : item.kind === 'diagnostic' ? 'diagnostics' : item.kind === 'workshop' ? 'workshop' : 'bell'} size={16}/></span><span><b>{item.title}</b><small>{item.message}</small>{item.createdAt?.toDate && <time>{item.createdAt.toDate().toLocaleString()}</time>}</span></button>)}</div> : <p className="muted">Bado hakuna arifa. Matukio ya akaunti na mfumo yataonekana hapa.</p>}</div>}<button className="avatar top-avatar" aria-label={user ? 'Akaunti yangu' : 'Ingia'} onClick={() => setPage(user ? 'profile' : 'login')}><Icon name="user" size={18}/></button></div></header>;
}

function PageTitle({ eyebrow = 'ALIKO-JB AUTOMOTIVE', title, description, action }) {
  return <div className="page-title"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="muted">{description}</p>}</div>{action}</div>;
}

function SignInPrompt({ setPage, title = 'Ingia ili kuendelea', description = 'Fungua akaunti yako ili taarifa na huduma binafsi zihifadhiwe kwa usalama.' }) {
  return <section className="guest-access-panel"><span className="empty-icon"><Icon name="user" size={26}/></span><div><h3>{title}</h3><p>{description}</p><small>Kozi za bure na preview vinaendelea kupatikana bila akaunti.</small></div><div className="guest-access-actions"><button className="button primary" onClick={() => setPage('login')}>Ingia</button><button className="button secondary" onClick={() => setPage('register')}>Jisajili bure</button></div></section>;
}

function HomePage({ setPage, courses, user, isAdmin }) {
  const actions = [
    ['academy', 'academy', 'Browse courses', 'Learn automotive engineering'],
    ['fleet', 'fleet', 'Fleet management', 'Vehicles, drivers and GPS'],
    ['diagnostics', 'diagnostics', 'Diagnostics', 'Inspect vehicle issues'],
    ['workshop', 'workshop', 'Workshop', 'Repairs and maintenance'],
  ];
  return <>
    <section className="welcome-panel"><div><span className="status-pill"><i/> PLATFORM ONLINE</span><h1>{user ? `Karibu, ${user.displayName || user.email?.split('@')[0]}` : 'Karibu ALIKO-JB Automotive'}</h1><p>Jifunze automotive engineering, diagnostics, fleet management na huduma za workshop sehemu moja.</p><div className="welcome-actions"><button className="button white" onClick={() => setPage('academy')}>Angalia kozi <Icon name="arrow" size={17}/></button>{!user && <button className="button ghost" onClick={() => setPage('register')}>Fungua akaunti ya bure</button>}</div></div><div className="welcome-art"><span>AJ</span><div className="orbit orbit-one"/><div className="orbit orbit-two"/></div></section>
    {!user && <SignInPrompt setPage={setPage} title="Unaendelea kama mgeni" description="Unaweza kuona kozi za bure na preview bila kusajili. Ingia au jisajili bure ukitaka kuhifadhi maendeleo au kutumia huduma binafsi."/>}
    <div className="stat-grid"><div className="stat-card"><span className="stat-icon blue"><Icon name="academy"/></span><div><b>{courses.length}</b><small>Published courses</small></div></div><div className="stat-card"><span className="stat-icon green"><Icon name="fleet"/></span><div><b>Fleet</b><small>Vehicle management</small></div></div><div className="stat-card"><span className="stat-icon orange"><Icon name="workshop"/></span><div><b>Workshop</b><small>Service operations</small></div></div><div className="stat-card"><span className="stat-icon purple"><Icon name="diagnostics"/></span><div><b>{isAdmin ? 'Admin' : user ? 'User' : 'Guest'}</b><small>Account access</small></div></div></div>
    <div className="section-heading"><div><p className="eyebrow">QUICK ACCESS</p><h2>Unataka kufanya nini?</h2></div></div>
    <div className="action-grid">{actions.map(([id, icon, title, detail]) => <button key={id} className="action-card" onClick={() => setPage(id)}><span className="action-icon"><Icon name={icon}/></span><span><b>{title}</b><small>{detail}</small></span><Icon name="arrow" size={18}/></button>)}</div>
    {isAdmin && <section className="admin-callout"><Icon name="admin"/><div><b>Admin tools ziko tayari</b><p>Dhibiti kozi na ruhusa za watumiaji.</p></div><button className="button primary" onClick={() => setPage('admin')}>Fungua Admin</button></section>}
  </>;
}

function CourseImage({ course, className = 'course-cover' }) {
  const candidate = course.imageUrl || course.files?.find((file) => file.category === 'Picha')?.path || '';
  const [image, setImage] = useState({ candidate: '', src: '' });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!candidate) { setImage({ candidate, src: '' }); return () => { active = false; }; }
    const isBrowserUrl = /^(https?:|data:|blob:)/i.test(candidate);
    const resolve = isBrowserUrl ? Promise.resolve(candidate) : getDownloadURL(ref(storage, candidate));
    resolve.then((src) => { if (active) setImage({ candidate, src }); }).catch(() => { if (active) setImage({ candidate, src: '' }); });
    return () => { active = false; };
  }, [candidate]);
  const src = image.candidate === candidate ? image.src : '';
  return <div className={className}>{src && !failed ? <img src={src} alt={`${course.title || 'Kozi'} — picha ya jalada`} loading="lazy" onError={() => setFailed(true)}/> : isEfiCourse(course) ? <img src="/courses/efi-cover.svg" alt="Mchoro wa mfumo wa EFI"/> : <span className="course-cover-fallback"><Icon name="book" size={34}/><small>ALIKO-JB</small></span>}</div>;
}

function CourseCard({ course, isAdmin, enrolled, onOpen, onEnroll, onEdit, onDelete }) {
  return <article className="course-card"><div className="course-cover-wrap"><CourseImage course={course}/><span className={`course-status ${course.published ? '' : 'draft'}`}>{course.published ? 'PUBLISHED' : 'DRAFT'}</span></div><div className="course-body"><div className="course-meta"><span>{course.category || 'Automotive Engineering'}</span><span>{course.duration || 'Self-paced'}</span></div><h3>{course.title || 'Kozi ya Automotive'}</h3><p>{course.description || (isEfiCourse(course) ? efiCourse.description : 'Maelezo ya kozi yataongezwa na msimamizi.')}</p>{Boolean(course.files?.length) && <button className="text-button file-count" onClick={onOpen}><Icon name="book" size={15}/> {course.files.length} faili za kozi</button>}<div className="course-footer"><b>{course.price || 'Free'}</b><div><button className="button small secondary" onClick={onOpen}>Maelezo</button>{isAdmin ? <><button className="icon-button" aria-label="Hariri kozi" onClick={onEdit}><Icon name="edit" size={17}/></button><button className="icon-button danger" aria-label="Futa kozi" onClick={onDelete}><Icon name="trash" size={17}/></button></> : enrolled ? <span className="enrolled-label">Umejiunga</span> : isFreeCourse(course) ? <button className="button small primary" onClick={onEnroll}>Jiunge</button> : <button className="button small secondary" disabled title="Malipo hayajaunganishwa">Malipo yanahitajika</button>}</div></div></div></article>;
}

function CourseDetail({ course, onClose, onEnroll, isAdmin, enrolled, onOpenFile, fileBusy }) {
  if (!course) return null;
  const canAccessFiles = isAdmin || isFreeCourse(course) && course.published || enrolled;
  const efi = isEfiCourse(course);
  const description = course.fullDescription || course.description || (efi ? efiCourse.description : 'Kozi hii haina maelezo bado.');
  const outcomes = course.learningOutcomes || (efi ? efiCourse.outcomes : []);
  const modules = course.modules || (efi ? efiCourse.modules : []);
  const audience = course.targetAudience || (efi ? efiCourse.audience : '');
  const prerequisites = course.prerequisites || (efi ? efiCourse.prerequisites : []);
  const assessment = efi ? efiCourse.assessment : [];
  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><section className="dialog course-dialog" role="dialog" aria-modal="true" aria-labelledby="course-dialog-title"><button className="icon-button dialog-close" aria-label="Funga maelezo" onClick={onClose}><Icon name="close"/></button><CourseImage course={course} className="course-detail-cover"/><p className="eyebrow">{course.category || 'ACADEMY COURSE'} {efi && '• KOZI KAMILI'}</p><h2 id="course-dialog-title">{course.title}</h2><p className="muted course-long-description">{description}</p><div className="detail-facts"><span><b>Muda</b>{course.duration || (efi ? 'Wiki 2–3 · takriban saa 14 za mafunzo' : 'Self-paced')}</span><span><b>Gharama</b>{course.price || 'Free'}</span><span><b>Ngazi</b>{course.level || (efi ? 'Msingi hadi kati' : 'Msingi')}</span></div>{audience && <section className="course-learning-section"><h3>Kozi hii inamlenga nani?</h3><p>{audience}</p></section>}{Boolean(prerequisites.length) && <section className="course-learning-section"><h3>Mahitaji ya awali</h3><ul>{prerequisites.map((item) => <li key={item}>{item}</li>)}</ul></section>}{Boolean(outcomes.length) && <section className="course-learning-section"><h3>Utajifunza kufanya nini</h3><ul>{outcomes.map((item) => <li key={item}>{item}</li>)}</ul></section>}{Boolean(modules.length) && <section className="course-learning-section"><h3>Mpangilio wa masomo</h3><div className="course-module-list">{modules.map((module) => <details className="course-module" key={module.title}><summary><span><b>{module.title}</b>{module.duration && <small>{module.duration}</small>}</span><Icon name="arrow" size={17}/></summary><ul>{module.lessons?.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>{module.teachingNotes?.map((note) => <p className="course-lesson-note" key={note}>{note}</p>)}{module.practice && <p><b>Zoezi:</b> {module.practice}</p>}</details>)}</div></section>}{Boolean(assessment.length) && <section className="course-learning-section"><h3>Maswali ya kujipima</h3><div className="course-module-list">{assessment.map((item, index) => <details className="course-module" key={item.question}><summary><b>{index + 1}. {item.question}</b><Icon name="arrow" size={17}/></summary><p><b>Jibu:</b> {item.answer}</p></details>)}</div></section>}{efi && <section className="course-learning-section course-capstone"><h3>Mradi na kigezo cha kukamilisha</h3><p>{efiCourse.completion}</p><p><b>Mradi wa mwisho:</b> {efiCourse.modules.at(-1).practice}</p><h3>Vyanzo vya kujisomea zaidi</h3><ul><li><a href="https://www.boschaftermarket.com/xrm/media/images/country_specific/au/service_training_3/bosch_technical_training_program_2022.pdf" target="_blank" rel="noreferrer">Bosch: Gasoline Direct Injection training overview</a></li><li><a href="https://www.boschaftermarket.com/xrm/media/images/country_specific/sg/services_and_support_6/downloads_18/lambda_sensors.pdf" target="_blank" rel="noreferrer">Bosch: Lambda sensor diagnosis guide</a></li></ul></section>}{Boolean(course.files?.length) && <section className="course-files"><h3>Faili za kozi ({course.files.length})</h3>{canAccessFiles ? course.files.map((file) => <div className="course-file-row" key={file.path}><span className="file-type"><Icon name="book" size={18}/></span><span className="file-info"><b>{file.name}</b><small>{file.category} · {formatFileSize(file.size)}</small></span><button className="button small secondary" disabled={fileBusy === file.path} onClick={() => onOpenFile(file)}>{fileBusy === file.path ? 'Inafungua…' : file.category === 'Picha' || file.category === 'PDF' || file.category === 'Sauti' || file.category === 'Video' ? 'Fungua' : 'Pakua'}</button></div>) : <p className="notice">Jiunge na kozi ili kufungua au kupakua faili zake.</p>}</section>}{!isAdmin && !enrolled && (isFreeCourse(course) ? <button className="button primary full" onClick={() => onEnroll(course)}>Jiunge na kozi</button> : <p className="notice">Kozi hii inahitaji malipo. Mfumo wa malipo bado haujaunganishwa.</p>)}</section></div>;
}

function AcademyPage({ courses, loading, error, isAdmin, user, enrolledIds, onEnroll, onEdit, onDelete, onCreate, onOpen, search }) {
  const visible = courses.filter((course) => `${course.title} ${course.category} ${course.description}`.toLowerCase().includes(search.toLowerCase()));
  const availableFreeCourse = visible.find(isFreeCourse);
  return <><PageTitle title="Academy" description="Kozi za automotive engineering, diagnostics na mifumo ya magari." action={isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Ongeza kozi</button>}/>{!user && <div className="guest-preview-note"><Icon name="academy" size={18}/><span><b>Preview ya mgeni</b><small>Kozi za bure na maelezo yake yako wazi bila usajili. Ingia bure ukitaka kuhifadhi maendeleo yako.</small></span>{availableFreeCourse && <button className="text-button" onClick={() => onEnroll(availableFreeCourse)}>Jiunge na kozi ya bure</button>}</div>}{error && <p className="notice error">{error}</p>}{loading ? <p className="empty-state">Inapakia kozi…</p> : visible.length ? <div className="course-grid">{visible.map((course) => <CourseCard key={course.id} course={course} isAdmin={isAdmin} enrolled={enrolledIds.has(course.id)} onOpen={() => onOpen(course)} onEnroll={() => onEnroll(course)} onEdit={() => onEdit(course)} onDelete={() => onDelete(course)}/>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="academy" size={28}/></span><h3>{search ? 'Hakuna kozi zilizolingana' : 'Hakuna kozi zilizochapishwa bado'}</h3><p>{isAdmin ? 'Ongeza kozi mpya na uchague kama iko tayari kuchapishwa.' : 'Kozi mpya zikichapishwa zitaonekana hapa.'}</p>{isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Ongeza kozi ya kwanza</button>}</div>}</>;
}

function CourseEditor({ initial, onClose, onSave }) {
  const [form, setForm] = useState(initial || blankCourse);
  const [newFiles, setNewFiles] = useState([]);
  const [removedPaths, setRemovedPaths] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploadStatus, setUploadStatus] = useState(null);
  const [uploadTask, setUploadTask] = useState(null);
  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const existingFiles = (form.files || []).filter((file) => !removedPaths.includes(file.path));
  function selectFiles(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    for (const file of selected) {
      if (!getCourseFileType(file)) { setError(`Faili “${file.name}” haliruhusiwi. Tumia picha, PDF, Office, maandishi, ZIP, sauti au video.`); return; }
      if (file.size > MAX_COURSE_FILE_BYTES) { setError(`Faili “${file.name}” limezidi kikomo cha MB 50.`); return; }
    }
    if (existingFiles.length + newFiles.length + selected.length > MAX_COURSE_FILES) { setError(`Kozi inaweza kuwa na hadi faili ${MAX_COURSE_FILES}.`); return; }
    setError(''); setNewFiles((current) => [...current, ...selected]);
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await onSave(form, newFiles, removedPaths, (name, progress, state) => setUploadStatus({ name, progress, state }), setUploadTask); onClose(); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { setBusy(false); setUploadStatus(null); }
  }
  return <div className="modal-backdrop"><form className="dialog course-editor" onSubmit={submit}><button type="button" className="icon-button dialog-close" aria-label="Funga" disabled={busy} onClick={onClose}><Icon name="close"/></button><p className="eyebrow">ADMIN • ACADEMY</p><h2>{initial?.id ? 'Hariri kozi' : 'Ongeza kozi'}</h2><label>Jina la kozi<input required maxLength="120" value={form.title} onChange={(e) => change('title', e.target.value)}/></label><div className="form-row"><label>Category<input value={form.category} onChange={(e) => change('category', e.target.value)}/></label><label>Muda<input placeholder="Mfano: wiki 6" value={form.duration} onChange={(e) => change('duration', e.target.value)}/></label></div><div className="form-row"><label>Gharama<input placeholder="Free au TZS 50,000" value={form.price} onChange={(e) => change('price', e.target.value)}/></label><label>Picha ya cover URL (hiari)<input type="url" placeholder="https://…" value={form.imageUrl} onChange={(e) => change('imageUrl', e.target.value)}/></label></div><label>Maelezo<textarea required rows="4" value={form.description} onChange={(e) => change('description', e.target.value)}/></label><section className="file-uploader"><div><b>Faili za kozi</b><p className="muted">Picha, PDF, Word, Excel, PowerPoint, maandishi, ZIP, sauti na video. Hadi MB 50 kila faili; faili {MAX_COURSE_FILES} kwa kozi.</p></div><label className="button secondary file-pick">Chagua faili<input type="file" multiple accept={courseFileAccept} disabled={busy} onChange={selectFiles}/></label>{Boolean(existingFiles.length || newFiles.length) && <div className="editor-file-list">{existingFiles.map((file) => <div className="course-file-row" key={file.path}><span className="file-type"><Icon name="book" size={17}/></span><span className="file-info"><b>{file.name}</b><small>{file.category} · {formatFileSize(file.size)}</small></span><button type="button" className="icon-button danger" aria-label={`Ondoa ${file.name}`} disabled={busy} onClick={() => setRemovedPaths((paths) => [...paths, file.path])}><Icon name="trash" size={16}/></button></div>)}{newFiles.map((file, index) => <div className="course-file-row" key={`${file.name}-${file.size}-${index}`}><span className="file-type"><Icon name="plus" size={17}/></span><span className="file-info"><b>{file.name}</b><small>{getCourseFileType(file).label} · {formatFileSize(file.size)} · tayari kutumwa</small></span><button type="button" className="icon-button danger" aria-label={`Ondoa ${file.name}`} disabled={busy} onClick={() => setNewFiles((files) => files.filter((_, fileIndex) => fileIndex !== index))}><Icon name="trash" size={16}/></button></div>)}</div>}{uploadStatus && <div className="upload-progress"><div><span>Inatuma {uploadStatus.name}</span><b>{uploadStatus.progress}%</b></div><progress max="100" value={uploadStatus.progress}/>{uploadTask && <div className="upload-controls"><button type="button" className="text-button" onClick={() => uploadStatus.state === 'paused' ? uploadTask.resume() : uploadTask.pause()}>{uploadStatus.state === 'paused' ? 'Endelea' : 'Sitisha kwa muda'}</button><button type="button" className="text-button danger-text" onClick={() => uploadTask.cancel()}>Ghairi utumaji</button></div>}</div>}</section><label className="check-row"><input type="checkbox" checked={Boolean(form.published)} onChange={(e) => change('published', e.target.checked)}/> Chapisha na ionekane kwa users</label>{error && <p className="notice error">{error}</p>}<div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Ghairi</button><button className="button primary" disabled={busy}>{busy ? 'Inahifadhi…' : 'Hifadhi kozi'}</button></div></form></div>;
}

function LearningPage({ enrollments, courses, loading, setPage, onOpen, user }) {
  if (!user) return <><PageTitle title="My Learning" description="Kozi na maendeleo yako binafsi."/><SignInPrompt setPage={setPage} title="Ingia kuona kozi ulizojiunga nazo" description="Mafunzo na maendeleo ni ya akaunti yako mwenyewe. Unaweza bado kusoma kozi za bure kama mgeni kupitia Academy."/></>;
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const enrolled = enrollments.map((item) => ({ ...item, course: courseById.get(item.courseId) })).filter((item) => item.course);
  return <><PageTitle title="My Learning" description="Kozi ulizojiunga nazo na mahali ulipoishia." action={<button className="button secondary" onClick={() => setPage('academy')}>Tafuta kozi</button>}/>{loading ? <p className="empty-state">Inapakia kozi zako…</p> : enrolled.length ? <div className="course-grid">{enrolled.map((item) => <article className="learning-card" key={item.id}><span className="learning-symbol"><Icon name="book" size={26}/></span><div><p className="eyebrow">KOZI YAKO</p><h3>{item.course.title}</h3><p className="muted">{item.course.category}</p></div><button className="button primary" onClick={() => onOpen(item.course)}>Endelea <Icon name="arrow" size={17}/></button></article>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="learning" size={28}/></span><h3>Bado hujajiunga na kozi</h3><p>Chagua kozi ya kuanza kujifunza.</p><button className="button primary" onClick={() => setPage('academy')}>Angalia kozi</button></div>}</>;
}

function AdminPage({ courses, users, usersLoading, onEditCourse, onDeleteCourse, onCreateCourse, onRoleChange, onSetCourseFree, onToggleCoursePublished, currentUserId, initialTab, setInitialTab }) {
  const [tab, setTab] = useState(initialTab || 'overview');
  const publishedCount = courses.filter((course) => course.published).length;
  const draftCount = courses.length - publishedCount;
  const adminCount = users.filter((account) => account.role === 'admin').length;
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  function selectTab(nextTab) { setTab(nextTab); setInitialTab(nextTab); }
  return <><PageTitle eyebrow="ADMINISTRATION" title="Usimamizi wa mfumo" description="Admin ndiye mwongozaji: simamia kozi, uchapishaji na roles za watumiaji."/><div className="admin-tabs"><button className={tab === 'overview' ? 'selected' : ''} onClick={() => selectTab('overview')}>Muhtasari</button><button className={tab === 'courses' ? 'selected' : ''} onClick={() => selectTab('courses')}>Kozi ({courses.length})</button><button className={tab === 'users' ? 'selected' : ''} onClick={() => selectTab('users')}>Watumiaji ({users.length})</button></div>{tab === 'overview' ? <><div className="admin-summary-grid"><button className="admin-summary-card" onClick={() => selectTab('courses')}><span>KOZI ZOTE</span><b>{courses.length}</b><small>{publishedCount} zimechapishwa · {draftCount} draft</small></button><button className="admin-summary-card" onClick={() => selectTab('courses')}><span>ZINAZOONEKANA</span><b>{publishedCount}</b><small>Kozi zilizochapishwa kwa watumiaji</small></button><button className="admin-summary-card" onClick={() => selectTab('users')}><span>WATUMIAJI</span><b>{users.length}</b><small>{adminCount} admin · {users.length - adminCount} akaunti nyingine</small></button></div><div className="admin-toolbar"><div><h2>Uongozi wa mfumo</h2><p className="muted">Weka kozi bure, ichapishe, au teua admin na roles nyingine.</p></div></div><div className="admin-control-grid"><button className="action-card" onClick={() => { selectTab('courses'); onCreateCourse(); }}><span className="action-icon"><Icon name="plus"/></span><span><b>Ongeza kozi</b><small>Weka maelezo na faili zake</small></span><Icon name="arrow"/></button><button className="action-card" onClick={() => selectTab('courses')}><span className="action-icon"><Icon name="academy"/></span><span><b>Dhibiti Academy</b><small>Bei, bure, draft na uchapishaji</small></span><Icon name="arrow"/></button><button className="action-card" onClick={() => selectTab('users')}><span className="action-icon"><Icon name="admin"/></span><span><b>Dhibiti watumiaji na admin</b><small>Badilisha role za akaunti zilizosajiliwa</small></span><Icon name="arrow"/></button></div><p className="notice">Watumiaji wapya hujisajili kwanza; admin anaweza kuwapa role ya User, Driver au Admin hapa.</p></> : tab === 'courses' ? <><div className="admin-toolbar"><div><h2>Kozi za Academy</h2><p className="muted">Ongeza, hariri, weka bure, chapisha au futa kozi.</p></div><button className="button primary" onClick={onCreateCourse}><Icon name="plus" size={18}/> Ongeza kozi</button></div><div className="table-wrap"><table><thead><tr><th>Kozi</th><th>Category</th><th>Gharama</th><th>Hali</th><th>Vitendo</th></tr></thead><tbody>{courses.map((course) => <tr key={course.id}><td><b>{course.title}</b></td><td>{course.category || '—'}</td><td>{course.price || 'Free'}</td><td><button className={`course-status ${course.published ? '' : 'draft'} status-toggle`} onClick={() => onToggleCoursePublished(course)}>{course.published ? 'Imechapishwa' : 'Draft'}</button></td><td className="admin-course-actions">{!isFreeCourse(course) && <button className="button small secondary" onClick={() => onSetCourseFree(course)}>Fanya bure</button>}<button className="icon-button" aria-label={`Hariri ${course.title}`} onClick={() => onEditCourse(course)}><Icon name="edit" size={17}/></button><button className="icon-button danger" aria-label={`Futa ${course.title}`} onClick={() => onDeleteCourse(course)}><Icon name="trash" size={17}/></button></td></tr>)}{!courses.length && <tr><td colSpan="5">Bado hakuna kozi.</td></tr>}</tbody></table></div></> : <><div className="admin-toolbar"><div><h2>Watumiaji na admin</h2><p className="muted">Mtu huonekana baada ya kujisajili. Badilisha role yake kwenye orodha hii.</p></div></div>{usersLoading ? <p className="empty-state">Inapakia watumiaji…</p> : <div className="table-wrap"><table><thead><tr><th>Jina</th><th>Email</th><th>Role</th></tr></thead><tbody>{users.map((account) => <tr key={account.id}><td><b>{account.name || 'User'}</b></td><td>{account.email || '—'}</td><td><select aria-label={`Role ya ${account.email}`} disabled={account.id === currentUserId} value={['admin', 'driver'].includes(account.role) ? account.role : 'user'} onChange={(e) => onRoleChange(account.id, e.target.value)}><option value="user">User</option><option value="driver">Driver</option><option value="admin">Admin</option></select></td></tr>)}</tbody></table></div>}</>}</>;
}

const markerIcon = L.divIcon({ className: 'vehicle-marker', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] });

function VehicleEditor({ initial, users, onClose, onSave }) {
  const [form, setForm] = useState(initial || { plate: '', make: '', model: '', year: '', driverId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drivers = users.filter((item) => item.role === 'driver');
  async function submit(event) { event.preventDefault(); setBusy(true); setError(''); try { await onSave(form); onClose(); } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); } }
  return <div className="modal-backdrop"><form className="dialog course-editor" onSubmit={submit}><button type="button" className="icon-button dialog-close" aria-label="Funga" onClick={onClose}><Icon name="close"/></button><p className="eyebrow">ADMIN • FLEET</p><h2>{initial?.id ? 'Hariri gari' : 'Sajili gari'}</h2><div className="form-row"><label>Namba ya usajili<input required maxLength="20" value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}/></label><label>Mtengenezaji<input required value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })}/></label></div><div className="form-row"><label>Model<input required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}/></label><label>Mwaka<input type="number" min="1950" max="2100" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}/></label></div><label>Driver assigned<select value={form.driverId || ''} onChange={(e) => setForm({ ...form, driverId: e.target.value })}><option value="">Hakuna driver</option>{drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name || driver.email}</option>)}</select>{!drivers.length && <small className="muted">Weka role ya Driver kwenye sehemu ya Watumiaji kwanza.</small>}</label>{error && <p className="notice error">{error}</p>}<div className="dialog-actions"><button type="button" className="button secondary" onClick={onClose}>Ghairi</button><button className="button primary" disabled={busy}>{busy ? 'Inahifadhi…' : 'Hifadhi gari'}</button></div></form></div>;
}

function FleetPage({ vehicles, users, isAdmin, user, loading, isMap, onCreate, onEdit, onDelete, onShareLocation, sharingId, onStopSharing, setPage }) {
  const located = vehicles.filter((vehicle) => Number.isFinite(vehicle.location?.lat) && Number.isFinite(vehicle.location?.lng));
  const center = located.length ? [located[0].location.lat, located[0].location.lng] : [-6.7924, 39.2083];
  const assigned = (vehicle) => vehicle.driverId === user?.uid;
  return <><PageTitle title={isMap ? 'Fleet Management' : 'Vehicles'} description={isMap ? 'Magari yaliyosajiliwa na GPS location zinazotumwa na driver.' : 'Rekodi za magari na driver assignments.'} action={isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Sajili gari</button>}/>
    {!user ? <SignInPrompt setPage={setPage} title="Ingia ili kufungua Fleet" description="Taarifa za magari na GPS ni za akaunti yenye ruhusa. Unaweza kuvinjari kozi na preview kama mgeni."/> : <>{isMap && <section className="fleet-map"><MapContainer center={center} zoom={located.length ? 11 : 6} scrollWheelZoom className="map-view"><TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>{located.map((vehicle) => <Marker key={vehicle.id} position={[vehicle.location.lat, vehicle.location.lng]} icon={markerIcon}><Popup><b>{vehicle.plate}</b><br/>{vehicle.make} {vehicle.model}<br/>Speed: {vehicle.speed || 0} km/h</Popup></Marker>)}</MapContainer>{!located.length && <div className="map-empty">Hakuna location ya GPS iliyotumwa bado.</div>}</section>}{loading ? <p className="empty-state">Inapakia magari…</p> : !vehicles.length ? <div className="empty-state"><span className="empty-icon"><Icon name="fleet" size={28}/></span><h3>{isAdmin ? 'Bado hakuna magari' : 'Hakuna gari lililopangiwa akaunti yako'}</h3><p>{isAdmin ? 'Sajili gari na umchague driver ili aanze kutuma GPS.' : 'Admin akikipangia gari akaunti yako, litaonekana hapa.'}</p>{isAdmin && <button className="button primary" onClick={onCreate}><Icon name="plus" size={18}/> Sajili gari</button>}</div> : <div className="vehicle-grid">{vehicles.map((vehicle) => <article className="vehicle-card" key={vehicle.id}><div className="vehicle-card-head"><span className="stat-icon blue"><Icon name="vehicle"/></span><span className={`vehicle-state ${vehicle.status === 'online' ? 'online' : ''}`}>{vehicle.status === 'online' ? 'GPS LIVE' : 'OFFLINE'}</span></div><h3>{vehicle.plate}</h3><p className="muted">{vehicle.make} {vehicle.model}{vehicle.year ? ` • ${vehicle.year}` : ''}</p><div className="vehicle-facts"><span><small>DRIVER</small><b>{users.find((item) => item.id === vehicle.driverId)?.name || users.find((item) => item.id === vehicle.driverId)?.email || (assigned(vehicle) ? profileName(user) : 'Hajapangiwa')}</b></span><span><small>SPEED</small><b>{vehicle.speed || 0} km/h</b></span><span><small>LAST GPS</small><b>{vehicle.lastUpdatedAt?.toDate ? vehicle.lastUpdatedAt.toDate().toLocaleString() : 'Bado'}</b></span></div><div className="vehicle-actions">{assigned(vehicle) && (sharingId === vehicle.id ? <button className="button secondary" onClick={onStopSharing}>Simamisha GPS</button> : <button className="button primary" onClick={() => onShareLocation(vehicle)}>Anza kushiriki GPS</button>)}{isAdmin && <><button className="icon-button" aria-label={`Hariri ${vehicle.plate}`} onClick={() => onEdit(vehicle)}><Icon name="edit" size={17}/></button><button className="icon-button danger" aria-label={`Futa ${vehicle.plate}`} onClick={() => onDelete(vehicle)}><Icon name="trash" size={17}/></button></>}</div></article>)}</div>}</>}
  </>;
}

function profileName(user) { return user?.displayName || user?.email || 'Driver'; }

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

function WorkshopPage({ orders, vehicles, user, isAdmin, loading, onCreate, onStatus, onDelete, setPage }) {
  const [form, setForm] = useState({ vehicleId: '', plate: '', issue: '', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) { event.preventDefault(); setBusy(true); setError(''); try { await onCreate(form); setForm({ vehicleId: '', plate: '', issue: '', description: '' }); } catch (cause) { setError(friendlyError(cause)); } finally { setBusy(false); } }
  if (!user) return <><PageTitle title="Workshop" description="Tuma ombi la huduma au fuatilia repair order."/><SignInPrompt setPage={setPage} title="Ingia kuomba huduma na kufuatilia" description="Ombi la workshop na taarifa za matengenezo zinahusishwa na akaunti yako mwenyewe."/></>;
  return <><PageTitle title="Workshop" description={isAdmin ? 'Dhibiti maombi ya matengenezo na hali yake.' : 'Tuma ombi la matengenezo na fuatilia maendeleo.'}/><form className="workshop-form" onSubmit={submit}><h2>Omba huduma ya workshop</h2><div className="form-row"><label>Gari<select value={form.vehicleId} onChange={(e) => { const vehicle = vehicles.find((item) => item.id === e.target.value); setForm({ ...form, vehicleId: e.target.value, plate: vehicle?.plate || form.plate }); }}><option value="">Nyingine / andika plate</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plate} • {vehicle.make} {vehicle.model}</option>)}</select></label>{!form.vehicleId && <label>Namba ya usajili<input required value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}/></label>}<label>Aina ya tatizo<input required maxLength="100" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })}/></label></div><label>Maelezo<textarea required rows="3" maxLength="1200" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></label>{error && <p className="notice error">{error}</p>}<button className="button primary" disabled={busy}>{busy ? 'Inatuma…' : 'Tuma ombi'}</button></form><div className="section-heading"><h2>{isAdmin ? 'Maombi yote' : 'Maombi yangu'}</h2></div>{loading ? <p className="empty-state">Inapakia maombi…</p> : orders.length ? <div className="workorder-list">{orders.map((order) => <article className="workorder-card" key={order.id}><div><span className={`course-status ${order.status === 'completed' ? '' : 'draft'}`}>{order.status || 'open'}</span><h3>{order.issue}</h3><p className="muted">{order.plate} • {order.description}</p><small>{order.email || ''}{order.createdAt?.toDate ? ` • ${order.createdAt.toDate().toLocaleString()}` : ''}</small></div>{isAdmin && <div className="workorder-actions"><select aria-label={`Hali ya ${order.issue}`} value={order.status || 'open'} onChange={(e) => onStatus(order.id, e.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select><button className="icon-button danger" aria-label="Futa ombi" onClick={() => onDelete(order)}><Icon name="trash" size={17}/></button></div>}</article>)}</div> : <div className="empty-state"><h3>Bado hakuna maombi</h3><p>Maombi mapya ya workshop yataonekana hapa.</p></div>}</>;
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
    command: [['academy', 'Fungua Academy', 'academy'], ['fleet', 'Fungua Fleet', 'fleet'], ['diagnostics', 'Diagnostics', 'diagnostics'], ['workshop', 'Workshop', 'workshop']],
    fleet: [['vehicle', 'Orodha ya magari', 'vehicles'], ['diagnostics', 'Fungua Diagnostics', 'diagnostics']],
    vehicles: [['fleet', 'Rudi Fleet', 'fleet'], ['workshop', 'Kazi za Workshop', 'workshop']],
    diagnostics: [['vehicle', 'Chagua gari', 'vehicles'], ['fleet', 'Fungua Fleet', 'fleet']],
    workshop: [['vehicle', 'Angalia magari', 'vehicles'], ['academy', 'Rasilimali za Academy', 'academy']],
  };
  return <><PageTitle title={title} description={description}/>{page === 'profile' && user ? <section className="module-panel profile-summary"><span className="module-icon"><Icon name="user" size={30}/></span><h2>{profile?.name || user.displayName || 'ALIKO-JB User'}</h2><p>{user.email}</p><span className="status-pill">{profile?.role === 'admin' ? 'ADMINISTRATOR' : 'USER ACCOUNT'}</span><button className="button secondary" onClick={onLogout}>Toka kwenye akaunti</button></section> : page === 'profile' ? <section className="module-panel"><span className="module-icon"><Icon name="user" size={30}/></span><h2>Ingia kwenye akaunti</h2><p>Ingia au fungua akaunti ili kuona kozi zako na huduma za user.</p><button className="button primary" onClick={() => setPage('login')}>Ingia</button></section> : <><section className="module-panel"><span className="module-icon"><Icon name={icon} size={30}/></span><h2>{page === 'assistant' ? 'Msaidizi wa ALIKO-JB' : title}</h2><p>{page === 'assistant' ? 'Muunganisho wa AI unahitaji huduma ya backend na API key salama. Hapa hatuonyeshi majibu ya kubuni.' : page === 'fleet' || page === 'vehicles' ? 'Ramani na taarifa za magari zinahitaji data ya GPS kutoka kwenye kifaa au mfumo wa backend. Sehemu hii haitaonyesha location ya kubuni.' : page === 'diagnostics' ? 'Huduma ya diagnostics itahitaji backend inayopatikana na data ya gari; endpoint ya sasa inahitaji kurekebishwa kwanza.' : page === 'workshop' ? 'Rekodi za repair orders na matengenezo zitaunganishwa baada ya kuweka data model na ruhusa zake.' : 'Tumia njia za mkato hapa kufungua sehemu kuu za mfumo.'}</p>{page === 'assistant' && <button className="button secondary" disabled title="Inahitaji kuunganishwa na AI backend">AI integration inahitajika</button>}</section>{moduleActions[page] && <div className="module-actions">{moduleActions[page].map(([iconName, label, target]) => <button className="action-card" key={target} onClick={() => setPage(target)}><span className="action-icon"><Icon name={iconName}/></span><b>{label}</b><Icon name="arrow" size={18}/></button>)}</div>}</>}</>;
}

export default function App() {
  const { user, profile, loading: authLoading, isAdmin, logout } = useAuth();
  const [page, setPageState] = useState(pageFromLocation);
  const [search, setSearch] = useState('');
  const [adminTab, setAdminTab] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [courses, setCourses] = useState([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState('');
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState([]);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [workOrders, setWorkOrders] = useState([]);
  const [workOrdersLoading, setWorkOrdersLoading] = useState(false);
  const [enrollments, setEnrollments] = useState([]);
  const [enrollmentsLoading, setEnrollmentsLoading] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [detailCourse, setDetailCourse] = useState(null);
  const [toast, setToast] = useState('');
  const [fileBusy, setFileBusy] = useState(null);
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
    if (detailCourse) { setDetailCourse(null); return; }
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
      if (target !== pageRef.current) setDetailCourse(null);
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
    setCourses([]);
    setCoursesLoading(true);
    const courseQuery = isAdmin ? collection(db, 'courses') : query(collection(db, 'courses'), where('published', '==', true));
    return onSnapshot(courseQuery, (snapshot) => {
      setCourses(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      setCoursesError(''); setCoursesLoading(false);
    }, (error) => { console.error('Courses:', error); setCoursesError(friendlyError(error)); setCoursesLoading(false); });
  }, [isAdmin]);

  useEffect(() => {
    setEnrollments([]);
    if (!user) { setEnrollmentsLoading(false); return undefined; }
    setEnrollmentsLoading(true);
    return onSnapshot(query(collection(db, 'enrollments'), where('userId', '==', user.uid)), (snapshot) => {
      setEnrollments(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      setEnrollmentsLoading(false);
    }, (error) => { console.error('Enrollments:', error); setEnrollmentsLoading(false); });
  }, [user]);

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

  useEffect(() => () => {
    if (locationWatchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(locationWatchId.current);
  }, []);

  useEffect(() => { if (!toast) return undefined; const timer = setTimeout(() => setToast(''), 3500); return () => clearTimeout(timer); }, [toast]);
  const enrolledIds = useMemo(() => new Set(enrollments.map((item) => item.courseId)), [enrollments]);
  const searchSuggestions = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return [];
    const entries = [
      ...navigation.filter((item) => (!item.auth || user) && (!item.admin || isAdmin)).map((item) => ({ id: `page-${item.id}`, type: 'Sehemu', title: item.label, detail: `Fungua sehemu ya ${item.label}`, icon: item.icon, page: item.id })),
      ...courses.map((course) => ({ id: `course-${course.id}`, type: 'Kozi', title: course.title || 'Kozi', detail: `${course.category || 'Academy'} · ${course.published ? 'Imechapishwa' : 'Draft'}`, icon: 'academy', course })),
      ...vehicles.map((vehicle) => ({ id: `vehicle-${vehicle.id}`, type: 'Gari', title: vehicle.plate, detail: `${vehicle.make || ''} ${vehicle.model || ''}`.trim(), icon: 'vehicle', page: 'vehicles' })),
      ...workOrders.map((order) => ({ id: `work-${order.id}`, type: 'Workshop', title: order.issue || 'Ombi la matengenezo', detail: `${order.plate || ''} · ${order.status || 'open'}`, icon: 'workshop', page: 'workshop' })),
      ...diagnostics.map((report) => ({ id: `diagnostic-${report.id}`, type: 'Ukaguzi', title: `Ripoti ${report.plate || 'ya gari'}`, detail: `Health ${report.healthScore ?? '—'}/100 · ${report.riskLevel || ''}`, icon: 'diagnostics', page: 'diagnostics' })),
      ...(isAdmin ? users.map((account) => ({ id: `user-${account.id}`, type: 'Akaunti', title: account.name || account.email || 'Mtumiaji', detail: `${account.email || ''} · ${account.role || 'user'}`, icon: 'user', page: 'admin', adminTab: 'users' })) : []),
      ...(!user ? [{ id: 'page-login', type: 'Akaunti', title: 'Ingia au jisajili', detail: 'Fungua akaunti au ingia', icon: 'user', page: 'login' }] : []),
    ];
    return entries.filter((item) => `${item.title} ${item.detail}`.toLocaleLowerCase().includes(term))
      .sort((a, b) => Number(!a.title.toLocaleLowerCase().startsWith(term)) - Number(!b.title.toLocaleLowerCase().startsWith(term)))
      .slice(0, 8);
  }, [search, courses, vehicles, workOrders, diagnostics, users, user, isAdmin]);

  function selectSearchSuggestion(item) {
    setSearch('');
    if (item.course) {
      setPage('academy');
      setDetailCourse(item.course);
      return;
    }
    if (item.adminTab) setAdminTab(item.adminTab);
    setPage(item.page);
  }

  function submitSearch() {
    if (searchSuggestions.length) selectSearchSuggestion(searchSuggestions[0]);
    else { setPage('academy'); }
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

  async function saveCourse(form, newFiles, removedPaths, onProgress, onTask) {
    const data = { title: form.title.trim(), category: form.category.trim(), description: form.description.trim(), duration: form.duration.trim(), price: form.price.trim() || 'Free', imageUrl: form.imageUrl.trim(), published: Boolean(form.published), updatedAt: serverTimestamp() };
    let courseId = form.id;
    let createdHere = false;
    const uploadedFiles = [];
    let savedFiles = [];
    try {
      if (!courseId) {
        const draft = await addDoc(collection(db, 'courses'), { ...data, published: false, files: [], createdAt: serverTimestamp(), createdBy: user.uid });
        courseId = draft.id;
        createdHere = true;
      }
      for (const file of newFiles) {
        const uploaded = await uploadCourseAsset(courseId, file, onProgress, onTask);
        uploadedFiles.push(uploaded);
      }
      const keptFiles = (form.files || []).filter((file) => !removedPaths.includes(file.path));
      savedFiles = [...keptFiles, ...uploadedFiles];
      await updateDoc(doc(db, 'courses', courseId), { ...data, files: savedFiles, updatedAt: serverTimestamp() });
    } catch (error) {
      await Promise.allSettled(uploadedFiles.map((file) => deleteObject(ref(storage, file.path))));
      if (createdHere && courseId) await deleteDoc(doc(db, 'courses', courseId)).catch(() => {});
      throw error;
    } finally { onTask(null); }

    const deletionResults = await Promise.allSettled(removedPaths.map((path) => deleteObject(ref(storage, path))));
    const failedDeletes = deletionResults.filter((result) => result.status === 'rejected').length;
    const message = failedDeletes ? `Kozi imehifadhiwa; faili ${failedDeletes} za zamani hazikuweza kuondolewa.` : 'Kozi na faili zake zimehifadhiwa.';
    setToast(message);
    await notifyActivity('course', 'Kozi imehifadhiwa', `${form.title.trim()} — ${savedFiles.length} faili.`);
  }

  async function setCourseFree(course) {
    if (isFreeCourse(course)) return;
    if (!window.confirm(`Weka kozi “${course.title}” iwe bure kwa watumiaji?`)) return;
    try {
      await updateDoc(doc(db, 'courses', course.id), { price: 'Free', updatedAt: serverTimestamp() });
      setToast('Kozi sasa ni bure.');
      await notifyActivity('course', 'Kozi imewekwa bure', course.title);
    } catch (error) { setToast(friendlyError(error)); }
  }

  async function toggleCoursePublished(course) {
    const publish = !course.published;
    if (publish && (!course.title?.trim() || !course.description?.trim())) {
      setToast('Jaza jina na maelezo ya kozi kabla ya kuichapisha.');
      return;
    }
    if (!window.confirm(publish ? `Chapisha “${course.title}” ili ionekane kwa watumiaji?` : `Ficha “${course.title}” kutoka Academy ya watumiaji?`)) return;
    try {
      await updateDoc(doc(db, 'courses', course.id), { published: publish, updatedAt: serverTimestamp() });
      setToast(publish ? 'Kozi imechapishwa.' : 'Kozi imefichwa kwa watumiaji.');
      await notifyActivity('course', publish ? 'Kozi imechapishwa' : 'Kozi imefichwa', course.title);
    } catch (error) { setToast(friendlyError(error)); }
  }

  async function deleteCourse(course) {
    if (!window.confirm(`Una uhakika unataka kufuta kozi “${course.title}”?`)) return;
    try {
      const listing = await listAll(ref(storage, `courses/${course.id}`));
      const outcomes = await Promise.allSettled(listing.items.map((item) => deleteObject(item)));
      if (outcomes.some((outcome) => outcome.status === 'rejected')) throw new Error('Baadhi ya faili hazikuweza kufutwa. Kozi imeachwa ili ujaribu tena.');
      await deleteDoc(doc(db, 'courses', course.id));
      setToast('Kozi na faili zake zimefutwa.');
      await notifyActivity('course', 'Kozi imefutwa', course.title);
    }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function openCourseFile(file) {
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setToast('Ruhusu tab mpya kwenye browser ili kufungua faili.'); return; }
    popup.opener = null;
    setFileBusy(file.path);
    try {
      const blob = await getBlob(ref(storage, file.path), MAX_COURSE_FILE_BYTES);
      const objectUrl = URL.createObjectURL(blob);
      if (['Hati', 'Maandishi', 'Archive', 'eBook'].includes(file.category)) {
        popup.close();
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = file.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } else popup.location.href = objectUrl;
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5 * 60 * 1000);
    } catch (error) {
      popup.close();
      setToast(friendlyError(error));
    } finally { setFileBusy(null); }
  }

  async function enroll(course) {
    if (!user) { setDetailCourse(null); setPage('login'); setToast('Ingia kwanza ili kujiunga na kozi.'); return; }
    if (enrolledIds.has(course.id)) { setToast('Tayari umejiunga na kozi hii.'); return; }
    try { await setDoc(doc(db, 'enrollments', `${user.uid}_${course.id}`), { userId: user.uid, courseId: course.id, progress: 0, enrolledAt: serverTimestamp() }); setToast('Umejiunga na kozi.'); await notifyActivity('learning', 'Umejiunga na kozi', course.title); }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function changeRole(userId, role) {
    if (!window.confirm(`Unataka kubadilisha role ya akaunti hii kuwa ${role}?`)) return;
    if (!['admin', 'driver', 'user'].includes(role)) { setToast('Role hii haijaruhusiwa.'); return; }
    try { await updateDoc(doc(db, 'users', userId), { role, updatedAt: serverTimestamp() }); setToast('Role imebadilishwa.'); await notifyActivity('account', 'Role imebadilishwa', `Role mpya ni ${role}.`); }
    catch (error) { setToast(friendlyError(error)); }
  }

  async function saveVehicle(form) {
    const data = { plate: form.plate.trim().toUpperCase(), make: form.make.trim(), model: form.model.trim(), year: form.year ? Number(form.year) : null, driverId: form.driverId || null, updatedAt: serverTimestamp() };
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
      description: form.description.trim(),
      status: 'open',
      createdAt: serverTimestamp(),
    });
    setToast('Ombi la workshop limetumwa.');
    await notifyActivity('workshop', 'Ombi limetumwa', `${form.issue.trim()} · ${vehicle?.plate || form.plate}`);
  }

  async function updateWorkOrderStatus(orderId, status) {
    if (!['open', 'in_progress', 'completed', 'cancelled'].includes(status)) return;
    try { await updateDoc(doc(db, 'workOrders', orderId), { status, updatedAt: serverTimestamp() }); setToast('Hali ya ombi imesasishwa.'); await notifyActivity('workshop', 'Hali ya ombi imesasishwa', `Hali mpya: ${status}.`); }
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
  const activePage = page === 'admin' && !isAdmin ? 'home' : page;
  const body = activePage === 'home'
    ? <HomePage setPage={setPage} courses={courses.filter((item) => item.published)} user={user} isAdmin={isAdmin}/>
    : activePage === 'academy'
      ? <AcademyPage courses={courses} loading={coursesLoading} error={coursesError} isAdmin={isAdmin} user={user} enrolledIds={enrolledIds} onEnroll={enroll} onCreate={() => setEditingCourse({ ...blankCourse })} onEdit={(course) => setEditingCourse({ ...course })} onDelete={deleteCourse} onOpen={setDetailCourse} search={search}/>
      : activePage === 'learning'
        ? <LearningPage enrollments={enrollments} courses={courses} loading={enrollmentsLoading} setPage={setPage} onOpen={setDetailCourse} user={user}/>
        : activePage === 'fleet' || activePage === 'vehicles'
          ? <FleetPage vehicles={vehicles} users={users} isAdmin={isAdmin} user={user} loading={vehiclesLoading} isMap={activePage === 'fleet'} onCreate={() => setEditingVehicle({ plate: '', make: '', model: '', year: '', driverId: '' })} onEdit={(vehicle) => setEditingVehicle({ ...vehicle })} onDelete={deleteVehicle} onShareLocation={startGpsSharing} sharingId={sharingVehicleId} onStopSharing={() => stopGpsSharing(vehicles.find((vehicle) => vehicle.id === sharingVehicleId))} setPage={setPage}/>
          : activePage === 'diagnostics'
            ? <DiagnosticsPage vehicles={vehicles} records={diagnostics} user={user} loading={diagnosticsLoading} onSave={saveDiagnostic} setPage={setPage}/>
            : activePage === 'workshop'
              ? <WorkshopPage orders={workOrders} vehicles={vehicles} user={user} isAdmin={isAdmin} loading={workOrdersLoading} onCreate={createWorkOrder} onStatus={updateWorkOrderStatus} onDelete={deleteWorkOrder} setPage={setPage}/>
          : activePage === 'admin' && isAdmin
          ? <AdminPage courses={courses} users={users} usersLoading={usersLoading} onCreateCourse={() => setEditingCourse({ ...blankCourse })} onEditCourse={(course) => setEditingCourse({ ...course })} onDeleteCourse={deleteCourse} onRoleChange={changeRole} onSetCourseFree={setCourseFree} onToggleCoursePublished={toggleCoursePublished} currentUserId={user.uid} initialTab={adminTab} setInitialTab={setAdminTab}/>
          : <ModulePage page={activePage} setPage={setPage} user={user} profile={profile} onLogout={logoutFromApp}/>;

  return <div className="app-shell"><Sidebar page={activePage} setPage={setPage} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} onLogout={logoutFromApp}/><main className="main-area"><Header page={activePage} setPage={setPage} search={search} setSearch={setSearch} onMenu={() => setMobileOpen(true)} onBack={goBack} onSearchSubmit={submitSearch} suggestions={searchSuggestions} onSelectSuggestion={selectSearchSuggestion} user={user} notifications={notifications} onReadNotification={readNotification}/><div className="page-content">{body}</div></main>{editingVehicle && <VehicleEditor initial={editingVehicle} users={users} onClose={() => setEditingVehicle(null)} onSave={saveVehicle}/>} {editingCourse && <CourseEditor initial={editingCourse} onClose={() => setEditingCourse(null)} onSave={saveCourse}/>}<CourseDetail course={detailCourse} onClose={() => setDetailCourse(null)} onEnroll={() => enroll(detailCourse)} isAdmin={isAdmin} enrolled={detailCourse && enrolledIds.has(detailCourse.id)} onOpenFile={openCourseFile} fileBusy={fileBusy}/>{toast && <div className="toast" role="status">{toast}<button aria-label="Funga ujumbe" onClick={() => setToast('')}><Icon name="close" size={16}/></button></div>}</div>;
}
