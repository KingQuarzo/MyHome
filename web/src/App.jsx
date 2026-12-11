import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, Building2, CalendarDays, Check, ChevronDown, CircleDollarSign,
  ClipboardList, DoorOpen, FilePlus2, Home, LogOut, Menu, MessageSquareText, Plus, Search,
  ShieldCheck, Users, Waves, X
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || '/api';
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const money = (value) => new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', maximumFractionDigits: 0
}).format(Number(value || 0));
const shortDate = (value) => {
  if (!value) return '—';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};
const roleName = { admin: 'Administrador', accountant: 'Contabilidad', resident: 'Residente', guard: 'Seguridad' };
const statusName = {
  active: 'Activo', blocked: 'Bloqueado', archived: 'Archivado',
  open: 'Abierto', in_progress: 'En gestión', resolved: 'Resuelto', closed: 'Cerrado',
  pending: 'Pendiente', paid: 'Pagada', cancelled: 'Cancelada',
  available: 'Disponible', assigned: 'Asignado', occupied: 'Ocupado', maintenance: 'Mantenimiento'
};

async function request(path, token, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la solicitud.');
  return result;
}

function App() {
  const [session, setSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('myhome-session')); } catch { return null; }
  });
  const [page, setPage] = useState('overview');
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingResident, setEditingResident] = useState(null);

  const role = session?.user?.role;
  const isAdmin = role === 'admin';
  const canManage = isAdmin || role === 'accountant';
  const load = useCallback(async () => {
    if (!session?.token) return;
    setLoading(true);
    setError('');
    try {
      const endpoints = [['dashboard', '/dashboard'], ['amenities', '/amenities'], ['parking', '/parking']];
      if (role !== 'guard') {
        endpoints.push(['transactions', '/transactions'], ['pqrs', '/pqrs'], ['fines', '/fines']);
      }
      if (role === 'admin' || role === 'accountant' || role === 'resident') {
        endpoints.push(['units', '/units'], ['buildings', '/buildings']);
      }
      if (role === 'admin') endpoints.push(['staff', '/staff']);
      if (role !== 'guard') endpoints.push(['residents', '/residents']);
      const result = await Promise.all(endpoints.map(async ([key, path]) => [key, await request(path, session.token)]));
      setData(Object.fromEntries(result.map(([key, value]) => [key, value?.[key] ?? value])));
    } catch (issue) {
      setError(issue.message);
      if (issue.message.includes('sesión')) logout();
    } finally {
      setLoading(false);
    }
  }, [session?.token, role]);

  useEffect(() => { load(); }, [load]);

  function login(result) {
    sessionStorage.setItem('myhome-session', JSON.stringify(result));
    setSession(result);
    setPage('overview');
  }

  function logout() {
    sessionStorage.removeItem('myhome-session');
    setSession(null);
    setData({});
  }

  async function submit(path, method, values) {
    setError('');
    try {
      await request(path, session.token, { method, body: JSON.stringify(values) });
      setFormOpen(false);
      await load();
      return true;
    } catch (issue) {
      setError(issue.message);
      return false;
    }
  }

  async function update(path, values) {
    await submit(path, 'PATCH', values);
  }

  const navigation = useMemo(() => {
    const items = [
      { id: 'overview', label: 'Resumen', icon: Home },
      ...(role === 'guard' ? [
        { id: 'amenities', label: 'Zonas comunes', icon: Waves },
        { id: 'parking', label: 'Parqueaderos', icon: DoorOpen }
      ] : [
      ...(role !== 'guard' ? [{ id: 'residents', label: role === 'resident' ? 'Mi perfil' : 'Residentes', icon: Users }] : []),
      ...(isAdmin ? [{ id: 'staff', label: 'Usuarios y roles', icon: ShieldCheck }] : []),
      { id: 'finances', label: 'Finanzas', icon: CircleDollarSign },
      { id: 'pqrs', label: 'PQRS', icon: MessageSquareText },
      { id: 'fines', label: 'Multas', icon: ClipboardList },
      { id: 'amenities', label: 'Zonas comunes', icon: Waves },
      { id: 'parking', label: 'Parqueaderos', icon: DoorOpen },
      ...(isAdmin ? [{ id: 'units', label: 'Edificios y unidades', icon: Building2 }] : [])
      ])
    ];
    return items;
  }, [role, isAdmin]);

  if (!session) return <Login onLogin={login} />;

  const title = navigation.find((item) => item.id === page)?.label || 'Resumen';
  const filteredResidents = (data.residents || []).filter((person) =>
    `${person.first_name} ${person.last_name} ${person.email} ${person.unit || ''} ${person.building || ''}`
      .toLowerCase().includes(searchText.toLowerCase()));

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Home size={21} /></div><div><b>myhome</b><span>GESTIÓN RESIDENCIAL</span></div></div>
        <div className="community-chip"><div className="community-avatar"><Building2 size={17} /></div><div><b>Mi unidad residencial</b><span>Portal de administración</span></div><ChevronDown size={15} /></div>
        <p className="menu-label">MENÚ PRINCIPAL</p>
        <nav className="nav-list">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? 'selected' : ''}`}
              onClick={() => { setPage(id); setFormOpen(false); setMenuOpen(false); setError(''); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === 'pqrs' && Number(data.dashboard?.pqrs?.open) > 0 && <span className="nav-count">{data.dashboard.pqrs.open}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="security-note"><ShieldCheck size={18} /><div><b>Portal seguro</b><span>Acceso protegido</span></div></div>
          <button className="profile-card" onClick={logout}>
            <div className="user-avatar">{session.user.name?.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div>
            <div className="profile-copy"><b>{session.user.name}</b><span>{roleName[role] || role}</span></div>
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Abrir menú" onClick={() => setMenuOpen(!menuOpen)}><Menu size={21} /></button>
          <div className="crumb"><span>Mi unidad residencial</span><b>/</b><strong>{title}</strong></div>
          <div className="topbar-right"><span className="date-label"><CalendarDays size={16} />{new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date())}</span>
            <div className="top-avatar">{session.user.name?.[0]?.toUpperCase()}</div></div>
        </header>

        <section className="page-content">
          {error && <div className="alert"><span>{error}</span><button aria-label="Cerrar" onClick={() => setError('')}><X size={17} /></button></div>}
          {loading && <div className="loading-line" />}
          {page === 'overview' && <Overview data={data} user={session.user} onNavigate={setPage} />}
          {page === 'residents' && <PageHeading eyebrow="COMUNIDAD" title={role === 'resident' ? 'Mi perfil' : 'Residentes'} subtitle={role === 'resident' ? 'Consulta la información asociada a tu vivienda.' : 'Administra los residentes y sus unidades.'}
            action={isAdmin ? <ActionButton onClick={() => { setEditingResident(null); setFormOpen(!formOpen); }}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Nuevo residente'}</ActionButton> : null} />}
          {page === 'residents' && formOpen && isAdmin && <ResidentForm units={data.units || []} onSubmit={(values) => submit('/residents', 'POST', values)} />}
          {page === 'residents' && editingResident && isAdmin && <ResidentEditForm resident={editingResident} units={data.units || []} onCancel={() => setEditingResident(null)} onSubmit={async (values) => {
            if (await submit(`/residents/${editingResident.id}`, 'PATCH', values)) setEditingResident(null);
          }} />}
          {page === 'residents' && role !== 'resident' && <div className="toolbar"><div className="searchbox"><Search size={17} /><input placeholder="Buscar por nombre, unidad o correo" value={searchText} onChange={(event) => setSearchText(event.target.value)} /></div><span className="result-count">{filteredResidents.length} residentes</span></div>}
          {page === 'residents' && role !== 'resident' && <ResidentsTable residents={filteredResidents} isAdmin={isAdmin} onEdit={(person) => { setFormOpen(false); setEditingResident(person); }} onBlock={(person) => update(`/residents/${person.id}`, { status: person.status === 'blocked' ? 'active' : 'blocked' })} onDelete={(person) => {
            if (window.confirm(`¿Archivar a ${person.first_name} ${person.last_name}?`)) submit(`/residents/${person.id}`, 'DELETE');
          }} />}
          {page === 'residents' && role === 'resident' && <ResidentProfile resident={(data.residents || [])[0]} />}

          {page === 'staff' && isAdmin && <><PageHeading eyebrow="ACCESO AL PORTAL" title="Usuarios y roles" subtitle="Crea cuentas para el equipo de contabilidad y seguridad."
            action={<ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Nuevo usuario'}</ActionButton>} />
            {formOpen && <StaffForm onSubmit={(values) => submit('/staff', 'POST', values)} />}
            <StaffTable staff={data.staff || []} onToggle={(person) => update(`/staff/${person.id}`, { active: !person.active })} /></>}

          {page === 'finances' && <><PageHeading eyebrow="TRANSPARENCIA" title="Finanzas" subtitle="Consulta los ingresos y gastos de la unidad residencial."
            action={canManage ? <ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Registrar movimiento'}</ActionButton> : null} />
            {formOpen && canManage && <FinanceForm units={data.units || []} onSubmit={(values) => submit('/transactions', 'POST', values)} />}
            <FinanceSummary dashboard={data.dashboard} />
            <TransactionsTable transactions={data.transactions || []} /></>}

          {page === 'pqrs' && <><PageHeading eyebrow="ATENCIÓN A LA COMUNIDAD" title="PQRS" subtitle="Peticiones, quejas, reclamos y solicitudes."
            action={<ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Crear solicitud'}</ActionButton>} />
            {formOpen && <PqrsForm residents={data.residents || []} canSelectResident={role !== 'resident'} onSubmit={(values) => submit('/pqrs', 'POST', values)} />}
            <PqrsList items={data.pqrs || []} isAdmin={isAdmin} onUpdate={update} /></>}

          {page === 'fines' && <><PageHeading eyebrow="CONVIVENCIA" title="Multas" subtitle="Consulta y gestiona las sanciones registradas."
            action={isAdmin ? <ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Registrar multa'}</ActionButton> : null} />
            {formOpen && isAdmin && <FineForm residents={data.residents || []} onSubmit={(values) => submit('/fines', 'POST', values)} />}
            <FinesList items={data.fines || []} isAdmin={isAdmin} onUpdate={update} /></>}

          {page === 'amenities' && <><PageHeading eyebrow="ESPACIOS COMPARTIDOS" title="Zonas comunes" subtitle="Estado de piscinas, saunas y otros espacios de la comunidad."
            action={isAdmin ? <ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Agregar zona'}</ActionButton> : null} />
            {formOpen && isAdmin && <AmenityForm onSubmit={(values) => submit('/amenities', 'POST', values)} />}
            <AmenitiesList items={data.amenities || []} isAdmin={isAdmin} onUpdate={update} /></>}

          {page === 'parking' && <><PageHeading eyebrow="MOVILIDAD RESIDENCIAL" title="Parqueaderos" subtitle="Consulta los espacios públicos y privados y su disponibilidad."
            action={isAdmin ? <ActionButton onClick={() => setFormOpen(!formOpen)}>{formOpen ? <X size={17} /> : <Plus size={17} />}{formOpen ? 'Cerrar' : 'Agregar espacio'}</ActionButton> : null} />
            {formOpen && isAdmin && <ParkingForm units={data.units || []} onSubmit={(values) => submit('/parking', 'POST', values)} />}
            <ParkingList spaces={data.parking || []} units={data.units || []} isAdmin={isAdmin} onUpdate={update} /></>}

          {page === 'units' && isAdmin && <><PageHeading eyebrow="CONFIGURACIÓN" title="Edificios y unidades" subtitle="Configura la estructura residencial y las cuotas de administración." />
            <InventoryForms buildings={data.buildings || []} onBuilding={(values) => submit('/buildings', 'POST', values)} onUnit={(values) => submit('/units', 'POST', values)} />
            <UnitsTable units={data.units || []} /></>}
        </section>
        <footer className="footer"><span>© {new Date().getFullYear()} MyHome · Gestión residencial</span><span>Información privada de la comunidad</span></footer>
      </main>
      {menuOpen && <button className="sidebar-scrim" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} />}
    </div>
  );
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { onLogin(await request('/auth/login', null, { method: 'POST', body: JSON.stringify({ email, password }) })); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <div className="login-page">
    <div className="login-decoration"><div className="login-orbit orbit-one" /><div className="login-orbit orbit-two" /><div className="login-building"><Building2 size={88} strokeWidth={1} /></div><div className="login-message"><span>BIENVENIDO A CASA</span><h2>Una comunidad<br />mejor conectada.</h2><p>La gestión de tu unidad residencial, en un solo lugar.</p></div></div>
    <div className="login-panel">
      <div className="brand login-brand"><div className="brand-mark"><Home size={21} /></div><div><b>myhome</b><span>GESTIÓN RESIDENCIAL</span></div></div>
      <div className="login-form-wrap"><div className="login-heading"><span className="eyebrow">PORTAL DE RESIDENTES</span><h1>Hola de nuevo</h1><p>Ingresa con tu cuenta para continuar.</p></div>
        {error && <div className="alert"><span>{error}</span></div>}
        <form className="form-stack" onSubmit={handleSubmit}><label>Correo electrónico<input autoComplete="username" type="email" placeholder="nombre@correo.com" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Contraseña<input autoComplete="current-password" type="password" placeholder="Tu contraseña" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <button className="primary-button login-submit" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar al portal'}<ArrowUpRight size={17} /></button></form>
        <div className="login-foot"><ShieldCheck size={16} />Tu información se transmite de forma segura</div></div>
      <span className="login-copyright">MyHome · Administración residencial</span>
    </div>
  </div>;
}

function PageHeading({ eyebrow, title, subtitle, action }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}

function ActionButton({ children, onClick }) {
  return <button className="primary-button" onClick={onClick}>{children}</button>;
}

function Overview({ data, user, onNavigate }) {
  const dashboard = data.dashboard || {};
  const stats = [
    { label: user.role === 'resident' ? 'Mi cuenta' : 'Residentes activos', value: user.role === 'resident' ? 'Activa' : dashboard.residents?.active ?? '—', foot: user.role === 'resident' ? 'Estado del perfil' : `${dashboard.units?.occupied || 0} viviendas ocupadas`, icon: Users, tone: 'blue' },
    { label: 'Balance acumulado', value: money(dashboard.finances?.balance), foot: `${money(dashboard.finances?.income)} ingresos registrados`, icon: CircleDollarSign, tone: 'green' },
    { label: 'Solicitudes abiertas', value: dashboard.pqrs?.open ?? '—', foot: 'Pendientes de atención', icon: MessageSquareText, tone: 'orange' },
    { label: 'Zonas disponibles', value: `${dashboard.amenities?.available ?? 0}/${dashboard.amenities?.total ?? 0}`, foot: 'Espacios compartidos', icon: Waves, tone: 'purple' },
    { label: 'Parqueaderos libres', value: `${dashboard.parking?.available ?? 0}/${dashboard.parking?.total ?? 0}`, foot: 'Públicos y privados', icon: DoorOpen, tone: 'blue' }
  ].filter((stat) => user.role !== 'guard' || ['Zonas disponibles', 'Parqueaderos libres'].includes(stat.label));
  return <><PageHeading eyebrow="PANEL PRINCIPAL" title={`Buenos días, ${user.name?.split(' ')[0] || 'bienvenido'}`} subtitle="Aquí tienes el estado general de tu comunidad." />
    <div className={`stat-grid ${user.role === 'guard' ? 'guard-stats' : ''}`}>{stats.map(({ label, value, foot, icon: Icon, tone }) => <article className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={19} /></div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-foot">{foot}</span></article>)}</div>
    {user.role === 'guard' ? <div className="panel guard-notice"><ShieldCheck size={23} /><div><b>Portal de seguridad</b><span>Consulta el estado de parqueaderos y zonas comunes. La gestión de visitantes y rondas de vigilancia se puede integrar en una siguiente etapa.</span></div></div> : <><div className="overview-grid"><section className="panel recent-panel"><div className="panel-heading"><div><h2>Movimientos recientes</h2><p>Últimos registros financieros</p></div><button className="text-button" onClick={() => onNavigate('finances')}>Ver finanzas <ArrowUpRight size={15} /></button></div><TransactionsTable transactions={(data.transactions || []).slice(0, 5)} compact /></section>
      <section className="panel quick-panel"><div className="panel-heading"><div><h2>Accesos rápidos</h2><p>Gestiones frecuentes</p></div></div><button className="quick-link" onClick={() => onNavigate('pqrs')}><span className="quick-icon violet"><FilePlus2 size={18} /></span><span><b>Crear una solicitud</b><small>Envía una PQRS a administración</small></span><ArrowUpRight size={16} /></button><button className="quick-link" onClick={() => onNavigate('fines')}><span className="quick-icon amber"><ClipboardList size={18} /></span><span><b>Consultar mis multas</b><small>Revisa el estado de tus sanciones</small></span><ArrowUpRight size={16} /></button><button className="quick-link" onClick={() => onNavigate('amenities')}><span className="quick-icon teal"><Waves size={18} /></span><span><b>Ver zonas comunes</b><small>Consulta disponibilidad y novedades</small></span><ArrowUpRight size={16} /></button>
        <div className="dues-note"><div><span>Multas pendientes</span><b>{dashboard.fines?.pending ?? 0}</b></div><span>{money(dashboard.fines?.amount)} por revisar</span></div></section></div>
    <div className="welcome-strip"><div className="welcome-symbol"><DoorOpen size={24} /></div><div><b>Tu comunidad, más cerca</b><span>Consulta los gastos, comparte tus solicitudes y mantente al día con la administración.</span></div><button className="text-button" onClick={() => onNavigate('pqrs')}>Ir a mis solicitudes <ArrowUpRight size={15} /></button></div></>}
  </>;
}

function ResidentForm({ units, onSubmit }) {
  return <FormCard title="Registrar residente" onSubmit={onSubmit} submitLabel="Crear cuenta de residente">
    <div className="field-grid"><Field label="Nombre"><input name="first_name" required maxLength="80" /></Field><Field label="Apellido"><input name="last_name" required maxLength="80" /></Field><Field label="Correo electrónico"><input name="email" type="email" required /></Field><Field label="Teléfono"><input name="phone" type="tel" /></Field><Field label="Unidad"><select name="unit_id" required defaultValue=""><option value="" disabled>Selecciona una unidad</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.building} · {unit.number}</option>)}</select></Field><Field label="Contraseña inicial (mín. 12 caracteres)"><input name="password" type="password" minLength="12" required /></Field></div>
  </FormCard>;
}

function ResidentEditForm({ resident, units, onSubmit, onCancel }) {
  return <FormCard title={`Modificar a ${resident.first_name} ${resident.last_name}`} onSubmit={onSubmit} submitLabel="Guardar cambios">
    <div className="field-grid"><Field label="Nombre"><input name="first_name" defaultValue={resident.first_name} required maxLength="80" /></Field><Field label="Apellido"><input name="last_name" defaultValue={resident.last_name} required maxLength="80" /></Field><Field label="Correo electrónico"><input name="email" type="email" defaultValue={resident.email} required /></Field><Field label="Teléfono"><input name="phone" type="tel" defaultValue={resident.phone || ''} /></Field><Field label="Unidad"><select name="unit_id" defaultValue={resident.unit_id || ''}><option value="">Sin unidad</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.building} · {unit.number}</option>)}</select></Field></div>
    <div className="form-actions"><button type="button" className="small-button" onClick={onCancel}>Cancelar</button></div>
  </FormCard>;
}

function StaffForm({ onSubmit }) {
  return <FormCard title="Crear cuenta de personal" onSubmit={onSubmit} submitLabel="Crear usuario">
    <div className="field-grid"><Field label="Nombre completo"><input name="name" required maxLength="160" /></Field><Field label="Correo electrónico"><input name="email" type="email" required /></Field><Field label="Perfil"><select name="role"><option value="accountant">Contabilidad</option><option value="guard">Seguridad</option></select></Field><Field label="Contraseña inicial (mín. 12 caracteres)"><input name="password" type="password" minLength="12" required /></Field></div>
  </FormCard>;
}

function FinanceForm({ units, onSubmit }) {
  return <FormCard title="Registrar movimiento" onSubmit={onSubmit} submitLabel="Guardar movimiento">
    <div className="field-grid"><Field label="Tipo"><select name="type"><option value="expense">Gasto</option><option value="income">Ingreso</option></select></Field><Field label="Categoría"><select name="category"><option>Administración</option><option>Mantenimiento</option><option>Servicios públicos</option><option>Seguridad</option><option>Personal</option><option>Reparación</option><option>Otros</option></select></Field><Field label="Valor (COP)"><input name="amount" type="number" min="1" step="1" required /></Field><Field label="Fecha"><input name="transaction_date" type="date" defaultValue={localToday()} required /></Field><Field label="Unidad (opcional)"><select name="unit_id" defaultValue=""><option value="">Comunidad</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.building} · {unit.number}</option>)}</select></Field><Field label="Descripción"><input name="description" maxLength="500" required /></Field></div>
  </FormCard>;
}

function PqrsForm({ residents, canSelectResident, onSubmit }) {
  return <FormCard title="Nueva solicitud" onSubmit={onSubmit} submitLabel="Enviar solicitud">
    <div className="field-grid"><Field label="Asunto"><input name="subject" required minLength="3" maxLength="160" /></Field>{canSelectResident && <Field label="Residente"><select name="resident_id" required defaultValue=""><option value="" disabled>Selecciona residente</option>{residents.map((r) => <option key={r.id} value={r.id}>{r.first_name} {r.last_name} · {r.unit || 'Sin unidad'}</option>)}</select></Field>}<Field label="Descripción" wide><textarea name="description" rows="3" required minLength="5" maxLength="3000" /></Field></div>
  </FormCard>;
}

function FineForm({ residents, onSubmit }) {
  return <FormCard title="Registrar multa" onSubmit={onSubmit} submitLabel="Guardar multa">
    <div className="field-grid"><Field label="Residente"><select name="resident_id" required defaultValue=""><option value="" disabled>Selecciona residente</option>{residents.filter((r) => r.status === 'active').map((r) => <option key={r.id} value={r.id}>{r.first_name} {r.last_name} · {r.unit || 'Sin unidad'}</option>)}</select></Field><Field label="Valor (COP)"><input name="amount" type="number" min="1" required /></Field><Field label="Fecha"><input name="issued_on" type="date" defaultValue={localToday()} required /></Field><Field label="Motivo"><input name="reason" maxLength="200" required /></Field></div>
  </FormCard>;
}

function AmenityForm({ onSubmit }) {
  return <FormCard title="Agregar zona común" onSubmit={onSubmit} submitLabel="Agregar zona">
    <div className="field-grid"><Field label="Nombre"><input name="name" required maxLength="100" placeholder="Ej. Piscina principal" /></Field><Field label="Tipo"><select name="kind"><option value="Piscina">Piscina</option><option value="Sauna">Sauna</option><option value="Baño turco">Baño turco</option><option value="Salón social">Salón social</option><option value="Parqueadero">Parqueadero</option><option value="Otro">Otro</option></select></Field><Field label="Descripción" wide><input name="description" maxLength="500" /></Field></div>
  </FormCard>;
}

function ParkingForm({ units, onSubmit }) {
  return <FormCard title="Registrar parqueadero" onSubmit={onSubmit} submitLabel="Agregar parqueadero">
    <div className="field-grid"><Field label="Código o número"><input name="code" required maxLength="30" placeholder="Ej. P-024" /></Field><Field label="Tipo"><select name="type"><option value="private">Privado</option><option value="public">Público</option></select></Field><Field label="Estado inicial"><select name="status"><option value="available">Disponible</option><option value="assigned">Asignado</option><option value="occupied">Ocupado</option><option value="maintenance">Mantenimiento</option></select></Field><Field label="Unidad privada (opcional)"><select name="unit_id" defaultValue=""><option value="">Sin asignación</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.building} · {unit.number}</option>)}</select></Field></div>
  </FormCard>;
}

function FormCard({ title, children, onSubmit, submitLabel }) {
  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    for (const key of ['unit_id', 'building_id', 'resident_id', 'bedrooms']) if (data[key]) data[key] = Number(data[key]);
    for (const key of ['unit_id', 'resident_id']) if (data[key] === '') data[key] = null;
    if (data.amount) data.amount = Number(data.amount);
    if (data.monthly_fee !== undefined) data.monthly_fee = Number(data.monthly_fee);
    if (data.area_m2 !== undefined) data.area_m2 = data.area_m2 ? Number(data.area_m2) : null;
    if (await onSubmit(data)) form.reset();
  }
  return <form className="form-card" onSubmit={handleSubmit}><div className="form-card-heading"><h2>{title}</h2><span>Los campos marcados son obligatorios</span></div>{children}<div className="form-actions"><button className="primary-button"><Check size={16} />{submitLabel}</button></div></form>;
}

function Field({ label, wide, children }) {
  return <label className={`field ${wide ? 'field-wide' : ''}`}><span>{label}</span>{children}</label>;
}

function ResidentsTable({ residents, isAdmin, onEdit, onBlock, onDelete }) {
  return <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Residente</th><th>Unidad</th><th>Contacto</th><th>Estado</th>{isAdmin && <th>Acciones</th>}</tr></thead><tbody>
    {residents.map((person) => <tr key={person.id}><td><div className="person-cell"><div className="person-avatar">{person.first_name[0]}{person.last_name[0]}</div><div><b>{person.first_name} {person.last_name}</b><small>Desde {shortDate(person.created_at)}</small></div></div></td><td><b>{person.unit || '—'}</b><small className="table-sub">{person.building || 'Sin unidad asignada'}</small></td><td><span>{person.email}</span><small className="table-sub">{person.phone || 'Sin teléfono'}</small></td><td><Status value={person.status} /></td>{isAdmin && <td><div className="row-actions"><button className="small-button" onClick={() => onEdit(person)}>Editar</button><button className="small-button" onClick={() => onBlock(person)}>{person.status === 'blocked' ? 'Activar' : 'Bloquear'}</button><button className="small-button danger-text" onClick={() => onDelete(person)}>Archivar</button></div></td>}</tr>)}
    {!residents.length && <EmptyRow colSpan={isAdmin ? 5 : 4} text="No hay residentes para mostrar." />}
  </tbody></table></div></div>;
}

function ResidentProfile({ resident }) {
  if (!resident) return <div className="empty-card">No encontramos información vinculada a esta cuenta. Contacta a administración.</div>;
  return <div className="profile-detail panel"><div className="large-avatar">{resident.first_name[0]}{resident.last_name[0]}</div><div><span className="eyebrow">PERFIL RESIDENCIAL</span><h2>{resident.first_name} {resident.last_name}</h2><p>{resident.email} · {resident.phone || 'Sin teléfono registrado'}</p><Status value={resident.status} /></div><div className="profile-unit"><span>UNIDAD</span><b>{resident.building || '—'} · {resident.unit || '—'}</b></div></div>;
}

function FinanceSummary({ dashboard }) {
  const values = dashboard?.finances || {};
  return <div className="finance-summary"><div><span>Balance acumulado</span><b>{money(values.balance)}</b><small>Ingresos menos gastos registrados</small></div><div><span>Ingresos registrados</span><b className="positive">{money(values.income)}</b><small>Cuotas y otros ingresos</small></div><div><span>Gastos registrados</span><b>{money(values.expenses)}</b><small>Mantenimiento y operación</small></div></div>;
}

function TransactionsTable({ transactions, compact = false }) {
  return <div className={`panel table-panel ${compact ? 'compact-table' : ''}`}><div className="table-scroll"><table><thead><tr><th>Movimiento</th><th>Categoría</th><th>Fecha</th><th>Unidad</th><th className="align-right">Valor</th></tr></thead><tbody>
    {transactions.map((item) => <tr key={item.id}><td><div className="movement-cell"><span className={`movement-icon ${item.type}`} aria-hidden="true">{item.type === 'income' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span><div><b>{item.description}</b><small>{item.type === 'income' ? 'Ingreso' : 'Gasto'}</small></div></div></td><td><span className="category-tag">{item.category}</span></td><td>{shortDate(item.transaction_date)}</td><td>{item.unit ? `${item.building || ''} · ${item.unit}` : 'Comunidad'}</td><td className={`align-right amount ${item.type === 'income' ? 'positive' : ''}`}>{item.type === 'income' ? '+' : '−'}{money(item.amount)}</td></tr>)}
    {!transactions.length && <EmptyRow colSpan="5" text="Aún no hay movimientos registrados." />}
  </tbody></table></div></div>;
}

function PqrsList({ items, isAdmin, onUpdate }) {
  return <div className="card-list">{items.map((item) => <PqrsCard key={item.id} item={item} isAdmin={isAdmin} onUpdate={onUpdate} />)}{!items.length && <div className="empty-card">No hay solicitudes registradas.</div>}</div>;
}

function PqrsCard({ item, isAdmin, onUpdate }) {
  const [response, setResponse] = useState(item.response || '');
  return <article className="panel request-card"><div className="request-head"><div className="request-icon"><MessageSquareText size={18} /></div><div className="request-title"><b>{item.subject}</b><span>{item.resident} · {item.building || 'Sin edificio'} {item.unit ? `· ${item.unit}` : ''}</span></div><Status value={item.status} /></div><p>{item.description}</p><div className="request-foot"><span>Solicitud #{item.id} · {shortDate(item.created_at)}</span>{isAdmin && <select aria-label="Estado de solicitud" value={item.status} onChange={(event) => onUpdate(`/pqrs/${item.id}`, { status: event.target.value, response })}><option value="open">Abierto</option><option value="in_progress">En gestión</option><option value="resolved">Resuelto</option><option value="closed">Cerrado</option></select>}</div>{isAdmin && <div className="reply-row"><textarea aria-label="Respuesta al residente" placeholder="Escribe una respuesta para el residente…" rows="2" maxLength="3000" value={response} onChange={(event) => setResponse(event.target.value)} /><button className="small-button" onClick={() => onUpdate(`/pqrs/${item.id}`, { status: item.status, response })}>Guardar respuesta</button></div>}{item.response && <div className="response-note"><b>Respuesta de administración:</b> {item.response}</div>}</article>;
}

function FinesList({ items, isAdmin, onUpdate }) {
  return <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Residente</th><th>Motivo</th><th>Fecha</th><th>Valor</th><th>Estado</th>{isAdmin && <th>Acción</th>}</tr></thead><tbody>
    {items.map((item) => <tr key={item.id}><td><b>{item.resident}</b><small className="table-sub">{item.building || '—'} · {item.unit || '—'}</small></td><td>{item.reason}</td><td>{shortDate(item.issued_on)}</td><td className="amount">{money(item.amount)}</td><td><Status value={item.status} /></td>{isAdmin && <td>{item.status === 'pending' && <button className="small-button" onClick={() => onUpdate(`/fines/${item.id}`, { status: 'paid' })}>Marcar pagada</button>}</td>}</tr>)}
    {!items.length && <EmptyRow colSpan={isAdmin ? 6 : 5} text="No hay multas registradas." />}
  </tbody></table></div></div>;
}

function AmenitiesList({ items, isAdmin, onUpdate }) {
  return <div className="amenity-grid">{items.map((item) => <article className="panel amenity-card" key={item.id}><div className={`amenity-illustration ${item.kind.toLowerCase().includes('pisc') ? 'pool' : item.kind.toLowerCase().includes('sauna') || item.kind.toLowerCase().includes('turco') ? 'spa' : 'general'}`}><Waves size={31} strokeWidth={1.4} /><Status value={item.status} /></div><div className="amenity-copy"><span className="eyebrow">{item.kind}</span><h2>{item.name}</h2><p>{item.description || 'Espacio común de la unidad residencial.'}</p>{isAdmin && <select value={item.status} aria-label={`Estado de ${item.name}`} onChange={(event) => onUpdate(`/amenities/${item.id}`, { status: event.target.value })}><option value="available">Disponible</option><option value="maintenance">Mantenimiento</option><option value="closed">Cerrada</option></select>}</div></article>)}{!items.length && <div className="empty-card">No hay zonas comunes configuradas.</div>}</div>;
}

function InventoryForms({ buildings, onBuilding, onUnit }) {
  return <div className="inventory-forms"><FormCard title="Agregar edificio" submitLabel="Crear edificio" onSubmit={onBuilding}><div className="field-grid"><Field label="Nombre del edificio"><input name="name" required maxLength="100" placeholder="Ej. Torre Norte" /></Field></div></FormCard>
    <FormCard title="Agregar unidad" submitLabel="Crear unidad" onSubmit={onUnit}><div className="field-grid"><Field label="Edificio"><select name="building_id" defaultValue="" required><option value="" disabled>Selecciona edificio</option>{buildings.map((building) => <option value={building.id} key={building.id}>{building.name}</option>)}</select></Field><Field label="Número"><input name="number" required maxLength="20" placeholder="Ej. 402" /></Field><Field label="Habitaciones"><select name="bedrooms"><option value="1">1 habitación</option><option value="2">2 habitaciones</option><option value="3">3 habitaciones</option></select></Field><Field label="Área (m²)"><input name="area_m2" type="number" min="1" step="0.01" /></Field><Field label="Cuota mensual (COP)"><input name="monthly_fee" type="number" min="0" required defaultValue="0" /></Field></div></FormCard></div>;
}

function UnitsTable({ units }) {
  return <div className="panel table-panel"><div className="panel-heading table-title"><div><h2>Unidades registradas</h2><p>{units.length} unidades residenciales</p></div></div><div className="table-scroll"><table><thead><tr><th>Edificio</th><th>Unidad</th><th>Habitaciones</th><th>Área</th><th>Ocupación</th><th>Cuota mensual</th></tr></thead><tbody>{units.map((unit) => <tr key={unit.id}><td>{unit.building}</td><td><b>{unit.number}</b></td><td>{unit.bedrooms}</td><td>{unit.area_m2 ? `${unit.area_m2} m²` : '—'}</td><td>{unit.occupants ? 'Ocupada' : 'Disponible'}</td><td>{money(unit.monthly_fee)}</td></tr>)}{!units.length && <EmptyRow colSpan="6" text="Agrega un edificio y registra sus unidades." />}</tbody></table></div></div>;
}

function ParkingList({ spaces, units, isAdmin, onUpdate }) {
  return <div className="parking-grid">{spaces.map((space) => <article className="panel parking-card" key={space.id}><div className={`parking-symbol parking-${space.type}`}><DoorOpen size={23} /></div><div className="parking-info"><span>{space.type === 'public' ? 'PÚBLICO' : 'PRIVADO'}</span><h2>{space.code}</h2><p>{space.building ? `${space.building} · ${space.unit}` : space.type === 'private' ? 'Sin unidad asignada' : 'Uso comunitario'}</p></div><Status value={space.status} />{isAdmin && <><select value={space.status} aria-label={`Estado del parqueadero ${space.code}`} onChange={(event) => onUpdate(`/parking/${space.id}`, { status: event.target.value })}><option value="available">Disponible</option><option value="assigned">Asignado</option><option value="occupied">Ocupado</option><option value="maintenance">Mantenimiento</option></select>{space.type === 'private' && <select value={units.find((unit) => unit.number === space.unit && unit.building === space.building)?.id || ''} aria-label={`Unidad asignada al parqueadero ${space.code}`} onChange={(event) => onUpdate(`/parking/${space.id}`, { unit_id: event.target.value ? Number(event.target.value) : null })}><option value="">Sin asignación</option>{units.map((unit) => <option value={unit.id} key={unit.id}>{unit.building} · {unit.number}</option>)}</select>}</>}</article>)}{!spaces.length && <div className="empty-card">No hay parqueaderos registrados.</div>}</div>;
}

function StaffTable({ staff, onToggle }) {
  return <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Usuario</th><th>Perfil</th><th>Fecha de alta</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
    {staff.map((person) => <tr key={person.id}><td><div className="person-cell"><div className="person-avatar">{person.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</div><div><b>{person.name}</b><small>{person.email}</small></div></div></td><td>{roleName[person.role]}</td><td>{shortDate(person.created_at)}</td><td><Status value={person.active ? 'active' : 'blocked'} /></td><td><button className="small-button" onClick={() => onToggle(person)}>{person.active ? 'Desactivar' : 'Activar'}</button></td></tr>)}
    {!staff.length && <EmptyRow colSpan="5" text="Todavía no hay cuentas de personal." />}
  </tbody></table></div></div>;
}

function Status({ value }) {
  return <span className={`status-badge status-${value || 'open'}`}><i />{statusName[value] || value}</span>;
}

function EmptyRow({ colSpan, text }) {
  return <tr><td colSpan={colSpan} className="empty-row">{text}</td></tr>;
}

export default App;
