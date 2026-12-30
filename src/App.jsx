import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  Activity, AlertCircle, ArrowDownToLine, Building2, CalendarDays,
  CheckCircle2, ChevronDown, ClipboardList, CreditCard, LayoutDashboard,
  LogOut, Menu, MessageCircle, Plus, Search, Settings, Store, Users,
  Wallet, X
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const navItems = [
  ['Overview', LayoutDashboard], ['Stores', Store], ['Sales & Invoices', ClipboardList],
  ['Collections', Wallet], ['Representatives', Users], ['Activities', Activity],
  ['Team Chat', MessageCircle], ['Settings', Settings]
];

function money(value) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(value || 0));
}

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [page, setPage] = useState('Overview');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [stats, setStats] = useState({ stores: 0, invoices: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0 });
  const [recentInvoices, setRecentInvoices] = useState([]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) loadProfile(data.session.user.id);
      else setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) loadProfile(nextSession.user.id);
      else { setProfile(null); setLoading(false); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadProfile(userId) {
    const { data, error } = await supabase.from('profiles').select('full_name,email,role,active').eq('id', userId).maybeSingle();
    if (error) setNotice(error.message);
    setProfile(data);
    setLoading(false);
  }

  useEffect(() => {
    if (session && profile) loadDashboard();
  }, [session, profile]);

  async function loadDashboard() {
    const [stores, invoices, report, recent] = await Promise.all([
      supabase.from('stores').select('id', { count: 'exact', head: true }),
      supabase.from('sales_invoices').select('id', { count: 'exact', head: true }),
      supabase.from('invoice_financial_report').select('invoice_amount,total_collected,outstanding,overdue_amount'),
      supabase.from('sales_invoices').select('id,invoice_number,supplied_date,achievement,store_id,stores(store_name)').order('supplied_date', { ascending: false }).limit(6)
    ]);
    if (stores.error || invoices.error || report.error || recent.error) {
      setNotice([stores.error, invoices.error, report.error, recent.error].filter(Boolean).map(e => e.message).join(' · '));
      return;
    }
    const rows = report.data || [];
    setStats({
      stores: stores.count || 0,
      invoices: invoices.count || 0,
      sales: rows.reduce((a, r) => a + Number(r.invoice_amount || 0), 0),
      collections: rows.reduce((a, r) => a + Number(r.total_collected || 0), 0),
      outstanding: rows.reduce((a, r) => a + Number(r.outstanding || 0), 0),
      overdue: rows.reduce((a, r) => a + Number(r.overdue_amount || 0), 0)
    });
    setRecentInvoices(recent.data || []);
  }

  async function signIn(e) {
    e.preventDefault();
    setNotice('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setNotice(error.message);
  }

  async function signOut() { await supabase.auth.signOut(); }

  if (!supabase) return <SetupScreen />;
  if (loading) return <div className="loading-screen"><div className="brand-mark">Z</div><p>Loading your CRM…</p></div>;
  if (!session) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} signIn={signIn} notice={notice} />;
  if (!profile || !profile.active) return <div className="login-wrap"><div className="login-card"><div className="brand-mark">Z</div><h1>Account access pending</h1><p>Your login is recognised, but an active CRM profile was not found. Please ask the administrator to check your profile.</p><button className="primary-btn" onClick={signOut}>Sign out</button>{notice && <p className="notice">{notice}</p>}</div></div>;

  const isAdmin = profile.role === 'admin';
  return (
    <div className="app-shell">
      <aside className={mobileMenu ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><div className="brand-mark">Z</div><div><strong>ZANE C</strong><span>MERCHANT ENTERPRISE</span></div><button className="close-menu" onClick={() => setMobileMenu(false)}><X size={20}/></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>{navItems.filter(([label]) => isAdmin || !['Representatives','Settings'].includes(label)).map(([label, Icon]) => <button key={label} className={page === label ? 'nav-item active' : 'nav-item'} onClick={() => { setPage(label); setMobileMenu(false); }}><Icon size={18}/><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom"><div className="user-chip"><div className="avatar">{(profile.full_name || 'U').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{profile.full_name || profile.email}</strong><span>{isAdmin ? 'Administrator' : 'Sales representative'}</span></div><button title="Sign out" onClick={signOut}><LogOut size={17}/></button></div></div>
      </aside>
      {mobileMenu && <button className="scrim" onClick={() => setMobileMenu(false)} aria-label="Close menu"/>}
      <main className="main-area">
        <header className="topbar"><button className="menu-toggle" onClick={() => setMobileMenu(true)}><Menu/></button><div className="breadcrumb">ZANE C MERCHANT <span>/</span> {page}</div><div className="topbar-right"><span className="role-pill">{isAdmin ? 'ADMIN' : 'REPRESENTATIVE'}</span><div className="avatar small">{(profile.full_name || 'U').slice(0,1).toUpperCase()}</div></div></header>
        <div className="content">
          <div className="page-heading"><div><p className="eyebrow">BUSINESS MANAGEMENT</p><h1>{page}</h1><p className="subheading">Manage your stores, sales and customer relationships.</p></div><div className="date-chip"><CalendarDays size={16}/> {new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeZone: 'Africa/Lagos' }).format(new Date())}</div></div>
          {notice && <div className="notice-bar"><AlertCircle size={17}/>{notice}<button onClick={() => setNotice('')}><X size={16}/></button></div>}
          {page === 'Overview' ? <Overview stats={stats} recentInvoices={recentInvoices} isAdmin={isAdmin} refresh={loadDashboard}/> : <SectionPlaceholder page={page} isAdmin={isAdmin}/>}
        </div>
      </main>
    </div>
  );
}

function SetupScreen() {
  return <div className="login-wrap"><div className="login-card"><div className="brand-mark">Z</div><p className="eyebrow">INITIAL SETUP</p><h1>Connect your CRM</h1><p>The app files are ready. Add your Supabase project URL and publishable (anon) key to the hosting environment to connect the database.</p><p className="muted">Do not use a service_role key or secret key in the website.</p></div></div>;
}

function LoginScreen({ email, setEmail, password, setPassword, signIn, notice }) {
  return <div className="login-wrap"><form className="login-card" onSubmit={signIn}><div className="brand-mark">Z</div><p className="eyebrow">ZANE C MERCHANT ENTERPRISE</p><h1>Welcome back</h1><p className="muted">Sign in to your business workspace.</p><label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" required/></label><label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required/></label><button className="primary-btn" type="submit">Sign in</button>{notice && <p className="notice">{notice}</p>}<p className="login-foot">Authorised team members only</p></form></div>;
}

function Overview({ stats, recentInvoices, isAdmin, refresh }) {
  const cards = [
    ['Total stores', stats.stores, Building2, 'Registered customer stores', 'number'],
    ['Invoices', stats.invoices, ClipboardList, 'Recorded supply invoices', 'number'],
    ['Total sales', money(stats.sales), CreditCard, 'Value of supplies recorded', 'money'],
    ['Collections', money(stats.collections), Wallet, 'Payments allocated to invoices', 'money'],
    ['Outstanding', money(stats.outstanding), ArrowDownToLine, 'Unpaid invoice balances', 'money'],
    ['Overdue', money(stats.overdue), AlertCircle, 'Outstanding past due date', 'money']
  ];
  return <><div className="section-title"><div><h2>Business summary</h2><p>Figures update from your CRM records.</p></div><button className="secondary-btn" onClick={refresh}><Activity size={16}/> Refresh</button></div><div className="stats-grid">{cards.map(([label, value, Icon, desc]) => <div className="stat-card" key={label}><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={18}/></div></div><strong>{value}</strong><small>{desc}</small></div>)}</div><div className="panel"><div className="panel-heading"><div><h2>Recent sales invoices</h2><p>Latest invoices entered into the system</p></div><span className="table-count">{recentInvoices.length} records</span></div>{recentInvoices.length ? <div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Store</th><th>Supply date</th><th className="right">Amount</th></tr></thead><tbody>{recentInvoices.map(row => <tr key={row.id}><td className="invoice-no">{row.invoice_number || '—'}</td><td>{row.stores?.store_name || 'Store'}</td><td>{row.supplied_date || '—'}</td><td className="right amount">{money(row.achievement)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><ClipboardList size={23}/></div><strong>No invoices recorded yet</strong><span>Once the administrator imports or adds sales, they will appear here.</span></div>}</div><div className="info-note"><CheckCircle2 size={18}/><span><strong>Financial tracking is connected.</strong> Outstanding and overdue figures are calculated from invoice-linked collections and due dates.</span></div></>;
}

function SectionPlaceholder({ page, isAdmin }) {
  const descriptions = {
    Stores: 'Store profiles and assigned customer accounts will be managed here.',
    'Sales & Invoices': isAdmin ? 'Administrators can add, edit and remove official sales invoices.' : 'View invoices for your assigned stores.',
    Collections: isAdmin ? 'Record and allocate customer payments to the correct invoices.' : 'View verified collections for your assigned stores.',
    Representatives: 'Manage representative profiles and store assignments.',
    Activities: 'Record store follow-ups, visits and customer relationship updates.',
    'Team Chat': 'Internal communication for the sales team.',
    Settings: 'Manage your CRM workspace settings.'
  };
  return <div className="panel placeholder-panel"><div className="empty-icon"><Building2 size={24}/></div><h2>{page}</h2><p>{descriptions[page] || 'This workspace section is being prepared.'}</p><span className="coming-label">NEXT DEVELOPMENT STEP</span></div>;
}