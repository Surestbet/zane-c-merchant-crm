import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabaseClient.js';
import * as XLSX from 'xlsx';
import ExcelImportManager from './ExcelImportManager.jsx';
import {
  Activity, AlertCircle, Bell, ArrowDownToLine, Building2, CalendarDays, MapPinned, LocateFixed,
  CheckCircle2, ChevronDown, ClipboardList, CreditCard, LayoutDashboard,
  LogOut, Menu, MessageCircle, Plus, Search, Settings, Store, Users,
  Wallet, X, Target, TrendingUp, PhoneCall, FileText, Trophy, ShieldCheck, Trash2, Moon, Sun
} from 'lucide-react';

const VAPID_PUBLIC_KEY = 'BNN-hcbHYkWys0efmvhHvLHHSviuxIn8RWl7XjFO9BbmQxF6eHl1eprZz5rhvMjGkSRQMa1kLDeK7w2irt-tzHs';

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(char => char.charCodeAt(0)));
}

const navItems = [
  ['Overview', LayoutDashboard], ['Store Finder', MapPinned], ['Stores', Store], ['Inactive Stores', Bell], ['Excel Import', ArrowDownToLine], ['Sales & Invoices', ClipboardList], ['Monthly Report', CalendarDays],
  ['Collections', Wallet], ['Store Financial Summary', CreditCard], ['Store Account Statement', FileText], ['Quarterly Store Ranking', Trophy], ['FSS Team', Users], ['FSS Performance', Activity], ['FSS Activity & Visits', ClipboardList], ['Activities', Activity],
  ['Team Chat', MessageCircle], ['Settings', Settings], ['User & Access Management', ShieldCheck]
];

function money(value) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(value || 0));
}

function moneyExact(value) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value || 0));
}

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef(null);
  const [page, setPage] = useState('Overview');
  const [statementStoreId, setStatementStoreId] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [passwordSetup, setPasswordSetup] = useState(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    return ['invite', 'recovery'].includes(hash.get('type')) || ['invite', 'recovery'].includes(query.get('type'));
  });
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingNewPassword, setSavingNewPassword] = useState(false);
  const [stats, setStats] = useState({ stores: 0, invoices: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0 });
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [monthlyTarget, setMonthlyTarget] = useState(0);
  const [monthlySales, setMonthlySales] = useState(0);
  const [savingTarget, setSavingTarget] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [unreadTeamMessages, setUnreadTeamMessages] = useState(0);

  function getTeamChatReadKey(userId) {
    return 'zane-crm:team-chat-last-read:' + userId;
  }

  function markTeamChatRead(userId = session?.user?.id) {
    if (!userId) return;
    const readAt = new Date().toISOString();
    try { window.localStorage.setItem(getTeamChatReadKey(userId), readAt); } catch { /* Read state remains active for this session. */ }
    setUnreadTeamMessages(0);
  }

  async function refreshTeamChatUnread() {
    const userId = session?.user?.id;
    if (!userId || !profile?.active) return;
    if (page === 'Team Chat') { markTeamChatRead(userId); return; }
    let lastRead = '';
    try { lastRead = window.localStorage.getItem(getTeamChatReadKey(userId)) || ''; } catch { /* Use the current session as the initial baseline. */ }
    if (!lastRead) {
      lastRead = new Date(0).toISOString();
      try { window.localStorage.setItem(getTeamChatReadKey(userId), lastRead); } catch { /* Keep working without storage. */ }
    }
    const { count, error } = await supabase.from('team_messages').select('id', { count: 'exact', head: true }).neq('sender_id', userId).gt('created_at', lastRead);
    if (!error) setUnreadTeamMessages(count || 0);
  }

  useEffect(() => {
    if (!session?.user?.id || !profile?.active) { setUnreadTeamMessages(0); return; }
    refreshTeamChatUnread();
    const channel = supabase.channel('zane-team-chat-unread-' + session.user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_messages' }, payload => {
        if (payload.eventType === 'INSERT' && payload.new?.sender_id === session.user.id) return;
        if (page === 'Team Chat') markTeamChatRead(session.user.id);
        else refreshTeamChatUnread();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session?.user?.id, profile?.active, page]);

  useEffect(() => {
    if (!('setAppBadge' in navigator) && !('clearAppBadge' in navigator)) return;
    const updateIconBadge = async () => {
      try {
        if (unreadTeamMessages > 0 && 'setAppBadge' in navigator) await navigator.setAppBadge(unreadTeamMessages);
        else if ('clearAppBadge' in navigator) await navigator.clearAppBadge();
      } catch { /* The browser or device may not support app icon badges. */ }
    };
    updateIconBadge();
  }, [unreadTeamMessages]);
  const [darkMode, setDarkMode] = useState(() => {
    try { return window.localStorage.getItem('zane-crm:theme') === 'dark'; } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    try { window.localStorage.setItem('zane-crm:theme', darkMode ? 'dark' : 'light'); } catch { /* Theme still works for this session. */ }
  }, [darkMode]);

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
    const { data, error } = await supabase.from('profiles').select('full_name,email,role,active,avatar_url').eq('id', userId).maybeSingle();
    if (error) setNotice(error.message);
    const hiddenForRepresentatives = ['FSS Team','User & Access Management','FSS Activity & Visits','Excel Import','Monthly Report'];
    const limitedAdminPages = ['Overview','Stores','Inactive Stores','Sales & Invoices','Monthly Report','Collections','Store Financial Summary','Quarterly Store Ranking','FSS Performance','Team Chat','Activities'];
    const allowedPages = navItems.filter(([label]) => data?.role === 'admin' || (data?.role === 'limited_admin' ? limitedAdminPages.includes(label) : !hiddenForRepresentatives.includes(label))).map(([label]) => label);
    try {
      const savedPage = window.localStorage.getItem('zane-crm:last-page:' + userId);
      setPage(allowedPages.includes(savedPage) ? savedPage : 'Overview');
    } catch {
      setPage('Overview');
    }
    setProfile(data);
    setLoading(false);
  }

  useEffect(() => {
    if (!session?.user?.id || !profile?.active) return;
    try {
      window.localStorage.setItem('zane-crm:last-page:' + session.user.id, page);
    } catch {
      // Keep navigation working if browser storage is unavailable.
    }
  }, [page, session?.user?.id, profile?.active]);

  useEffect(() => {
    if (session && profile) loadDashboard();
  }, [session, profile]);

  // Re-register notifications automatically whenever an active user session is restored.
  // The operating system/browser still controls the user's permission.
  useEffect(() => {
    if (!session?.user?.id || !session?.access_token || !profile?.active) return;
    let cancelled = false;
    const notificationKey = 'zane-crm:notifications-enabled:' + session.user.id;
    const startRegistration = async () => {
      if (window.AndroidFcm) {
        window.__zaneFcmResult = (success, message) => {
          if (cancelled) return;
          setPushBusy(false);
          if (success) {
            try { window.localStorage.setItem(notificationKey, 'yes'); } catch { /* Registration still works. */ }
            setShowNotificationPrompt(false);
            setNotice(message || 'Phone notifications are enabled on this device.');
          } else {
            setShowNotificationPrompt(true);
          }
        };
        try {
          window.AndroidFcm.enable(session.user.id, session.access_token);
        } catch {
          if (!cancelled) setShowNotificationPrompt(true);
        }
        return;
      }
      if ('Notification' in window && Notification.permission === 'granted') {
        await enablePushNotifications();
      } else if (!cancelled) {
        setShowNotificationPrompt(true);
      }
    };
    startRegistration();
    return () => { cancelled = true; };
  }, [session?.user?.id, session?.access_token, profile?.active]);


  async function loadDashboard() {
    if (!session?.user?.id || !profile) return;
    setRefreshingDashboard(true);
    setNotice('');
    try {
      // Use the Nigeria business day (Africa/Lagos, UTC+1).
      const lagosNow = new Date(Date.now() + 60 * 60 * 1000);
      const lagosMidnightUtc = Date.UTC(lagosNow.getUTCFullYear(), lagosNow.getUTCMonth(), lagosNow.getUTCDate()) - 60 * 60 * 1000;
      const todayStart = new Date(lagosMidnightUtc).toISOString();
      const tomorrowStart = new Date(lagosMidnightUtc + 24 * 60 * 60 * 1000).toISOString();
      // Monthly target progress follows the invoice supply date and the Nigeria business month.
      const lagosYear = lagosNow.getUTCFullYear();
      const lagosMonth = lagosNow.getUTCMonth();
      const monthStart = new Date(Date.UTC(lagosYear, lagosMonth, 1)).toISOString().slice(0, 10);
      const nextMonthStart = new Date(Date.UTC(lagosYear, lagosMonth + 1, 1)).toISOString().slice(0, 10);
      // Invoice-entry count follows the Lagos calendar month using created_at, not the supply date.
      const monthStartUtc = new Date(Date.UTC(lagosYear, lagosMonth, 1) - 60 * 60 * 1000).toISOString();
      const nextMonthStartUtc = new Date(Date.UTC(lagosYear, lagosMonth + 1, 1) - 60 * 60 * 1000).toISOString();
      const [stores, invoices, report, recent, target, monthInvoices, monthCollections] = await Promise.all([
        supabase.from('stores').select('id', { count: 'exact', head: true }),
        supabase.from('sales_invoices').select('id', { count: 'exact', head: true }).gte('created_at', monthStartUtc).lt('created_at', nextMonthStartUtc),
        supabase.rpc('get_company_financial_totals'),
        supabase.from('sales_invoices').select('id,invoice_number,supplied_date,achievement,store_id,is_opening_balance,stores(store_name)').gte('created_at', todayStart).lt('created_at', tomorrowStart).order('created_at', { ascending: false }),
        supabase.from('monthly_sales_targets').select('target_amount').eq('month_start', monthStart).maybeSingle(),
        supabase.from('sales_invoices').select('achievement').gte('supplied_date', monthStart).lt('supplied_date', nextMonthStart).eq('is_opening_balance', false),
        supabase.from('collections').select('amount').gte('payment_date', monthStart).lt('payment_date', nextMonthStart)
      ]);
      const queryErrors = [stores.error, invoices.error, report.error, recent.error, target.error, monthInvoices.error, monthCollections.error].filter(Boolean);
      if (queryErrors.length) throw new Error(queryErrors.map(error => error.message).join(' · '));
      const companyTotals = report.data?.[0] || {};
      const monthlySalesTotal = (monthInvoices.data || []).reduce((total, row) => total + Number(row.achievement || 0), 0);
      setStats({
        stores: stores.count || 0,
        invoices: invoices.count || 0,
        sales: monthlySalesTotal,
        collections: (monthCollections.data || []).reduce((total, row) => total + Number(row.amount || 0), 0),
        outstanding: Number(companyTotals.outstanding_total || 0),
        overdue: Number(companyTotals.overdue_total || 0)
      });
      setRecentInvoices(recent.data || []);
      setMonthlyTarget(Number(target.data?.target_amount || 0));
      setMonthlySales(monthlySalesTotal);
      setNotice('Overview refreshed successfully.');
    } catch (error) {
      setNotice('Could not refresh the overview: ' + (error?.message || 'Please check your connection and try again.'));
    } finally {
      setRefreshingDashboard(false);
    }
  }

  async function saveMonthlyTarget(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      setNotice('Enter a valid monthly target amount.');
      return;
    }
    const lagosNow = new Date(Date.now() + 60 * 60 * 1000);
    const monthStart = new Date(Date.UTC(lagosNow.getUTCFullYear(), lagosNow.getUTCMonth(), 1)).toISOString().slice(0, 10);
    setSavingTarget(true);
    setNotice('');
    const { error } = await supabase.from('monthly_sales_targets').upsert({
      month_start: monthStart,
      target_amount: amount,
      created_by: session.user.id,
      updated_by: session.user.id
    }, { onConflict: 'month_start' });
    if (error) {
      setNotice(error.message);
    } else {
      setMonthlyTarget(amount);
      setNotice('Monthly business target saved.');
      await loadDashboard();
    }
    setSavingTarget(false);
  }

  async function saveNewPassword(event) {
    event.preventDefault();
    if (savingNewPassword) return;
    if (newPassword.length < 8) {
      setNotice('Your password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setNotice('The passwords do not match. Please check and try again.');
      return;
    }
    setSavingNewPassword(true);
    setNotice('');
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      await supabase.auth.signOut();
      setPasswordSetup(false);
      setNewPassword('');
      setConfirmNewPassword('');
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
      setNotice('Your password has been created. Please sign in with your new password.');
    } catch (error) {
      setNotice(error?.message || 'Could not save your password. Please reopen the invitation link and try again.');
    } finally {
      setSavingNewPassword(false);
    }
  }

  async function signIn(e) {
    e.preventDefault();
    if (signingIn) return;
    setSigningIn(true);
    setNotice('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setNotice(error.message);
    } catch (error) {
      setNotice(error?.message || 'Unable to sign in. Please check your connection and try again.');
    } finally {
      setSigningIn(false);
    }
  }

  async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !session?.user?.id) return;
    if (!file.type.startsWith('image/')) { setNotice('Please choose an image file.'); return; }
    if (file.size > 5 * 1024 * 1024) { setNotice('Please choose an image smaller than 5 MB.'); return; }
    setAvatarBusy(true);
    setNotice('');
    const extension = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const filePath = session.user.id + '/profile-' + Date.now() + '.' + extension;
    const { error: uploadError } = await supabase.storage.from('representative-avatars').upload(filePath, file, { upsert: true, contentType: file.type });
    if (uploadError) { setNotice(uploadError.message); setAvatarBusy(false); return; }
    const { data } = supabase.storage.from('representative-avatars').getPublicUrl(filePath);
    const { error: updateError } = await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', session.user.id);
    if (updateError) setNotice(updateError.message);
    else { setProfile(current => ({ ...current, avatar_url: data.publicUrl })); setNotice('Profile picture updated.'); }
    setAvatarBusy(false);
  }

  async function enablePushNotifications() {
    setPushBusy(true);
    setNotice('');
    if (window.AndroidFcm && session?.user?.id && session?.access_token) {
      window.__zaneFcmResult = (success, message) => {
        setNotice(message || (success ? 'Android notifications are enabled on this phone.' : 'Could not enable Android notifications.'));
        setPushBusy(false);
        if (success) {
          try { window.localStorage.setItem('zane-crm:notifications-enabled:' + session.user.id, 'yes'); } catch { /* Registration still works. */ }
          setShowNotificationPrompt(false);
        } else {
          setShowNotificationPrompt(true);
        }
      };
      try {
        window.AndroidFcm.enable(session.user.id, session.access_token);
      } catch (error) {
        setNotice(error?.message || 'Could not start Android notification setup.');
        setPushBusy(false);
      }
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setNotice('Push notifications are not supported by this browser. Try Chrome on Android.');
      setPushBusy(false);
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Please allow notifications in your browser settings.');
      const registration = await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'service-worker.js');
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }
      const json = subscription.toJSON();
      const { error } = await supabase.from('push_subscriptions').upsert({
        user_id: session.user.id,
        endpoint: json.endpoint,
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
        user_agent: navigator.userAgent,
        updated_at: new Date().toISOString()
      }, { onConflict: 'endpoint' });
      if (error) throw error;
      try { window.localStorage.setItem('zane-crm:notifications-enabled:' + session.user.id, 'yes'); } catch { /* Registration still works. */ }
      setShowNotificationPrompt(false);
      setNotice('Phone push notifications are enabled on this device.');
    } catch (error) {
      setNotice(error?.message || 'Could not enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  }

  async function signOut() { await supabase.auth.signOut(); }

  if (!supabase) return <SetupScreen />;
  if (loading) return <div className="z-loading-screen" role="status" aria-label="Loading ZANE C Merchant Enterprise CRM">
    <div className="z-loading-glow"/>
    <div className="z-loading-logo"><span>Z</span></div>
    <div className="z-loading-brand">ZANE C</div>
    <div className="z-loading-subtitle">MERCHANT ENTERPRISE</div>
    <div className="z-loading-line"><span/></div>
    <p>Preparing your workspace</p>
  </div>;
  if (passwordSetup) {
    if (!session) return <div className="login-wrap"><div className="login-card"><div className="brand-mark">Z</div><h1>Preparing your invitation…</h1><p className="muted">Please wait while we verify your secure invitation link.</p>{notice && <p className="notice">{notice}</p>}</div></div>;
    return <PasswordSetupScreen newPassword={newPassword} setNewPassword={setNewPassword} confirmNewPassword={confirmNewPassword} setConfirmNewPassword={setConfirmNewPassword} saveNewPassword={saveNewPassword} saving={savingNewPassword} notice={notice}/>;
  }
  if (!session) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} signIn={signIn} signingIn={signingIn} notice={notice} />;
  if (!profile || !profile.active) return <div className="login-wrap"><div className="login-card"><div className="brand-mark">Z</div><h1>Account access pending</h1><p>Your login is recognised, but an active CRM profile was not found. Please ask the administrator to check your profile.</p><button className="primary-btn" onClick={signOut}>Sign out</button>{notice && <p className="notice">{notice}</p>}</div></div>;

  const isAdmin = profile.role === 'admin';
  const isLimitedAdmin = profile.role === 'limited_admin';
  const limitedAdminPages = ['Overview','Stores','Inactive Stores','Sales & Invoices','Monthly Report','Collections','Store Financial Summary','Quarterly Store Ranking','FSS Performance','Team Chat','Activities'];
  return (
    <div className="app-shell">
      <aside className={mobileMenu ? 'sidebar open' : 'sidebar'}>
        <div className="brand sidebar-z-brand"><div className="sidebar-z-lockup"><div className="z-loading-logo sidebar-z-logo"><span>Z</span></div><div className="sidebar-z-copy"><div className="z-loading-brand sidebar-z-brand-text">ZANE C</div><div className="z-loading-subtitle sidebar-z-subtitle">MERCHANT ENTERPRISE</div></div></div><button className="close-menu" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X size={20}/></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>{navItems.filter(([label]) => isAdmin || (isLimitedAdmin ? limitedAdminPages.includes(label) : !['FSS Team','User & Access Management','FSS Activity & Visits','Excel Import','Monthly Report'].includes(label))).map(([label, Icon]) => <button key={label} className={page === label ? 'nav-item active' : 'nav-item'} onClick={() => { if (label === 'Team Chat') markTeamChatRead(); setPage(label); setMobileMenu(false); }}><Icon size={18}/><span>{label}</span>{label === 'Team Chat' && unreadTeamMessages > 0 && <span className="nav-unread-badge" aria-label={unreadTeamMessages + ' unread messages'}>{unreadTeamMessages > 99 ? '99+' : unreadTeamMessages}</span>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="user-chip"><div className="avatar">{(profile.full_name || 'U').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{profile.full_name || profile.email}</strong><span>{isAdmin ? 'Administrator' : isLimitedAdmin ? 'Sector Admin' : 'Field Sales Supervisor (FSS)'}</span></div><button title="Sign out" onClick={signOut}><LogOut size={17}/></button></div></div>
      </aside>
      {mobileMenu && <button className="scrim" onClick={() => setMobileMenu(false)} aria-label="Close menu"/>}
      <main className="main-area">
        <header className="topbar"><button className="menu-toggle" onClick={() => setMobileMenu(true)}><Menu/></button><div className="breadcrumb">{page}</div><div className="topbar-right">{!isLimitedAdmin && <>
          <button type="button" className="header-avatar-button" onClick={() => avatarInputRef.current?.click()} title="Upload or change profile picture" disabled={avatarBusy}>
            {profile.avatar_url ? <img className="avatar small avatar-image" src={profile.avatar_url} alt="Profile"/> : <span className="avatar small">{(profile.full_name || 'U').slice(0,1).toUpperCase()}</span>}
            <span className="avatar-edit-mark">{avatarBusy ? '…' : '＋'}</span>
          </button>
          <input ref={avatarInputRef} className="hidden-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={uploadAvatar}/>
        </>}</div></header>
        <div className="content">
          <div className="page-heading"><div><p className="eyebrow">BUSINESS MANAGEMENT</p><h1>{page}</h1><p className="subheading">Manage your stores, sales and customer relationships.</p></div><div className="date-chip"><CalendarDays size={16}/> {new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeZone: 'Africa/Lagos' }).format(new Date())}</div></div>
          {notice && <div className="notice-bar"><AlertCircle size={17}/>{notice}<button onClick={() => setNotice('')}><X size={16}/></button></div>}
          {showNotificationPrompt && <div className="notification-prompt-backdrop" role="presentation">
            <div className="notification-prompt" role="dialog" aria-modal="true" aria-labelledby="notification-prompt-title">
              <div className="notification-prompt-icon"><Bell size={25}/></div>
              <h2 id="notification-prompt-title">Turn on CRM notifications</h2>
              <p>Allow notifications so you can receive new team messages and important business alerts, even when the CRM is not open.</p>
              <button type="button" className="primary-btn" onClick={enablePushNotifications} disabled={pushBusy}>{pushBusy ? 'Enabling…' : 'Turn on notifications'}</button>
              <button type="button" className="notification-later" onClick={() => setShowNotificationPrompt(false)}>Not now</button>
            </div>
          </div>}
          {page === 'Overview' ? <Overview stats={stats} recentInvoices={recentInvoices} isAdmin={isAdmin} refresh={loadDashboard} refreshing={refreshingDashboard} monthlyTarget={monthlyTarget} monthlySales={monthlySales} saveMonthlyTarget={saveMonthlyTarget} savingTarget={savingTarget} onNavigate={nextPage => { setPage(nextPage); setMobileMenu(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}/> : page === 'Store Finder' ? <StoreFinderMap setNotice={setNotice} isAdmin={isAdmin} userId={session.user.id}/> : page === 'Inactive Stores' ? <InactiveStoresDirectory userId={session.user.id} profile={profile} isAdmin={isAdmin} isLimitedAdmin={isLimitedAdmin} setNotice={setNotice}/> : page === 'Stores' ? <StoresManager isAdmin={isAdmin} isLimitedAdmin={isLimitedAdmin} userId={session.user.id} setNotice={setNotice}/> : page === 'Excel Import' && isAdmin ? <ExcelImportManager userId={session.user.id} setNotice={setNotice}/> : page === 'Sales & Invoices' ? <InvoicesManager isAdmin={isAdmin} setNotice={setNotice}/> : page === 'Monthly Report' && (isAdmin || isLimitedAdmin) ? <MonthlyReport isAdmin={isAdmin} setNotice={setNotice}/> : page === 'Collections' ? <CollectionsManager isAdmin={isAdmin} isLimitedAdmin={isLimitedAdmin} setNotice={setNotice}/> : page === 'Store Financial Summary' ? <StoreFinancialSummary setNotice={setNotice}/> : page === 'Overdue Stores' ? <OverdueStoresDirectory setNotice={setNotice} onOpenStatement={storeId => { setStatementStoreId(storeId); setPage('Store Account Statement'); setMobileMenu(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}/> : page === 'Outstanding Stores' ? <OutstandingStoresDirectory setNotice={setNotice} onOpenStatement={storeId => { setStatementStoreId(storeId); setPage('Store Account Statement'); setMobileMenu(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}/> : page === 'Store Account Statement' ? <StoreAccountStatement key={statementStoreId || 'default'} isAdmin={isAdmin} userId={session.user.id} setNotice={setNotice} initialStoreId={statementStoreId}/> : page === 'Quarterly Store Ranking' ? <QuarterlyStoreRankingBoard setNotice={setNotice}/> : page === 'FSS Team' && isAdmin ? <RepresentativesManager setNotice={setNotice}/> : page === 'FSS Performance' ? (isAdmin || isLimitedAdmin ? <RepresentativePerformance setNotice={setNotice}/> : <MyRepresentativePerformance userId={session.user.id} profile={profile} setNotice={setNotice}/>) : page === 'FSS Activity & Visits' && isAdmin ? <div className="representative-activity-visits-workspace"><RepresentativeActivityReport setNotice={setNotice}/></div> : page === 'Activities' ? <FollowUpCentre isAdmin={isAdmin} isReadOnly={isLimitedAdmin} setNotice={setNotice}/> : page === 'Team Chat' ? <TeamChat userId={session.user.id} profile={profile} setNotice={setNotice}/> : page === 'Settings' ? <AppSettings isAdmin={isAdmin} userId={session.user.id} darkMode={darkMode} setDarkMode={setDarkMode} enablePushNotifications={enablePushNotifications} pushBusy={pushBusy} setNotice={setNotice}/> : page === 'User & Access Management' && isAdmin ? <UserAccessManagement currentUserId={session.user.id} setNotice={setNotice}/> : <SectionPlaceholder page={page} isAdmin={isAdmin}/>}</div>
      </main>
    </div>
  );
}

function SetupScreen() {
  return <div className="login-wrap"><div className="login-card"><div className="brand-mark">Z</div><p className="eyebrow">INITIAL SETUP</p><h1>Connect your CRM</h1><p>The app files are ready. Add your Supabase project URL and publishable (anon) key to the hosting environment to connect the database.</p><p className="muted">Do not use a service_role key or secret key in the website.</p></div></div>;
}

function PasswordSetupScreen({ newPassword, setNewPassword, confirmNewPassword, setConfirmNewPassword, saveNewPassword, saving, notice }) {
  return <div className="login-wrap"><form className="login-card" onSubmit={saveNewPassword}>
    <div className="brand-mark">Z</div>
    <p className="eyebrow">ZANE C MERCHANT ENTERPRISE</p>
    <h1>Create your password</h1>
    <p className="muted">Your invitation has been verified. Create a password to access the CRM.</p>
    <label>New password<input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="At least 8 characters" minLength={8} autoComplete="new-password" required/></label>
    <label>Confirm new password<input type="password" value={confirmNewPassword} onChange={event => setConfirmNewPassword(event.target.value)} placeholder="Enter the password again" minLength={8} autoComplete="new-password" required/></label>
    <button className="primary-btn" type="submit" disabled={saving} aria-busy={saving}>{saving ? 'Saving password…' : 'Save password'}</button>
    {notice && <p className="notice">{notice}</p>}
  </form></div>;
}

function LoginScreen({ email, setEmail, password, setPassword, signIn, signingIn, notice }) {
  return <div className="login-wrap"><form className="login-card" onSubmit={signIn}><div className="brand-mark">Z</div><p className="eyebrow">ZANE C MERCHANT ENTERPRISE</p><h1>Welcome back</h1><p className="muted">Sign in to your business workspace.</p><label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" required/></label><label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required/></label><button className="primary-btn" type="submit" disabled={signingIn} aria-busy={signingIn}>{signingIn ? 'Signing in…' : 'Sign in'}</button>{notice && <p className="notice">{notice}</p>}<p className="login-foot">Authorised team members only</p></form></div>;
}

function Overview({ stats, recentInvoices, isAdmin, refresh, refreshing, monthlyTarget, monthlySales, saveMonthlyTarget, savingTarget, onNavigate }) {
  const [targetInput, setTargetInput] = useState(String(monthlyTarget || ''));
  useEffect(() => { setTargetInput(String(monthlyTarget || '')); }, [monthlyTarget]);
  const monthLabel = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date());
  const targetProgress = monthlyTarget > 0 ? (monthlySales / monthlyTarget) * 100 : 0;
  const remainingTarget = Math.max(monthlyTarget - monthlySales, 0);
  const cards = [
    ['Total stores', stats.stores, Building2, 'Registered customer stores', 'number'],
    ['Invoices', stats.invoices, ClipboardList, 'Recorded supply invoices', 'number'],
    ['Monthly sales', money(stats.sales), CreditCard, 'Supplies recorded this month', 'money'],
    ['Monthly collections', money(stats.collections), Wallet, 'Payments received this month', 'money'],
    ['Outstanding', money(stats.outstanding), ArrowDownToLine, isAdmin ? 'Unpaid invoice balances' : 'All stores · balances carried forward', 'money'],
    ['Overdue', money(stats.overdue), AlertCircle, isAdmin ? 'Outstanding past due date' : 'All stores · original due dates retained', 'money']
  ];
  return <><div className="section-title"><div><h2>Business summary</h2><p>Figures update from your CRM records.</p></div><button className="secondary-btn" type="button" onClick={refresh} disabled={refreshing} aria-busy={refreshing}><Activity size={16} className={refreshing ? "refreshing-icon" : ""}/> {refreshing ? "Refreshing…" : "Refresh"}</button></div><section className="monthly-target-panel"><div className="monthly-target-heading"><div><span className="monthly-target-kicker"><Target size={15}/> MONTHLY BUSINESS TARGET</span><h2>{monthLabel}</h2><p>Sales are counted by invoice supply date.</p></div>{isAdmin && <form className="monthly-target-form" onSubmit={e => { e.preventDefault(); saveMonthlyTarget(targetInput); }}><label htmlFor="monthly-business-target">Set monthly target (₦)</label><div><input id="monthly-business-target" type="number" min="0" step="0.01" value={targetInput} onChange={e => setTargetInput(e.target.value)} placeholder="Enter target amount"/><button className="primary-small" type="submit" disabled={savingTarget}>{savingTarget ? 'Saving…' : 'Save target'}</button></div></form>}</div><div className="monthly-target-metrics"><div><span>Monthly target</span><strong>{money(monthlyTarget)}</strong></div><div><span>Sales achieved</span><strong>{money(monthlySales)}</strong></div><div><span>Remaining</span><strong>{money(remainingTarget)}</strong></div><div><span>Achievement</span><strong>{monthlyTarget > 0 ? targetProgress.toFixed(1) + '%' : 'Not set'}</strong></div></div><div className="monthly-target-track"><div style={{ width: Math.min(targetProgress, 100) + '%' }}/></div>{monthlyTarget <= 0 && <p className="monthly-target-hint">The administrator has not entered a target for this month yet.</p>}</section><div className="stats-grid">{cards.map(([label, value, Icon, desc]) => { const destinations = { 'Total stores': 'Stores', 'Invoices': 'Sales & Invoices', 'Monthly sales': 'Sales & Invoices', 'Monthly collections': 'Collections', 'Outstanding': 'Outstanding Stores', 'Overdue': 'Overdue Stores' }; return <button type="button" className="stat-card stat-card-clickable" key={label} onClick={() => onNavigate(destinations[label])} aria-label={`Open ${label} directory`}><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={18}/></div></div><strong>{value}</strong><small>{desc}</small><span className="stat-card-hint">Open directory <span aria-hidden="true">→</span></span></button>; })}</div><div className="panel"><div className="panel-heading"><div><h2>Recent sales invoices</h2><p>Latest invoices entered into the system</p></div><span className="table-count">{recentInvoices.length} records</span></div>{recentInvoices.length ? <div className="table-scroll"><table><thead><tr><th>Record type</th><th>Reference</th><th>Store</th><th>Supply date</th><th className="right">Amount</th></tr></thead><tbody>{recentInvoices.map(row => <tr key={row.id}><td>{row.is_opening_balance ? 'Opening balance' : 'New sale'}</td><td className="invoice-no">{row.invoice_number || '—'}</td><td>{row.stores?.store_name || 'Store'}</td><td>{row.supplied_date || (row.is_opening_balance ? 'Brought forward' : '—')}</td><td className="right amount">{money(row.achievement)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><ClipboardList size={23}/></div><strong>No invoices recorded yet</strong><span>Once the administrator imports or adds sales, they will appear here.</span></div>}</div><div className="info-note"><CheckCircle2 size={18}/><span><strong>Financial tracking is connected.</strong> Outstanding and overdue figures are calculated from invoice-linked collections and due dates.</span></div></>;
}


function StoresManager({ isAdmin, isLimitedAdmin = false, userId, setNotice }) {
  const emptyForm = { store_name: '', contact_person: '', phone: '', email: '', address: '', city: '', lga: '', state: 'Edo', active: true };
  const [stores, setStores] = useState([]);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  async function loadStores() {
    setBusy(true);
    const { data, error } = await supabase.from('stores')
      .select('id,store_name,contact_person,phone,email,address,city,lga,state,active,created_by,profiles!stores_created_by_fkey(full_name)')
      .order('store_name', { ascending: true });
    if (error) setNotice(error.message);
    else setStores(data || []);
    setBusy(false);
  }

  useEffect(() => { loadStores(); }, []);

  function startNew() {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
    setNotice('');
  }

  function startEdit(store) {
    setEditingId(store.id);
    setForm({
      store_name: store.store_name || '', contact_person: store.contact_person || '',
      phone: store.phone || '', email: store.email || '', address: store.address || '',
      city: store.city || '', lga: store.lga || '', state: store.state || 'Edo',
      active: store.active !== false
    });
    setShowForm(true);
    setNotice('');
  }

  async function saveStore(e) {
    e.preventDefault();
    if (!isAdmin && editingId) return;
    setBusy(true);
    setNotice('');
    const payload = {
      store_name: form.store_name.trim(),
      contact_person: form.contact_person.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      city: form.city.trim() || null,
      lga: form.lga.trim() || null,
      state: form.state.trim() || 'Edo'
    };
    const result = editingId
      ? await supabase.from('stores').update({ ...payload, active: form.active }).eq('id', editingId)
      : (isAdmin || isLimitedAdmin)
        ? await supabase.from('stores').insert({ ...payload, active: true, created_by: userId })
        : await supabase.rpc('register_store_for_representative', { p_store: payload });
    if (result.error) {
      setNotice(result.error.message);
      setBusy(false);
      return;
    }
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
    await loadStores();
    setNotice(editingId ? 'Store details updated.' : (isAdmin || isLimitedAdmin) ? 'New store added.' : 'Store registered and assigned to your account.');
  }

  async function toggleActive(store) {
    if (!isAdmin) return;
    const { error } = await supabase.from('stores').update({ active: !store.active }).eq('id', store.id);
    if (error) setNotice(error.message);
    else {
      setNotice(store.active ? 'Store marked inactive.' : 'Store reactivated.');
      await loadStores();
    }
  }

  async function deleteStores(targetStores) {
    if (!isAdmin || busy || !targetStores.length) return;
    const ids = targetStores.map(store => store.id);
    const names = targetStores.map(store => store.store_name);
    const confirmed = window.confirm('PERMANENTLY DELETE ' + targetStores.length + ' store(s): ' + names.slice(0,5).join(', ') + (names.length > 5 ? ', and ' + (names.length - 5) + ' more' : '') + '? Their invoices, payments, visits, activities, follow-ups, assignments and aliases will also be permanently deleted. Import history will be kept but detached from these stores. This cannot be undone.');
    if (!confirmed) return;
    setBusy(true);
    setNotice('');
    const { data, error } = await supabase.rpc('admin_delete_stores', { p_store_ids: ids });
    if (error) {
      setNotice('Store deletion failed: ' + error.message);
    } else {
      setSelectedIds([]);
      setNotice('Deleted ' + Number(data || 0) + ' store(s), including their linked sales, payments and activity records.');
    }
    await loadStores();
    setBusy(false);
  }

  async function deleteStore(store) {
    await deleteStores([store]);
  }

  const filtered = stores.filter(s => [s.store_name,s.contact_person,s.phone,s.city,s.lga]
    .some(v => String(v || '').toLowerCase().includes(search.toLowerCase())));

  return <div className="stores-workspace store-directory-workspace">
    <div className="section-title">
      <div><h2>Store directory</h2><p>{isAdmin ? 'Add and maintain your supermarket and KAM store records.' : isLimitedAdmin ? 'Add new stores and view all registered store records.' : 'Register new stores and manage the stores assigned to your sales account.'}</p></div>
      <div className="store-actions"><button className="secondary-btn" onClick={loadStores}>Refresh</button><button className="primary-small" onClick={startNew}><Plus size={15}/> Add store</button></div>
    </div>
    {showForm && !editingId && <form className="panel store-form" onSubmit={saveStore}>
      <div className="panel-heading"><div><h2>{editingId ? 'Edit store details' : 'Add a new store'}</h2><p>Enter the supermarket or KAM store information.</p></div><button type="button" className="icon-btn" onClick={() => setShowForm(false)}><X size={18}/></button></div>
      <div className="store-form-grid">
        <label>Store name *<input required value={form.store_name} onChange={e => setForm({...form,store_name:e.target.value})} placeholder="e.g. ABC Supermarket"/></label>
        <label>Contact person<input value={form.contact_person} onChange={e => setForm({...form,contact_person:e.target.value})} placeholder="Contact name"/></label>
        <label>Phone number<input value={form.phone} onChange={e => setForm({...form,phone:e.target.value})} placeholder="080…"/></label>
        <label>Email address<input type="email" value={form.email} onChange={e => setForm({...form,email:e.target.value})} placeholder="Optional"/></label>
        <label>City / Town<input value={form.city} onChange={e => setForm({...form,city:e.target.value})} placeholder="Benin City"/></label>
        <label>Local Government Area<input value={form.lga} onChange={e => setForm({...form,lga:e.target.value})} placeholder="Oredo"/></label>
        <label>State<input value={form.state} onChange={e => setForm({...form,state:e.target.value})}/></label>
        <label className="wide-field">Address<input value={form.address} onChange={e => setForm({...form,address:e.target.value})} placeholder="Street address"/></label>
      </div>
      <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setShowForm(false)}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save store'}</button></div>
</form>}
    <div className="panel">
      <div className="panel-heading"><div><h2>Registered stores</h2><p>{isAdmin ? 'Select one or more stores to delete them and their linked records.' : 'View registered store details. Existing records cannot be changed here.'}</p></div><div className="store-actions"><span className="table-count">{filtered.length} stores</span>{isAdmin && <button className="danger-btn" disabled={busy || selectedIds.length===0} onClick={() => deleteStores(filtered.filter(store => selectedIds.includes(store.id)))}>Delete selected ({selectedIds.length})</button>}</div></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search store, contact, phone or town…"/></div>
      {busy && stores.length === 0 ? <div className="empty-state">Loading stores…</div> : filtered.length ? <div className="table-scroll"><table><thead><tr>{isAdmin && <th><input type="checkbox" aria-label="Select all visible stores" checked={filtered.length>0 && filtered.every(store => selectedIds.includes(store.id))} onChange={e => setSelectedIds(e.target.checked ? Array.from(new Set([...selectedIds,...filtered.map(store=>store.id)])) : selectedIds.filter(id=>!filtered.some(store=>store.id===id)))}/></th>}<th>Store</th><th>Contact</th><th>Phone</th><th>Location</th><th>Added by</th><th>Status</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>{filtered.map(store => <Fragment key={store.id}><tr>{isAdmin && <td><input type="checkbox" aria-label={'Select '+store.store_name} checked={selectedIds.includes(store.id)} onChange={e => setSelectedIds(e.target.checked ? [...selectedIds,store.id] : selectedIds.filter(id=>id!==store.id))}/></td>}<td className="invoice-no">{store.store_name}</td><td>{store.contact_person || '—'}</td><td>{store.phone || '—'}</td><td>{[store.city,store.lga,store.state].filter(Boolean).join(', ') || store.address || '—'}</td><td>{store.profiles?.full_name || '—'}</td><td><span className={store.active ? 'status-active' : 'status-inactive'}>{store.active ? 'Active' : 'Inactive'}</span></td>{isAdmin && <td><div className="row-actions"><button onClick={() => startEdit(store)}>{editingId === store.id && showForm ? 'Editing' : 'Edit'}</button><button onClick={() => toggleActive(store)}>{store.active ? 'Deactivate' : 'Reactivate'}</button><button className="danger-btn" disabled={busy} onClick={() => deleteStore(store)}>Delete</button></div></td>}</tr>{showForm && editingId === store.id && <tr className="store-inline-editor"><td colSpan={isAdmin ? 8 : 6}><form className="panel store-form" onSubmit={saveStore}>
      <div className="panel-heading"><div><h2>{editingId ? 'Edit store details' : 'Add a new store'}</h2><p>Enter the supermarket or KAM store information.</p></div><button type="button" className="icon-btn" onClick={() => setShowForm(false)}><X size={18}/></button></div>
      <div className="store-form-grid">
        <label>Store name *<input required value={form.store_name} onChange={e => setForm({...form,store_name:e.target.value})} placeholder="e.g. ABC Supermarket"/></label>
        <label>Contact person<input value={form.contact_person} onChange={e => setForm({...form,contact_person:e.target.value})} placeholder="Contact name"/></label>
        <label>Phone number<input value={form.phone} onChange={e => setForm({...form,phone:e.target.value})} placeholder="080…"/></label>
        <label>Email address<input type="email" value={form.email} onChange={e => setForm({...form,email:e.target.value})} placeholder="Optional"/></label>
        <label>City / Town<input value={form.city} onChange={e => setForm({...form,city:e.target.value})} placeholder="Benin City"/></label>
        <label>Local Government Area<input value={form.lga} onChange={e => setForm({...form,lga:e.target.value})} placeholder="Oredo"/></label>
        <label>State<input value={form.state} onChange={e => setForm({...form,state:e.target.value})}/></label>
        <label className="wide-field">Address<input value={form.address} onChange={e => setForm({...form,address:e.target.value})} placeholder="Street address"/></label>
      </div>
      <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setShowForm(false)}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save store'}</button></div>
</form></td></tr>}</Fragment>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Store size={23}/></div><strong>{search ? 'No matching stores' : 'No stores added yet'}</strong><span>{search ? 'Try another search.' : isAdmin ? 'Use Add store to register your first supermarket or KAM store.' : 'No stores are assigned to your account yet.'}</span></div>}

    </div>
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>Store records are kept separate from sales.</strong> The same supermarket can have many invoices without creating duplicate store profiles.</span></div>
  </div>;
}


function InvoicesManager({ isAdmin, setNotice }) {
  const blank = { store_id: '', invoice_number: '', supplied_date: '', target: '', achievement: '', credit_days: '21', due_date: '', notes: '' };
  const [rows, setRows] = useState([]);
  const [stores, setStores] = useState([]);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadInvoices() {
    setBusy(true);
    const [invoiceResult, storeResult, reportResult] = await Promise.all([
      supabase.from('sales_invoices')
        .select('id,store_id,invoice_number,supplied_date,target,achievement,credit_days,due_date,notes,is_opening_balance,report_period,stores(store_name)')
        .order('supplied_date', { ascending: false }),
      supabase.from('stores').select('id,store_name').order('store_name'),
      supabase.from('invoice_financial_report')
        .select('invoice_id,total_collected,outstanding,record_amount,is_opening_balance')
    ]);
    if (invoiceResult.error || storeResult.error || reportResult.error) {
      setNotice([invoiceResult.error, storeResult.error, reportResult.error].filter(Boolean).map(e => e.message).join(' · '));
    } else {
      const financialByInvoice = new Map(
        (reportResult.data || []).map(item => [item.invoice_id, item])
      );
      setRows((invoiceResult.data || []).map(invoice => {
        const financial = financialByInvoice.get(invoice.id);
        const totalPaid = Number(financial?.total_collected || 0);
        const outstanding = Number(financial?.outstanding ?? invoice.achievement ?? 0);
        return {
          ...invoice,
          record_amount: Number(financial?.record_amount ?? invoice.achievement ?? 0),
          is_opening_balance: Boolean(invoice.is_opening_balance || financial?.is_opening_balance),
          total_paid: totalPaid,
          outstanding_balance: outstanding,
          payment_status: outstanding <= 0 ? 'Paid' : totalPaid > 0 ? 'Part-paid' : 'Unpaid'
        };
      }));
      setStores(storeResult.data || []);
    }
    setBusy(false);
  }

  useEffect(() => { loadInvoices(); }, []);

  function newInvoice() {
    setEditingId(null);
    setForm(blank);
    setShowForm(true);
    setNotice('');
  }

  function editInvoice(row) {
    setEditingId(row.id);
    setForm({
      store_id: row.store_id || '',
      invoice_number: row.invoice_number || '',
      supplied_date: row.supplied_date || '',
      target: row.target ?? '',
      achievement: row.achievement ?? '',
      credit_days: String(row.credit_days ?? 21),
      due_date: row.due_date || '',
      notes: row.notes || ''
    });
    setShowForm(true);
    setNotice('');
  }

  async function saveInvoice(e) {
    e.preventDefault();
    if (!isAdmin) return;
    if (!form.store_id) { setNotice('Please select a store.'); return; }
    setBusy(true);
    setNotice('');
    const payload = {
      store_id: form.store_id,
      invoice_number: form.invoice_number.trim() || null,
      supplied_date: form.supplied_date,
      target: Number(form.target || 0),
      achievement: Number(form.achievement || 0),
      credit_days: Number(form.credit_days || 21),
      due_date: form.due_date || null,
      notes: form.notes.trim() || null
    };
    const result = editingId
      ? await supabase.from('sales_invoices').update(payload).eq('id', editingId)
      : await supabase.from('sales_invoices').insert(payload);
    if (result.error) {
      setNotice(result.error.message);
      setBusy(false);
      return;
    }
    setShowForm(false);
    setEditingId(null);
    setForm(blank);
    await loadInvoices();
    setNotice(editingId ? 'Invoice updated successfully.' : 'Sales invoice saved successfully.');
  }

  async function deleteInvoice(row) {
    if (!isAdmin) return;
    const label = row.invoice_number || row.supplied_date || 'this invoice';
    if (!window.confirm('Delete ' + label + '? This cannot be undone.')) return;
    setBusy(true);
    const { error } = await supabase.from('sales_invoices').delete().eq('id', row.id);
    if (error) setNotice(error.message);
    else {
      setNotice('Invoice deleted.');
      await loadInvoices();
    }
    setBusy(false);
  }

  const filtered = rows.filter(r => [
    r.invoice_number, r.stores?.store_name, r.supplied_date, r.report_period, r.is_opening_balance ? 'opening balance brought forward' : 'new sale'
  ].some(v => String(v || '').toLowerCase().includes(search.toLowerCase())));

  return <div className="stores-workspace sales-invoices-workspace">
    <div className="section-title">
      <div><h2>Sales invoices</h2><p>{isAdmin ? 'Record and maintain official supplies to each store.' : 'View invoices for stores assigned to you.'}</p></div>
      <div className="store-actions"><button className="secondary-btn" onClick={loadInvoices}>Refresh</button>{isAdmin && <button className="primary-small" onClick={newInvoice}><Plus size={15}/> Add invoice</button>}</div>
    </div>
    {showForm && isAdmin && !editingId && <form className="panel store-form" onSubmit={saveInvoice}>
      <div className="panel-heading"><div><h2>{editingId ? 'Edit sales invoice' : 'Add sales invoice'}</h2><p>Each supply is recorded as a separate invoice under the selected store.</p></div><button type="button" className="icon-btn" onClick={() => setShowForm(false)}><X size={18}/></button></div>
      <div className="store-form-grid">
        <label>Store / KAM account *<select required value={form.store_id} onChange={e => setForm({...form,store_id:e.target.value})}><option value="">Select a store</option>{stores.map(s => <option key={s.id} value={s.id}>{s.store_name}</option>)}</select></label>
        <label>Invoice number<input value={form.invoice_number} onChange={e => setForm({...form,invoice_number:e.target.value})} placeholder="Invoice reference"/></label>
        <label>Supply date *<input type="date" required value={form.supplied_date} onChange={e => setForm({...form,supplied_date:e.target.value})}/></label>
        <label>Credit days<input type="number" min="0" step="1" value={form.credit_days} onChange={e => setForm({...form,credit_days:e.target.value})}/></label>
        <label>Sales target (₦)<input type="number" min="0" step="0.01" value={form.target} onChange={e => setForm({...form,target:e.target.value})} placeholder="0.00"/></label>
        <label>Achievement / invoice amount (₦) *<input type="number" min="0" step="0.01" required value={form.achievement} onChange={e => setForm({...form,achievement:e.target.value})} placeholder="Amount supplied"/></label>
        <label>Due date (optional)<input type="date" value={form.due_date} onChange={e => setForm({...form,due_date:e.target.value})}/></label>
        <label className="wide-field">Notes<input value={form.notes} onChange={e => setForm({...form,notes:e.target.value})} placeholder="Optional supply notes"/></label>
      </div>
      <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setShowForm(false)}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save invoice'}</button></div>
    </form>}
    <div className="panel">
      <div className="panel-heading"><div><h2>Recorded supplies</h2><p>Invoices remain separate, even when a store has multiple supplies.</p></div><span className="table-count">{filtered.length} invoices</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search invoice, store or supply date…"/></div>
      {busy && rows.length === 0 ? <div className="empty-state">Loading invoices…</div> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Store</th><th>Supply date</th><th>Due date</th><th className="right">Target</th><th className="right">Achievement</th><th className="right">Total Paid</th><th className="right">Outstanding Balance</th><th>Payment Status</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>{filtered.map(row => <Fragment key={row.id}><tr className={editingId === row.id ? 'invoice-row-editing' : ''}><td className="invoice-no">{row.invoice_number || '—'}</td><td>{row.stores?.store_name || 'Store'}</td><td>{row.supplied_date || '—'}</td><td>{row.due_date || '—'}</td><td className="right">{money(row.target)}</td><td className="right amount">{money(row.is_opening_balance ? 0 : row.achievement)}</td><td className="right">{money(row.total_paid)}</td><td className="right amount">{money(row.outstanding_balance)}</td><td><span className={row.payment_status === 'Paid' ? 'status-active' : row.payment_status === 'Part-paid' ? 'status-inactive' : 'status-inactive'}>{row.payment_status}</span></td>{isAdmin && <td><div className="row-actions"><button onClick={() => editInvoice(row)}>Edit</button><button className="danger-action" onClick={() => deleteInvoice(row)}>Delete</button></div></td>}</tr>{editingId === row.id && isAdmin && <tr className="invoice-inline-edit-row"><td colSpan={10}><form className="invoice-inline-edit-form" onSubmit={saveInvoice}><div className="panel-heading"><div><h3>Edit invoice — {row.stores?.store_name || 'Selected store'}</h3><p>Update this invoice here, directly below its row.</p></div><button type="button" className="icon-btn" onClick={() => {setShowForm(false);setEditingId(null);setForm(blank);}}><X size={18}/></button></div><div className="store-form-grid"><label>Store / KAM account *<select required value={form.store_id} onChange={e => setForm({...form,store_id:e.target.value})}><option value="">Select a store</option>{stores.map(s => <option key={s.id} value={s.id}>{s.store_name}</option>)}</select></label><label>Invoice number<input value={form.invoice_number} onChange={e => setForm({...form,invoice_number:e.target.value})} placeholder="Invoice reference"/></label><label>Supply date *<input type="date" required value={form.supplied_date} onChange={e => setForm({...form,supplied_date:e.target.value})}/></label><label>Credit days<input type="number" min="0" step="1" value={form.credit_days} onChange={e => setForm({...form,credit_days:e.target.value})}/></label><label>Sales target (₦)<input type="number" min="0" step="0.01" value={form.target} onChange={e => setForm({...form,target:e.target.value})} placeholder="0.00"/></label><label>Achievement / invoice amount (₦) *<input type="number" min="0" step="0.01" required value={form.achievement} onChange={e => setForm({...form,achievement:e.target.value})} placeholder="Amount supplied"/></label><label>Due date (optional)<input type="date" value={form.due_date} onChange={e => setForm({...form,due_date:e.target.value})}/></label><label className="wide-field">Notes<input value={form.notes} onChange={e => setForm({...form,notes:e.target.value})} placeholder="Optional supply notes"/></label></div><div className="form-footer"><button type="button" className="secondary-btn" onClick={() => {setShowForm(false);setEditingId(null);setForm(blank);}}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Update invoice'}</button></div></form></td></tr>}</Fragment>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><ClipboardList size={23}/></div><strong>{search ? 'No matching invoices' : 'No sales invoices recorded yet'}</strong><span>{search ? 'Try another search.' : isAdmin ? 'Use Add invoice to record your first supply.' : 'Invoices for your assigned stores will appear here.'}</span></div>}
    </div>
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>Credit terms are supported.</strong> New invoices default to 21 credit days. If you leave the due date blank, the database calculates it from the supply date. You can enter a different due date for historical invoices.</span></div>
  </div>;
}


function CollectionsManager({ isAdmin, isLimitedAdmin, setNotice }) {
  const canRecord = isAdmin || isLimitedAdmin;
  const blank = { store_id: '', amount: '', payment_date: '', method: 'Bank transfer', reference: '', notes: '' };
  const [rows, setRows] = useState([]);
  const [stores, setStores] = useState([]);
  const [storeBalances, setStoreBalances] = useState({});
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [editingOriginalAmount, setEditingOriginalAmount] = useState(0);
  const [editingOriginalStoreId, setEditingOriginalStoreId] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dateEdits, setDateEdits] = useState({});
  const currentLagosMonth = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Africa/Lagos' }).format(new Date());
  const [selectedCollectionMonth, setSelectedCollectionMonth] = useState(currentLagosMonth);

  async function loadCollections() {
    if (busy) return;
    setBusy(true);
    try {
      const [paymentResult, storeResult, balanceResult] = await Promise.all([
        supabase.from('collections')
          .select('id,receipt_group,invoice_id,amount,payment_date,reference,method,notes,created_by,profiles!collections_created_by_fkey(full_name),sales_invoices(store_id,invoice_number,achievement,stores(id,store_name)))')
          .order('payment_date', { ascending: false }),
        supabase.from('stores').select('id,store_name').order('store_name'),
        supabase.from('invoice_financial_report').select('store_id,outstanding')
      ]);

      const errors = [];
      if (storeResult.error) {
        errors.push('Stores: ' + storeResult.error.message);
      } else {
        setStores(storeResult.data || []);
      }

      if (balanceResult.error) {
        errors.push('Balances: ' + balanceResult.error.message);
      } else {
        const balances = {};
        for (const item of (balanceResult.data || [])) {
          balances[item.store_id] = (balances[item.store_id] || 0) + Number(item.outstanding || 0);
        }
        setStoreBalances(balances);
      }

      if (paymentResult.error) {
        errors.push('Payment history: ' + paymentResult.error.message);
      } else {
        const grouped = new Map();
        for (const payment of (paymentResult.data || [])) {
          const key = payment.receipt_group || payment.id;
          const storeId = payment.sales_invoices?.store_id || payment.sales_invoices?.stores?.id || '';
          const storeName = payment.sales_invoices?.stores?.store_name || 'Store';
          if (!grouped.has(key)) grouped.set(key, {
            id: key, receipt_group: payment.receipt_group, store_id: storeId, store_name: storeName,
            payment_date: payment.payment_date, method: payment.method, reference: payment.reference,
            notes: payment.notes, created_by: payment.created_by, recorded_by: payment.profiles?.full_name || 'Unknown admin', amount: 0, invoice_names: [], allocation_ids: []
          });
          const group = grouped.get(key);
          group.amount += Number(payment.amount || 0);
          group.invoice_names.push(payment.sales_invoices?.invoice_number || 'Unnumbered invoice');
          group.allocation_ids.push(payment.id);
        }
        setRows(Array.from(grouped.values()).sort((a,b) => String(b.payment_date || '').localeCompare(String(a.payment_date || ''))));
      }

      setNotice(errors.length
        ? 'Collections refreshed with some issues. ' + errors.join(' | ')
        : 'Collections refreshed successfully.');
    } catch (error) {
      setNotice('Could not refresh collections: ' + (error?.message || 'Please check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { loadCollections(); }, []);

  function closeEditor() {
    setShowForm(false);
    setEditingId(null);
    setEditingOriginalAmount(0);
    setEditingOriginalStoreId('');
    setForm(blank);
  }

  function startNew() {
    setEditingId(null);
    setEditingOriginalAmount(0);
    setEditingOriginalStoreId('');
    setForm({ ...blank, payment_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) });
    setShowForm(true);
    setNotice('');
  }

  function editPayment(row) {
    if (!row.receipt_group) {
      setNotice('This is an older invoice-linked payment. Delete it and record it again by store if you need to change it.');
      return;
    }
    setEditingId(row.receipt_group);
    setEditingOriginalAmount(Number(row.amount || 0));
    setEditingOriginalStoreId(row.store_id || '');
    setForm({
      store_id: row.store_id || '',
      amount: String(row.amount),
      payment_date: row.payment_date || '',
      method: row.method || 'Bank transfer',
      reference: row.reference || '',
      notes: row.notes || ''
    });
    setShowForm(true);
    setNotice('');
  }

  async function savePayment(e) {
    e.preventDefault();
    if (!canRecord || (editingId && !isAdmin)) return;
    if (!form.store_id) { setNotice('Please select the store making this payment.'); return; }
    if (!(Number(form.amount) > 0)) { setNotice('Enter a payment amount greater than zero.'); return; }
    const wasEditing = Boolean(editingId);
    setBusy(true);
    setNotice('');
    const { error } = await supabase.rpc('record_store_payment', {
      p_store_id: form.store_id,
      p_amount: Number(form.amount),
      p_payment_date: form.payment_date,
      p_method: form.method || null,
      p_reference: form.reference.trim() || null,
      p_notes: form.notes.trim() || null,
      p_receipt_group: editingId
    });
    if (error) {
      setNotice(error.message);
      setBusy(false);
      return;
    }
    closeEditor();
    await loadCollections();
    setNotice(wasEditing ? 'Store payment updated and reallocated to the oldest outstanding invoices.' : 'Payment recorded. It was automatically allocated to the store’s oldest outstanding invoices.');
  }

  async function saveImportedPaymentDate(row) {
    if (!isAdmin) return;
    const paymentDate = dateEdits[row.id] || row.payment_date || '';
    if (!paymentDate) { setNotice('Choose the actual payment date first.'); return; }
    if (row.allocation_ids.length !== 1) { setNotice('This imported payment has multiple allocations and needs manual review.'); return; }
    setBusy(true);
    const { error } = await supabase.from('collections').update({ payment_date: paymentDate }).eq('id', row.allocation_ids[0]);
    if (error) setNotice('Could not update payment date: ' + error.message);
    else { setNotice('Payment date updated successfully.'); await loadCollections(); }
    setBusy(false);
  }

  async function deletePayment(row) {
    if (!isAdmin) return;
    if (!window.confirm('Delete this store payment? The allocated invoice balances will increase.')) return;
    setBusy(true);
    const result = row.receipt_group
      ? await supabase.from('collections').delete().eq('receipt_group', row.receipt_group)
      : await supabase.from('collections').delete().eq('id', row.id);
    if (result.error) setNotice(result.error.message);
    else {
      setNotice('Payment deleted. Invoice balances recalculated.');
      await loadCollections();
    }
    setBusy(false);
  }

  const currentMonthRows = rows.filter(r => String(r.payment_date || '').startsWith(currentLagosMonth));
  const filtered = currentMonthRows.filter(r => [
    r.store_name, r.reference, r.method, r.payment_date, ...r.invoice_names
  ].some(v => String(v || '').toLowerCase().includes(search.toLowerCase())));
  const total = filtered.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const collectionMonthOptions = [...new Set([
    '2026-12',
    currentLagosMonth,
    ...rows.map(row => String(row.payment_date || '').slice(0, 7)).filter(month => /^\d{4}-\d{2}$/.test(month))
  ])].sort((a, b) => b.localeCompare(a));
  const monthlyCollectionRows = rows.filter(row => String(row.payment_date || '').startsWith(selectedCollectionMonth));
  const monthlyCollectionTotal = monthlyCollectionRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const selectedMonthLabel = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(selectedCollectionMonth + '-01T12:00:00'));
  const selectedBalance = Math.max(0, Number(storeBalances[form.store_id] || 0) + (
    editingId && form.store_id === editingOriginalStoreId ? editingOriginalAmount : 0
  ));

  return <div className="stores-workspace customer-collections-workspace">
    <div className="section-title">
      <div><h2>Customer collections</h2><p>{canRecord ? 'Record a payment using the store name. The CRM allocates it to the oldest unpaid invoices first.' : 'View payments recorded for your assigned stores.'}</p></div>
      <div className="store-actions"><button type="button" className="secondary-btn" onClick={loadCollections} disabled={busy} aria-busy={busy}><Activity size={16} className={busy ? "refreshing-icon" : ""}/>{busy ? "Refreshing…" : "Refresh"}</button>{canRecord && <button className="primary-small" onClick={startNew}><Plus size={15}/> Record payment</button>}</div>
    </div>
    {showForm && canRecord && <div className="panel collection-editor-panel">
      <form className="invoice-inline-edit-form" onSubmit={savePayment}>
        <div className="panel-heading"><div><h3>{editingId ? 'Edit store payment' : 'Record store payment'}</h3><p>Choose any registered store. Its outstanding balance appears beside the amount you enter.</p></div><button type="button" className="icon-btn" onClick={closeEditor}><X size={18}/></button></div>
        <div className="store-form-grid">
          <label className="wide-field">Paying Store *
            <select required value={form.store_id} onChange={e => setForm({...form,store_id:e.target.value})}>
              <option value="">Select the paying store</option>
              {stores.map(store => <option key={store.id} value={store.id}>{store.store_name}</option>)}
            </select>
          </label>
          <div className="collection-payment-entry wide-field">
            <div className="collection-balance-card">
              <small>Outstanding balance</small>
              <strong>{form.store_id ? moneyExact(selectedBalance) : '—'}</strong>
              <span>{form.store_id ? (stores.find(store => store.id === form.store_id)?.store_name || 'Selected store') : 'Select a paying store to view its balance'}</span>
            </div>
            <label>Amount Paid (₦) *
              <input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e => setForm({...form,amount:e.target.value})} placeholder="Enter amount paid"/>
            </label>
          </div>
          <label>Payment date *<input type="date" required value={form.payment_date} onChange={e => setForm({...form,payment_date:e.target.value})}/></label>
          <label>Payment method<select value={form.method} onChange={e => setForm({...form,method:e.target.value})}><option>Bank transfer</option><option>Cash</option><option>POS</option><option>Cheque</option><option>Other</option></select></label>
          <label>Payment reference<input value={form.reference} onChange={e => setForm({...form,reference:e.target.value})} placeholder="Transfer / receipt reference"/></label>
          <label className="wide-field">Notes<input value={form.notes} onChange={e => setForm({...form,notes:e.target.value})} placeholder="Optional notes"/></label>
        </div>
        <div className="form-footer"><button type="button" className="secondary-btn" onClick={closeEditor}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Update payment' : 'Save payment'}</button></div>
      </form>
    </div>}
    <div className="panel">
      <div className="panel-heading"><div><h2>Payment records</h2><p>Showing payments received in January 2027. Older payments remain available in Monthly Collections.</p></div><span className="table-count">{filtered.length} payments</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search store, date or reference…"/></div>
      {busy && rows.length === 0 ? <div className="empty-state">Loading payments…</div> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Payment date</th><th>Store Name</th><th>Allocated invoices</th><th>Method / Reference</th><th>Recorded by</th><th className="right">Amount received</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>{filtered.map(row => <tr key={row.id} className={editingId === row.receipt_group ? 'invoice-row-editing' : ''}><td>{row.payment_date || '—'}</td><td><strong>{row.store_name}</strong></td><td>{row.invoice_names.length} invoice(s)</td><td>{row.method || '—'}<br/><small>{row.reference || '—'}</small></td><td><strong>{row.recorded_by}</strong></td><td className="right amount">{money(row.amount)}</td>{isAdmin && <td><div className="row-actions">{row.receipt_group ? <button onClick={() => editPayment(row)}>{editingId === row.receipt_group ? 'Editing' : 'Edit'}</button> : <><input aria-label="Actual payment date" type="date" value={dateEdits[row.id] ?? row.payment_date ?? ''} onChange={e => setDateEdits(old => ({...old,[row.id]:e.target.value}))}/><button disabled={busy} onClick={() => saveImportedPaymentDate(row)}>Save date</button></>}<button className="danger-action" onClick={() => deletePayment(row)}>Delete</button></div></td>}</tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Wallet size={23}/></div><strong>{search ? 'No matching payments' : 'No payments recorded yet'}</strong><span>{search ? 'Try another search.' : isAdmin ? 'Use Record payment to enter a customer collection.' : 'Payments for your assigned stores will appear here.'}</span></div>}
      {filtered.length > 0 && <div className="collection-total"><span>Total in this list</span><strong>{money(total)}</strong></div>}
    </div>
    <div className="panel monthly-collections-panel">
      <div className="panel-heading"><div><h2>Monthly Collections</h2><p>Check the total payments received in any month using the actual payment dates.</p></div>
        <label className="monthly-collection-select">Select month
          <select value={selectedCollectionMonth} onChange={event => setSelectedCollectionMonth(event.target.value)}>
            {collectionMonthOptions.map(month => <option key={month} value={month}>{new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(month + '-01T12:00:00'))}</option>)}
          </select>
        </label>
      </div>
      <div className="store-year-summary">
        <div><span>Total collected — {selectedMonthLabel}</span><strong>{moneyExact(monthlyCollectionTotal)}</strong><small>Based only on recorded payment dates</small></div>
        <div><span>Payment receipts</span><strong>{monthlyCollectionRows.length}</strong><small>Receipts recorded for this month</small></div>
      </div>
      {monthlyCollectionRows.length > 0 ? <div className="table-scroll"><table><thead><tr><th>Payment date</th><th>Store</th><th>Method / Reference</th><th>Recorded by</th><th className="right">Amount received</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>
        {monthlyCollectionRows.map(row => <tr key={row.id}><td>{row.payment_date || '—'}</td><td><strong>{row.store_name}</strong></td><td>{row.method || '—'}<br/><small>{row.reference || '—'}</small></td><td><strong>{row.recorded_by}</strong></td><td className="right amount">{moneyExact(row.amount)}</td>{isAdmin && <td><button className="danger-action" disabled={busy} onClick={() => deletePayment(row)}>Delete</button></td>}</tr>)}
      </tbody></table></div> : <div className="empty-state"><strong>No collections recorded for {selectedMonthLabel}</strong><span>When payments with dates in this month are recorded, they will appear here.</span></div>}
    </div>
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>Automatic payment allocation.</strong> A store payment is applied to its oldest unpaid invoice first, then to the next oldest invoice if money remains. Payments cannot exceed the store’s total outstanding balance.</span></div>
  </div>;
}




function QuarterlyStoreRankingBoard({ setNotice }) {
  const lagosYear = Number(new Intl.DateTimeFormat('en-CA', { year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date()));
  const lagosMonth = Number(new Intl.DateTimeFormat('en-CA', { month: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date()));
  const [stores, setStores] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [selectedYear, setSelectedYear] = useState(lagosYear);
  const [selectedQuarter, setSelectedQuarter] = useState(Math.floor((lagosMonth - 1) / 3) + 1);
  const [busy, setBusy] = useState(false);

  async function fetchAllRows(table, columns, orderColumn) {
    const all = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from(table).select(columns)
        .order(orderColumn, { ascending: true }).range(offset, offset + pageSize - 1);
      if (error) throw error;
      const batch = data || [];
      all.push(...batch);
      if (batch.length < pageSize) break;
    }
    return all;
  }

  async function loadRankingData() {
    setBusy(true);
    setNotice('');
    try {
      const [storeRows, invoiceRows, paymentRows] = await Promise.all([
        supabase.from('stores').select('id,store_name,city,lga,state').order('store_name'),
        fetchAllRows('sales_invoices', 'id,store_id,invoice_number,supplied_date,achievement,due_date,credit_days,is_opening_balance', 'supplied_date'),
        fetchAllRows('collections', 'id,invoice_id,amount,payment_date', 'payment_date')
      ]);
      if (storeRows.error) throw storeRows.error;
      setStores(storeRows.data || []);
      setInvoices(invoiceRows || []);
      setPayments(paymentRows || []);
    } catch (error) {
      setNotice('Could not load quarterly store ranking: ' + (error.message || 'Please try again.'));
      setStores([]);
      setInvoices([]);
      setPayments([]);
    }
    setBusy(false);
  }

  useEffect(() => { loadRankingData(); }, []);

  const quarterRange = useMemo(() => {
    const startMonth = (selectedQuarter - 1) * 3;
    const start = new Date(Date.UTC(selectedYear, startMonth, 1)).toISOString().slice(0, 10);
    const end = new Date(Date.UTC(selectedYear, startMonth + 3, 0)).toISOString().slice(0, 10);
    return { start, end };
  }, [selectedYear, selectedQuarter]);

  const ranking = useMemo(() => {
    const paymentMap = new Map();
    const undatedPaymentMap = new Map();
    for (const payment of payments) {
      if (!payment.invoice_id) continue;
      if (!payment.payment_date) {
        undatedPaymentMap.set(payment.invoice_id, (undatedPaymentMap.get(payment.invoice_id) || 0) + Number(payment.amount || 0));
        continue;
      }
      if (payment.payment_date > quarterRange.end) continue;
      const rows = paymentMap.get(payment.invoice_id) || [];
      rows.push(payment);
      paymentMap.set(payment.invoice_id, rows);
    }
    const byStore = new Map();
    for (const store of stores) byStore.set(store.id, {
      store, purchases: 0, paid: 0, outstanding: 0, paymentScoreValue: 0,
      averageClearDaysValue: 0, fullyClearedInvoiceValue: 0, invoiceCount: 0
    });
    const quarterInvoices = invoices.filter(invoice =>
      !invoice.is_opening_balance && invoice.supplied_date &&
      invoice.supplied_date >= quarterRange.start && invoice.supplied_date <= quarterRange.end &&
      Number(invoice.achievement || 0) > 0
    );
    for (const invoice of quarterInvoices) {
      const row = byStore.get(invoice.store_id);
      if (!row) continue;
      const amount = Number(invoice.achievement || 0);
      const paymentRows = (paymentMap.get(invoice.id) || []).slice().sort((a,b) => String(a.payment_date).localeCompare(String(b.payment_date)));
      let datedPaid = 0;
      let fullyPaidDate = '';
      for (const payment of paymentRows) {
        datedPaid += Number(payment.amount || 0);
        if (!fullyPaidDate && datedPaid >= amount) fullyPaidDate = payment.payment_date;
      }
      // Undated imported payments count toward the account balance, but cannot prove payment speed.
      const undatedPaid = undatedPaymentMap.get(invoice.id) || 0;
      const paid = datedPaid + undatedPaid;
      const paidAmount = Math.min(amount, paid);
      const datedPaidRatio = Math.min(amount, datedPaid) / amount;
      const endDate = fullyPaidDate || quarterRange.end;
      const days = Math.max(0, Math.floor((Date.parse(endDate + 'T00:00:00Z') - Date.parse(invoice.supplied_date + 'T00:00:00Z')) / 86400000));
      const allowedDays = Math.max(1, Number(invoice.credit_days || (invoice.due_date
        ? Math.round((Date.parse(invoice.due_date + 'T00:00:00Z') - Date.parse(invoice.supplied_date + 'T00:00:00Z')) / 86400000)
        : 21)) || 21);
      const timeliness = days <= allowedDays ? 1 : Math.max(0, 1 - ((days - allowedDays) / 90));
      row.purchases += amount;
      row.paid += paidAmount;
      row.outstanding += Math.max(0, amount - paidAmount);
      row.paymentScoreValue += amount * datedPaidRatio * timeliness;
      row.invoiceCount += 1;
      if (fullyPaidDate) {
        row.averageClearDaysValue += amount * days;
        row.fullyClearedInvoiceValue += amount;
      }
    }
    const maxPurchases = Math.max(0, ...[...byStore.values()].map(row => row.purchases));
    return [...byStore.values()].filter(row => row.purchases > 0).map(row => {
      const purchaseScore = maxPurchases > 0 ? (row.purchases / maxPurchases) * 100 : 0;
      const paymentScore = row.purchases > 0 ? (row.paymentScoreValue / row.purchases) * 100 : 0;
      const overallScore = (purchaseScore * 0.5) + (paymentScore * 0.5);
      return {
        ...row, purchaseScore, paymentScore, overallScore,
        averageClearDays: row.fullyClearedInvoiceValue > 0 ? row.averageClearDaysValue / row.fullyClearedInvoiceValue : null
      };
    }).sort((a,b) => b.overallScore - a.overallScore || b.purchases - a.purchases);
  }, [stores, invoices, payments, quarterRange]);

  const years = [...new Set([lagosYear, ...invoices.map(invoice => Number(String(invoice.supplied_date || '').slice(0,4))).filter(year => year > 1900)])].sort((a,b) => b-a);
  const quarterLabel = 'Q' + selectedQuarter + ' ' + selectedYear;
  const totalPurchases = ranking.reduce((sum,row) => sum + row.purchases, 0);
  const totalPaid = ranking.reduce((sum,row) => sum + row.paid, 0);
  const totalOutstanding = ranking.reduce((sum,row) => sum + row.outstanding, 0);

  return <div className="stores-workspace quarterly-ranking-workspace">
    <div className="section-title">
      <div><h2>Quarterly store ranking board</h2><p>Stores are ranked using purchases and how quickly they clear their invoices.</p></div>
      <div className="store-financial-actions">
        <label>Year<select value={selectedYear} onChange={event => setSelectedYear(Number(event.target.value))}>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <label>Quarter<select value={selectedQuarter} onChange={event => setSelectedQuarter(Number(event.target.value))}><option value={1}>Q1 · Jan–Mar</option><option value={2}>Q2 · Apr–Jun</option><option value={3}>Q3 · Jul–Sep</option><option value={4}>Q4 · Oct–Dec</option></select></label>
        <button className="secondary-btn" onClick={loadRankingData} disabled={busy}><Activity size={16}/>{busy ? 'Refreshing…' : 'Refresh'}</button>
      </div>
    </div>
    <div className="quarterly-ranking-period"><div><span>SELECTED PERIOD</span><strong>{quarterLabel}</strong><small>{quarterRange.start} to {quarterRange.end}</small></div><div><span>TOTAL PURCHASES</span><strong>{moneyExact(totalPurchases)}</strong></div><div><span>PAID BY QUARTER END</span><strong>{moneyExact(totalPaid)}</strong></div><div><span>OUTSTANDING AT QUARTER END</span><strong>{moneyExact(totalOutstanding)}</strong></div></div>
    <div className="quarterly-ranking-method">
      <strong>How the ranking works</strong>
      <p>Purchase score = store purchases compared with the highest-purchasing store in this quarter. Payment score uses payments with recorded dates to measure how much was paid and how quickly invoices were cleared, using their credit days. Undated imported payments are included in Paid and Outstanding totals, but are excluded from payment-speed scoring because their dates cannot be verified. The final score is 50% purchase score + 50% payment score.</p>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>{quarterLabel} store leaderboard</h2><p>Only stores with purchases in this quarter are ranked.</p></div><span className="table-count">{ranking.length} stores</span></div>
      {busy ? <div className="empty-state">Loading quarterly ranking…</div> : ranking.length ? <div className="quarterly-ranking-cards">
        {ranking.map((row,index) => <article key={row.store.id} className={index === 0 ? 'quarterly-store-card quarterly-ranking-winner' : 'quarterly-store-card'}>
          <div className="quarterly-store-card-head">
            <div className="quarterly-store-identity"><span className="quarterly-rank-number">#{index + 1}</span><div><strong>{row.store.store_name}</strong><small className="quarterly-store-location">{[row.store.city,row.store.lga].filter(Boolean).join(' · ') || 'Location not recorded'}</small></div></div>
            <div className="quarterly-overall-score"><span>OVERALL SCORE</span><strong>{row.overallScore.toFixed(1)}%</strong></div>
          </div>
          <div className="quarterly-store-metrics">
            <div><span>Purchases</span><strong>{moneyExact(row.purchases)}</strong></div>
            <div><span>Paid</span><strong>{moneyExact(row.paid)}</strong></div>
            <div><span>Outstanding</span><strong>{moneyExact(row.outstanding)}</strong></div>
            <div><span>Avg. days to clear</span><strong>{row.averageClearDays === null ? 'Not fully cleared' : row.averageClearDays.toFixed(1) + ' days'}</strong></div>
            <div><span>Purchase score</span><strong>{row.purchaseScore.toFixed(1)}%</strong></div>
            <div><span>Payment score</span><strong>{row.paymentScore.toFixed(1)}%</strong></div>
            <div><span>Invoices</span><strong>{row.invoiceCount}</strong></div>
          </div>
        </article>)}
        <div className="quarterly-ranking-total"><strong>Quarter total</strong><span>Purchases: <b>{moneyExact(totalPurchases)}</b></span><span>Paid: <b>{moneyExact(totalPaid)}</b></span><span>Outstanding: <b>{moneyExact(totalOutstanding)}</b></span></div>
      </div> : <div className="empty-state"><Trophy size={24}/><strong>No store purchases found for {quarterLabel}</strong><span>Choose another quarter or year. Opening balances are not counted as quarterly purchases.</span></div>}
    </div>
    <p className="quarterly-ranking-footnote">Previous quarters remain available from the year and quarter selectors. Results use invoice supply dates and payments recorded on or before the selected quarter end. Late or partial payments reduce the payment score.</p>
  </div>;
}

function OverdueStoresDirectory({ setNotice, onOpenStatement }) {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadOverdueStores() {
    setBusy(true);
    setNotice('');
    const [storesResult, reportResult] = await Promise.all([
      supabase.from('stores').select('id,store_name,city,lga,state,phone').order('store_name'),
      supabase.from('invoice_financial_report').select('store_id,outstanding,overdue_amount')
    ]);
    if (storesResult.error || reportResult.error) {
      setNotice('Could not load overdue stores: ' + [storesResult.error, reportResult.error].filter(Boolean).map(error => error.message).join(' · '));
      setRows([]);
      setBusy(false);
      return;
    }
    const totals = new Map();
    for (const invoice of reportResult.data || []) {
      const current = totals.get(invoice.store_id) || { outstanding: 0, overdue: 0 };
      current.outstanding += Number(invoice.outstanding || 0);
      current.overdue += Number(invoice.overdue_amount || 0);
      totals.set(invoice.store_id, current);
    }
    setRows((storesResult.data || []).map(store => ({ ...store, ...(totals.get(store.id) || { outstanding: 0, overdue: 0 }) }))
      .filter(store => store.overdue > 0)
      .sort((a, b) => b.overdue - a.overdue));
    setBusy(false);
  }

  useEffect(() => { loadOverdueStores(); }, []);
  const filtered = rows.filter(store => [store.store_name, store.city, store.lga, store.state]
    .some(value => String(value || '').toLowerCase().includes(search.toLowerCase())));
  const totalOverdue = filtered.reduce((sum, store) => sum + store.overdue, 0);

  return <div className="stores-workspace overdue-stores-workspace">
    <div className="section-title">
      <div><h2>Overdue Stores</h2><p>Stores with unpaid invoice balances past their original due dates.</p></div>
      <button className="secondary-btn" type="button" onClick={loadOverdueStores} disabled={busy}><Activity size={16}/>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    <div className="store-year-summary">
      <div className="store-year-total-card overdue-total-card"><span>Total overdue balance</span><strong className="overdue-full-amount">{moneyExact(totalOverdue)}</strong><small>{filtered.length} stores matching this list</small></div>
      <div><span>Stores overdue</span><strong>{filtered.length}</strong><small>Only stores with overdue balances</small></div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Overdue account directory</h2><p>Balances are calculated from invoice-linked payments and due dates.</p></div><span className="table-count">{filtered.length} stores</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search store, city or LGA…"/></div>
      {busy ? <div className="empty-state"><strong>Loading overdue stores…</strong></div> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Store</th><th>Location</th><th className="right">Outstanding</th><th className="right">Overdue balance</th><th>Action</th></tr></thead><tbody>
        {filtered.map(store => <tr key={store.id}><td><strong>{store.store_name}</strong>{store.phone ? <><br/><small>{store.phone}</small></> : null}</td><td>{[store.city, store.lga, store.state].filter(Boolean).join(', ') || '—'}</td><td className="right">{moneyExact(store.outstanding)}</td><td className="right amount">{moneyExact(store.overdue)}</td><td><button type="button" className="table-link-button" onClick={() => onOpenStatement(store.id)}>Open statement</button></td></tr>)}
      </tbody></table></div> : <div className="empty-state"><AlertCircle size={22}/><strong>{search ? 'No matching overdue stores' : 'No stores with overdue balances'}</strong><span>{search ? 'Try another search.' : 'All recorded invoice balances are either paid or not yet overdue.'}</span></div>}
    </div>
  </div>;
}


function OutstandingStoresDirectory({ setNotice, onOpenStatement }) {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadOutstandingStores() {
    setBusy(true);
    setNotice('');
    const [storesResult, reportResult] = await Promise.all([
      supabase.from('stores').select('id,store_name,city,lga,state,phone').order('store_name'),
      supabase.from('invoice_financial_report').select('store_id,outstanding,overdue_amount')
    ]);
    if (storesResult.error || reportResult.error) {
      setNotice('Could not load stores with outstanding balances: ' + [storesResult.error, reportResult.error].filter(Boolean).map(error => error.message).join(' · '));
      setRows([]);
      setBusy(false);
      return;
    }
    const totals = new Map();
    for (const invoice of reportResult.data || []) {
      const current = totals.get(invoice.store_id) || { outstanding: 0, overdue: 0 };
      current.outstanding += Number(invoice.outstanding || 0);
      current.overdue += Number(invoice.overdue_amount || 0);
      totals.set(invoice.store_id, current);
    }
    setRows((storesResult.data || []).map(store => ({ ...store, ...(totals.get(store.id) || { outstanding: 0, overdue: 0 }) }))
      .filter(store => store.outstanding > 0)
      .sort((a, b) => b.outstanding - a.outstanding));
    setBusy(false);
  }

  useEffect(() => { loadOutstandingStores(); }, []);
  const filtered = rows.filter(store => [store.store_name, store.city, store.lga, store.state]
    .some(value => String(value || '').toLowerCase().includes(search.toLowerCase())));
  const totalOutstanding = filtered.reduce((sum, store) => sum + store.outstanding, 0);

  return <div className="stores-workspace outstanding-stores-workspace">
    <div className="section-title">
      <div><h2>Outstanding Stores</h2><p>Stores with unpaid invoice balances that have not been fully paid.</p></div>
      <button className="secondary-btn" type="button" onClick={loadOutstandingStores} disabled={busy}><Activity size={16}/>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    <div className="store-year-summary">
      <div className="store-year-total-card outstanding-total-card"><span>Total outstanding balance</span><strong className="overdue-full-amount">{moneyExact(totalOutstanding)}</strong><small>{filtered.length} stores matching this list</small></div>
      <div><span>Stores with outstanding</span><strong>{filtered.length}</strong><small>Only stores with outstanding balances</small></div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Outstanding account directory</h2><p>Balances are calculated from invoice-linked payments and due dates.</p></div><span className="table-count">{filtered.length} stores</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search store, city or LGA…"/></div>
      {busy ? <div className="empty-state"><strong>Loading stores with outstanding balances…</strong></div> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Store</th><th>Location</th><th className="right">Outstanding balance</th><th>Action</th></tr></thead><tbody>
        {filtered.map(store => <tr key={store.id}><td><strong>{store.store_name}</strong>{store.phone ? <><br/><small>{store.phone}</small></> : null}</td><td>{[store.city, store.lga, store.state].filter(Boolean).join(', ') || '—'}</td><td className="right amount">{moneyExact(store.outstanding)}</td><td><button type="button" className="table-link-button" onClick={() => onOpenStatement(store.id)}>Open statement</button></td></tr>)}
      </tbody></table></div> : <div className="empty-state"><AlertCircle size={22}/><strong>{search ? 'No matching stores with outstanding balances' : 'No stores with outstanding balances'}</strong><span>{search ? 'Try another search.' : 'All recorded invoice balances have been fully paid.'}</span></div>}
    </div>
  </div>;
}

function StoreAccountStatement({ isAdmin, userId, setNotice, initialStoreId = '' }) {
  const lagosToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  const currentYear = Number(lagosToday.slice(0, 4));
  const currentMonth = lagosToday.slice(0, 7);
  const [stores, setStores] = useState([]);
  const [selectedStoreId, setSelectedStoreId] = useState(initialStoreId);
  const [storeSearch, setStoreSearch] = useState('');
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [period, setPeriod] = useState('all');
  const [selectedYear, setSelectedYear] = useState(String(currentYear));
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadStores() {
    setBusy(true);
    const { data, error } = await supabase.from('stores')
      .select('id,store_name,city,lga,state,phone,address')
      .order('store_name');
    if (error) setNotice('Could not load stores: ' + error.message);
    else {
      const available = data || [];
      setStores(available);
      if (initialStoreId && available.some(store => store.id === initialStoreId)) setSelectedStoreId(initialStoreId);
      else if (!selectedStoreId && available.length) setSelectedStoreId(available[0].id);
      else if (selectedStoreId && !available.some(store => store.id === selectedStoreId)) setSelectedStoreId(available[0]?.id || '');
    }
    setBusy(false);
  }

  async function loadStatement() {
    if (!selectedStoreId) {
      setInvoices([]);
      setPayments([]);
      return;
    }
    setBusy(true);
    setNotice('');
    const { data: invoiceRows, error: invoiceError } = await supabase.from('sales_invoices')
      .select('id,store_id,invoice_number,supplied_date,report_period,achievement,is_opening_balance,created_at')
      .eq('store_id', selectedStoreId)
      .order('supplied_date', { ascending: true });
    if (invoiceError) {
      setNotice('Could not load store invoices: ' + invoiceError.message);
      setInvoices([]);
      setPayments([]);
      setBusy(false);
      return;
    }
    const invoiceIds = (invoiceRows || []).map(row => row.id);
    let paymentRows = [];
    if (invoiceIds.length) {
      const { data, error } = await supabase.from('collections')
        .select('id,invoice_id,amount,payment_date,reference,method,notes,created_at')
        .in('invoice_id', invoiceIds)
        .order('payment_date', { ascending: true });
      if (error) {
        setNotice('Could not load store payments: ' + error.message);
        setInvoices([]);
        setPayments([]);
        setBusy(false);
        return;
      }
      paymentRows = data || [];
    }
    setInvoices(invoiceRows || []);
    setPayments(paymentRows);
    setBusy(false);
  }

  useEffect(() => { loadStores(); }, []);
  useEffect(() => { loadStatement(); }, [selectedStoreId]);

  const selectedStore = stores.find(store => store.id === selectedStoreId);
  const allTransactions = useMemo(() => {
    const invoiceTransactions = invoices.map(invoice => ({
      id: 'invoice-' + invoice.id,
      date: invoice.supplied_date || invoice.report_period || String(invoice.created_at || '').slice(0, 10),
      type: invoice.is_opening_balance ? 'Opening balance' : 'Invoice',
      reference: invoice.invoice_number || (invoice.is_opening_balance ? 'Brought-forward balance' : 'Unnumbered invoice'),
      debit: Number(invoice.achievement || 0),
      credit: 0,
      notes: ''
    }));
    const paymentTransactions = payments.map(payment => ({
      id: 'payment-' + payment.id,
      date: payment.payment_date || String(payment.created_at || '').slice(0, 10),
      type: 'Payment received',
      reference: payment.reference || payment.method || 'Payment',
      debit: 0,
      credit: Number(payment.amount || 0),
      notes: payment.notes || ''
    }));
    const combined = [...invoiceTransactions, ...paymentTransactions].sort((a, b) => {
      const byDate = String(a.date || '').localeCompare(String(b.date || ''));
      if (byDate) return byDate;
      if ((a.debit > 0) !== (b.debit > 0)) return a.debit > 0 ? -1 : 1;
      return String(a.reference || '').localeCompare(String(b.reference || ''));
    });
    let balance = 0;
    return combined.map(row => {
      balance += row.debit - row.credit;
      return { ...row, balance };
    });
  }, [invoices, payments]);

  const dateRange = useMemo(() => {
    if (period === 'year') return { start: selectedYear + '-01-01', end: selectedYear + '-12-31' };
    if (period === 'month') {
      const [year, month] = selectedMonth.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return { start: selectedMonth + '-01', end: selectedMonth + '-' + String(lastDay).padStart(2, '0') };
    }
    if (period === 'custom') return { start: fromDate, end: toDate };
    return { start: '', end: '' };
  }, [period, selectedYear, selectedMonth, fromDate, toDate]);

  const openingBalance = useMemo(() => {
    if (!dateRange.start) return 0;
    return allTransactions.filter(row => row.date && row.date < dateRange.start)
      .reduce((sum, row) => sum + row.debit - row.credit, 0);
  }, [allTransactions, dateRange.start]);

  const visibleTransactions = useMemo(() => allTransactions.filter(row => {
    if (dateRange.start && row.date && row.date < dateRange.start) return false;
    if (dateRange.end && row.date && row.date > dateRange.end) return false;
    return true;
  }), [allTransactions, dateRange]);

  const totals = visibleTransactions.reduce((sum, row) => ({
    purchases: sum.purchases + row.debit,
    payments: sum.payments + row.credit
  }), { purchases: 0, payments: 0 });
  const closingBalance = openingBalance + totals.purchases - totals.payments;
  const years = [...new Set([currentYear, ...allTransactions.map(row => Number(String(row.date || '').slice(0, 4))).filter(year => year > 1900)])].sort((a,b) => b-a);
  const filteredStores = stores.filter(store => [store.store_name,store.city,store.lga].some(value => String(value || '').toLowerCase().includes(storeSearch.toLowerCase())));

  function exportExcel() {
    if (!selectedStore) return;
    const sheetRows = [
      ['ZANE C MERCHANT ENTERPRISE'],
      ['STORE ACCOUNT STATEMENT'],
      ['Store', selectedStore.store_name],
      ['Period', period === 'all' ? 'All time' : dateRange.start + ' to ' + dateRange.end],
      ['Opening balance', openingBalance],
      [],
      ['Date', 'Transaction', 'Reference', 'Amount purchased (NGN)', 'Payment received (NGN)', 'Running balance (NGN)', 'Notes'],
      ...visibleTransactions.map(row => [row.date || '—', row.type, row.reference, row.debit, row.credit, openingBalance + visibleTransactions.slice(0, visibleTransactions.indexOf(row) + 1).reduce((sum, item) => sum + item.debit - item.credit, 0), row.notes]),
      [],
      ['Total purchases', totals.purchases],
      ['Total payments', totals.payments],
      ['Closing balance', closingBalance]
    ];
    const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
    sheet['!cols'] = [{ wch: 16 },{ wch: 22 },{ wch: 28 },{ wch: 22 },{ wch: 22 },{ wch: 22 },{ wch: 32 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Account Statement');
    const safeName = selectedStore.store_name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'store';
    XLSX.writeFile(book, safeName + '-account-statement.xlsx');
  }

  return <div className="stores-workspace statement-workspace">
    <div className="section-title statement-controls">
      <div><h2>Store account statement</h2><p>Complete invoice and payment history with a running outstanding balance.</p></div>
      <div className="store-financial-actions">
        <button className="secondary-btn" onClick={loadStatement} disabled={busy}><Activity size={16}/> {busy ? 'Refreshing…' : 'Refresh'}</button>
        <button className="secondary-btn" onClick={exportExcel} disabled={!selectedStore || busy}><ArrowDownToLine size={16}/> Excel</button>
        <button className="primary-small" onClick={() => window.print()} disabled={!selectedStore || busy}><FileText size={16}/> Print / PDF</button>
      </div>
    </div>
    <div className="panel statement-controls">
      <div className="statement-filter-grid">
        <label>Find a store<input value={storeSearch} onChange={e => setStoreSearch(e.target.value)} placeholder="Search store name or location"/></label>
        <label>Select store<select value={selectedStoreId} onChange={e => setSelectedStoreId(e.target.value)}><option value="">Choose a store</option>{filteredStores.map(store => <option key={store.id} value={store.id}>{store.store_name}</option>)}</select></label>
        <label>Statement period<select value={period} onChange={e => setPeriod(e.target.value)}><option value="all">All time</option><option value="month">Select month</option><option value="year">Select year</option><option value="custom">Custom date range</option></select></label>
        {period === 'month' && <label>Month<select value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)}>{Array.from({length: 24},(_,index) => { const d = new Date(Date.UTC(currentYear, 11 - index, 1)); const value = d.toISOString().slice(0,7); return <option key={value} value={value}>{d.toLocaleDateString('en-NG',{month:'long',year:'numeric',timeZone:'UTC'})}</option>; })}</select></label>}
        {period === 'year' && <label>Year<select value={selectedYear} onChange={e => setSelectedYear(e.target.value)}>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>}
        {period === 'custom' && <><label>From date<input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/></label><label>To date<input type="date" value={toDate} onChange={e => setToDate(e.target.value)}/></label></>}
      </div>
    </div>
    {!selectedStore ? <div className="empty-state"><Store size={24}/><strong>{stores.length ? 'Select a store to view its statement' : 'No stores are available'}</strong><span>{isAdmin ? 'Choose any registered store.' : 'Only stores assigned to your representative account are available.'}</span></div> : <div className="statement-print-area">
      <div className="panel statement-store-heading">
        <div><span className="eyebrow">ZANE C MERCHANT ENTERPRISE</span><h2>{selectedStore.store_name}</h2><p>{[selectedStore.address,selectedStore.city,selectedStore.lga,selectedStore.state].filter(Boolean).join(', ') || 'Store address not recorded'}</p>{selectedStore.phone && <p>Phone: {selectedStore.phone}</p>}</div>
        <div className="statement-period-label"><span>STATEMENT PERIOD</span><strong>{period === 'all' ? 'All time' : dateRange.start + ' to ' + dateRange.end}</strong></div>
      </div>
      <div className="statement-summary-grid">
        <div><span>Opening balance</span><strong>{moneyExact(openingBalance)}</strong></div>
        <div><span>Total purchases</span><strong>{moneyExact(totals.purchases)}</strong></div>
        <div><span>Payments received</span><strong>{moneyExact(totals.payments)}</strong></div>
        <div><span>Closing outstanding</span><strong>{moneyExact(closingBalance)}</strong></div>
      </div>
      <div className="panel">
        <div className="panel-heading"><div><h2>Account transactions</h2><p>Invoices increase the balance. Payments reduce it.</p></div><span className="table-count">{visibleTransactions.length} transactions</span></div>
        {busy ? <div className="empty-state">Loading account statement…</div> : <div className="table-scroll"><table className="store-statement-table"><thead><tr><th>Date</th><th>Transaction</th><th>Reference</th><th className="right">Purchase</th><th className="right">Payment</th><th className="right">Balance</th></tr></thead><tbody>
          {period !== 'all' && <tr className="statement-opening-row"><td>{dateRange.start}</td><td>Opening balance</td><td>Balance brought forward</td><td className="right">—</td><td className="right">—</td><td className="right amount">{moneyExact(openingBalance)}</td></tr>}
          {visibleTransactions.map((row,index) => <tr key={row.id}><td>{row.date || '—'}</td><td><span className={row.credit > 0 ? 'statement-payment-type' : 'statement-invoice-type'}>{row.type}</span></td><td>{row.reference}</td><td className="right">{row.debit ? moneyExact(row.debit) : '—'}</td><td className="right">{row.credit ? moneyExact(row.credit) : '—'}</td><td className="right amount">{moneyExact(openingBalance + visibleTransactions.slice(0,index+1).reduce((sum,item) => sum + item.debit - item.credit,0))}</td></tr>)}
        </tbody><tfoot><tr><th colSpan="3">Closing balance</th><th className="right">{moneyExact(totals.purchases)}</th><th className="right">{moneyExact(totals.payments)}</th><th className="right">{moneyExact(closingBalance)}</th></tr></tfoot></table></div>}
        {!busy && !visibleTransactions.length && <div className="empty-state"><strong>No transactions in this period</strong><span>Try another month, year or date range.</span></div>}
      </div>
      <div className="statement-footnote">This statement is generated from recorded invoices and invoice-linked collections in the Zane C Merchant Enterprise CRM.</div>
    </div>}
  </div>;
}



function MonthlyReport({ isAdmin, setNotice }) {
  const [rows, setRows] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadReport() {
    setBusy(true);
    setNotice('');
    const result = isAdmin
      ? await supabase.rpc('refresh_monthly_reports')
      : await supabase.from('monthly_reports').select('month_start,sales_total,collections_total,outstanding_balance,overdue_balance,is_finalized,calculated_at').order('month_start', { ascending: false });
    const { data, error } = result;
    if (error) {
      setNotice('Could not load Monthly Report: ' + error.message);
      setRows([]);
    } else {
      const records = data || [];
      setRows(records);
      setSelectedMonth(current => records.some(row => row.month_start === current) ? current : (records[0]?.month_start || ''));
    }
    setBusy(false);
  }

  useEffect(() => { loadReport(); }, []);

  const selected = rows.find(row => row.month_start === selectedMonth);
  const monthLabel = value => value
    ? new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'))
    : '—';

  function exportExcel() {
    if (!selected) return;
    const summaryRows = [
      ['ZANE C MERCHANT ENTERPRISE'],
      ['MONTHLY REPORT'],
      ['Reporting month', monthLabel(selected.month_start)],
      ['Report status', selected.is_finalized ? 'Final month-end record' : 'Current month · updated when refreshed'],
      [],
      ['Metric', 'Amount (NGN)'],
      ['Total Sales', Number(selected.sales_total || 0)],
      ['Total Collections', Number(selected.collections_total || 0)],
      ['Outstanding Balance', Number(selected.outstanding_balance || 0)],
      ['Overdue Balance', Number(selected.overdue_balance || 0)],
      ['Calculated at', selected.calculated_at || '']
    ];
    const historyRows = [
      ['Month', 'Sales (NGN)', 'Collections (NGN)', 'Outstanding (NGN)', 'Overdue (NGN)', 'Record type'],
      ...rows.map(row => [
        monthLabel(row.month_start),
        Number(row.sales_total || 0),
        Number(row.collections_total || 0),
        Number(row.outstanding_balance || 0),
        Number(row.overdue_balance || 0),
        row.is_finalized ? 'Final month-end' : 'Current month'
      ])
    ];
    const book = XLSX.utils.book_new();
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
    summarySheet['!cols'] = [{ wch: 30 }, { wch: 24 }];
    const historySheet = XLSX.utils.aoa_to_sheet(historyRows);
    historySheet['!cols'] = [{ wch: 20 }, { wch: 20 }, { wch: 24 }, { wch: 24 }, { wch: 20 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(book, summarySheet, 'Selected Month');
    XLSX.utils.book_append_sheet(book, historySheet, 'Monthly History');
    XLSX.writeFile(book, 'Zane-C-Merchant-Monthly-Report-' + selected.month_start.slice(0, 7) + '.xlsx');
  }

  return <div className="stores-workspace monthly-report-workspace">
    <div className="section-title">
      <div><h2>Monthly Report</h2><p>Management record of monthly sales, collections and month-end account balances.</p></div>
      <div className="store-financial-actions">
        <button className="secondary-btn" onClick={loadReport} disabled={busy}><Activity size={16}/> {busy ? 'Refreshing…' : 'Refresh'}</button>
        <button className="primary-small" onClick={exportExcel} disabled={!selected || busy}><ArrowDownToLine size={16}/> Export Excel</button>
      </div>
    </div>
    <div className="panel">
      <div className="statement-filter-grid">
        <label>Select month
          <select value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} disabled={!rows.length}>
            {rows.map(row => <option key={row.month_start} value={row.month_start}>{monthLabel(row.month_start)}{row.is_finalized ? ' · Final' : ' · Current'}</option>)}
          </select>
        </label>
        <div className="info-note"><CheckCircle2 size={18}/><span>Completed months are saved as fixed month-end records. The current month updates when you refresh this report.</span></div>
      </div>
    </div>
    {busy && !rows.length ? <div className="empty-state">Loading monthly records…</div> : selected ? <>
      <div className="panel-heading">
        <div><h2>{monthLabel(selected.month_start)} report</h2><p>{selected.is_finalized ? 'Saved month-end figures' : 'Current month figures · not yet closed'}</p></div>
        <span className="table-count">{selected.is_finalized ? 'Final record' : 'Live month'}</span>
      </div>
      <div className="stats-grid store-balance-grid">
        <div className="stat-card"><div className="stat-top"><span>Total Sales</span><div className="stat-icon"><CreditCard size={18}/></div></div><strong>{moneyExact(selected.sales_total)}</strong><small>Invoices supplied during this month</small></div>
        <div className="stat-card"><div className="stat-top"><span>Total Collections</span><div className="stat-icon"><Wallet size={18}/></div></div><strong>{moneyExact(selected.collections_total)}</strong><small>Payments received during this month</small></div>
        <div className="stat-card"><div className="stat-top"><span>Outstanding Balance</span><div className="stat-icon"><ArrowDownToLine size={18}/></div></div><strong>{moneyExact(selected.outstanding_balance)}</strong><small>Unpaid balance at month end</small></div>
        <div className="stat-card"><div className="stat-top"><span>Overdue Balance</span><div className="stat-icon"><AlertCircle size={18}/></div></div><strong>{moneyExact(selected.overdue_balance)}</strong><small>Past-due unpaid balance at month end</small></div>
      </div>
      <div className="panel">
        <div className="panel-heading"><div><h2>Monthly history</h2><p>Previous month records remain available for review and export.</p></div><span className="table-count">{rows.length} months saved</span></div>
        <div className="table-scroll">
          <table className="store-year-table">
            <thead><tr><th>Month</th><th className="right">Sales</th><th className="right">Collections</th><th className="right">Outstanding</th><th className="right">Overdue</th><th>Record</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.month_start} className={row.month_start === selectedMonth ? 'selected-row' : ''}>
              <td><button className="table-link-button" onClick={() => setSelectedMonth(row.month_start)}>{monthLabel(row.month_start)}</button></td>
              <td className="right">{moneyExact(row.sales_total)}</td>
              <td className="right">{moneyExact(row.collections_total)}</td>
              <td className="right">{moneyExact(row.outstanding_balance)}</td>
              <td className="right">{moneyExact(row.overdue_balance)}</td>
              <td>{row.is_finalized ? 'Month-end saved' : 'Current month'}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    </> : <div className="empty-state"><strong>No monthly records found</strong><span>Refresh to prepare the monthly report history.</span></div>}
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>How this report works.</strong> Sales and collections are counted in the month they occurred. Outstanding and overdue are calculated as they stood at that month end, including brought-forward opening balances. Completed months are kept as saved records.</span></div>
  </div>;
}

function StoreFinancialSummary({ setNotice }) {
  const lagosYearNow = Number(new Intl.DateTimeFormat('en-CA', { year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date()));
  const [rows, setRows] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedYear, setSelectedYear] = useState(lagosYearNow);
  const [busy, setBusy] = useState(false);

  async function loadSummary() {
    setBusy(true);
    setNotice('');
    const lagosToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
    const monthStart = lagosToday.slice(0, 7) + '-01';
    const [year, month] = monthStart.split('-').map(Number);
    const nextMonthStart = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const [storeResult, reportResult, invoiceResult, monthInvoiceResult, monthCollectionResult, allInvoiceStoreResult] = await Promise.all([
      supabase.from('stores').select('id,store_name,city,lga,state,active').order('store_name'),
      supabase.from('invoice_financial_report')
        .select('store_id,target,invoice_amount,total_collected,outstanding,overdue_amount'),
      supabase.from('sales_invoices')
        .select('id,store_id,invoice_number,supplied_date,achievement,is_opening_balance')
        .eq('is_opening_balance', false)
        .not('supplied_date', 'is', null)
        .order('supplied_date', { ascending: false }),
      supabase.from('sales_invoices')
        .select('id,store_id,achievement')
        .eq('is_opening_balance', false)
        .gte('supplied_date', monthStart)
        .lt('supplied_date', nextMonthStart),
      supabase.from('collections')
        .select('invoice_id,amount')
        .gte('payment_date', monthStart)
        .lt('payment_date', nextMonthStart),
      supabase.from('sales_invoices').select('id,store_id')
    ]);
    if (storeResult.error || reportResult.error || invoiceResult.error || monthInvoiceResult.error || monthCollectionResult.error || allInvoiceStoreResult.error) {
      setNotice([storeResult.error, reportResult.error, invoiceResult.error, monthInvoiceResult.error, monthCollectionResult.error, allInvoiceStoreResult.error].filter(Boolean).map(e => e.message).join(' · '));
      setRows([]);
      setInvoices([]);
      setBusy(false);
      return;
    }
    const totals = new Map();
    for (const invoice of (reportResult.data || [])) {
      const current = totals.get(invoice.store_id) || {
        invoice_count: 0, target: 0, sales: 0, collected: 0, outstanding: 0, overdue: 0
      };
      current.invoice_count += 1;
      current.target += Number(invoice.target || 0);
      current.sales += Number(invoice.invoice_amount || 0);
      current.collected += Number(invoice.total_collected || 0);
      current.outstanding += Number(invoice.outstanding || 0);
      current.overdue += Number(invoice.overdue_amount || 0);
      totals.set(invoice.store_id, current);
    }
    const currentMonthByStore = new Map();
    const monthInvoiceStore = new Map((allInvoiceStoreResult.data || []).map(invoice => [invoice.id, invoice.store_id]));
    for (const invoice of (monthInvoiceResult.data || [])) {
      const current = currentMonthByStore.get(invoice.store_id) || { sales: 0, collected: 0 };
      current.sales += Number(invoice.achievement || 0);
      currentMonthByStore.set(invoice.store_id, current);
    }
    for (const payment of (monthCollectionResult.data || [])) {
      const storeId = monthInvoiceStore.get(payment.invoice_id);
      if (!storeId) continue;
      const current = currentMonthByStore.get(storeId) || { sales: 0, collected: 0 };
      current.collected += Number(payment.amount || 0);
      currentMonthByStore.set(storeId, current);
    }
    setRows((storeResult.data || []).map(store => {
      const financial = totals.get(store.id) || {
        invoice_count: 0, target: 0, sales: 0, collected: 0, outstanding: 0, overdue: 0
      };
      const currentMonth = currentMonthByStore.get(store.id) || { sales: 0, collected: 0 };
      return { ...store, ...financial, sales: currentMonth.sales, collected: currentMonth.collected,
        achievement_percentage: financial.target > 0 ? (currentMonth.sales / financial.target) * 100 : 0 };
    }));
    setInvoices(invoiceResult.data || []);
    setBusy(false);
  }

  useEffect(() => { loadSummary(); }, []);

  const filtered = rows.filter(store =>
    [store.store_name, store.city, store.lga, store.state]
      .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );
  const years = [...new Set([lagosYearNow, ...invoices.map(invoice => Number(String(invoice.supplied_date || '').slice(0, 4))).filter(Number.isFinite)])]
    .filter(year => year > 1900).sort((a, b) => b - a);
  const yearInvoices = invoices.filter(invoice => Number(String(invoice.supplied_date || '').slice(0, 4)) === Number(selectedYear));
  const monthlyTotals = Array.from({ length: 12 }, (_, month) =>
    yearInvoices.filter(invoice => Number(String(invoice.supplied_date || '').slice(5, 7)) === month + 1)
      .reduce((sum, invoice) => sum + Number(invoice.achievement || 0), 0)
  );
  const annualSales = monthlyTotals.reduce((sum, amount) => sum + amount, 0);
  const storeYearSales = new Map();
  const storeMonthSales = new Map();
  for (const invoice of yearInvoices) {
    const amount = Number(invoice.achievement || 0);
    storeYearSales.set(invoice.store_id, (storeYearSales.get(invoice.store_id) || 0) + amount);
    const key = invoice.store_id + ':' + Number(String(invoice.supplied_date || '').slice(5, 7));
    storeMonthSales.set(key, (storeMonthSales.get(key) || 0) + amount);
  }
  const totals = filtered.reduce((sum, store) => ({
    stores: sum.stores + 1, invoices: sum.invoices + store.invoice_count,
    sales: sum.sales + store.sales, collected: sum.collected + store.collected,
    outstanding: sum.outstanding + store.outstanding, overdue: sum.overdue + store.overdue
  }), { stores: 0, invoices: 0, sales: 0, collected: 0, outstanding: 0, overdue: 0 });
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  return <div className="stores-workspace store-financial-summary-workspace">
    <div className="section-title">
      <div><h2>Store financial summary</h2><p>Monthly and annual purchases calculated from invoice supply dates.</p></div>
      <div className="store-financial-actions">
        <label>Financial year<select value={selectedYear} onChange={e => setSelectedYear(Number(e.target.value))}>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <button className="secondary-btn" onClick={loadSummary} disabled={busy}><Activity size={16}/> {busy ? 'Refreshing…' : 'Refresh'}</button>
      </div>
    </div>
    <div className="store-year-summary">
      <div className="store-year-total-card"><span>Company sales achieved in {selectedYear}</span><strong>{money(annualSales)}</strong><small>All stores · invoice supply value</small></div>
      <div><span>Stores with purchases</span><strong>{yearInvoices.reduce((set, invoice) => set.add(invoice.store_id), new Set()).size}</strong><small>During {selectedYear}</small></div>
      <div><span>Invoices supplied</span><strong>{yearInvoices.length}</strong><small>During {selectedYear}</small></div>
    </div>
    <div className="panel store-year-panel">
      <div className="panel-heading"><div><h2>Company monthly sales · {selectedYear}</h2><p>Total invoice value supplied across all stores each month.</p></div><span className="table-count">{money(annualSales)} yearly total</span></div>
      <div className="store-month-grid">{monthNames.map((month, index) => <div key={month}><span>{month}</span><strong>{money(monthlyTotals[index])}</strong></div>)}</div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Store purchase history · {selectedYear}</h2><p>Each store’s monthly purchases and total for the selected year.</p></div><span className="table-count">{filtered.length} stores</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search store or location…"/></div>
      {busy && rows.length === 0 ? <div className="empty-state">Loading store financial records…</div> : filtered.length ? <div className="table-scroll"><table className="store-year-table"><thead><tr><th>Store</th>{monthNames.map(month => <th className="right" key={month}>{month}</th>)}<th className="right">Year total</th></tr></thead><tbody>{filtered.map(store => <tr key={store.id}><td><strong>{store.store_name}</strong>{store.active === false && <small className="store-year-location">Inactive</small>}</td>{monthNames.map((month,index) => <td className="right" key={month}>{money(storeMonthSales.get(store.id + ':' + (index + 1)) || 0)}</td>)}<td className="right amount"><strong>{money(storeYearSales.get(store.id) || 0)}</strong></td></tr>)}</tbody><tfoot><tr><th>Company total</th>{monthlyTotals.map((amount,index) => <th className="right" key={index}>{money(amount)}</th>)}<th className="right">{money(annualSales)}</th></tr></tfoot></table></div> : <div className="empty-state"><div className="empty-icon"><Store size={23}/></div><strong>{search ? 'No matching stores' : 'No store records found'}</strong><span>{search ? 'Try another store or location.' : 'Add stores and record invoices to see their financial summaries.'}</span></div>}
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Current account balances</h2><p>Current-month sales and collections; full outstanding and overdue balances.</p></div><span className="table-count">{totals.stores} stores · {totals.invoices} invoices</span></div>
      <div className="stats-grid store-balance-grid">
        <div className="stat-card"><div className="stat-top"><span>Total sales</span><div className="stat-icon"><CreditCard size={18}/></div></div><strong>{money(totals.sales)}</strong><small>Supplies recorded this month</small></div>
        <div className="stat-card"><div className="stat-top"><span>Collections</span><div className="stat-icon"><Wallet size={18}/></div></div><strong>{money(totals.collected)}</strong><small>Payments received this month</small></div>
        <div className="stat-card"><div className="stat-top"><span>Outstanding</span><div className="stat-icon"><ArrowDownToLine size={18}/></div></div><strong>{money(totals.outstanding)}</strong><small>Unpaid invoice balances</small></div>
        <div className="stat-card"><div className="stat-top"><span>Overdue</span><div className="stat-icon"><AlertCircle size={18}/></div></div><strong>{money(totals.overdue)}</strong><small>Unpaid amounts past due date</small></div>
      </div>
    </div>
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>How the figures are calculated.</strong> Sales and collections in Current account balances show this month only. Outstanding and overdue remain full account balances, including brought-forward amounts. Monthly and annual purchase history above uses invoice supply dates.</span></div>
  </div>;
}


function RepresentativePerformance({ setNotice }) {
  const [reps, setReps] = useState([]);
  const [stores, setStores] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadPerformance() {
    setBusy(true);
    setNotice('');
    const [repResult, storeResult, assignmentResult, invoiceResult] = await Promise.all([
      supabase.from('profiles').select('id,full_name,active').eq('role', 'representative').eq('active', true).is('deleted_at', null).order('full_name'),
      supabase.from('stores').select('id,store_name,city,lga,state,active').order('store_name'),
      supabase.from('store_assignments').select('id,store_id,representative_id,active').eq('active', true),
      supabase.from('invoice_financial_report').select('store_id,target,invoice_amount,total_collected,outstanding,overdue_amount,days_overdue')
    ]);
    const errors = [repResult.error, storeResult.error, assignmentResult.error, invoiceResult.error].filter(Boolean);
    if (errors.length) {
      setNotice(errors.map(error => error.message).join(' · '));
      setBusy(false);
      return;
    }
    setReps(repResult.data || []);
    setStores(storeResult.data || []);
    setAssignments(assignmentResult.data || []);
    setInvoices(invoiceResult.data || []);
    setBusy(false);
  }

  useEffect(() => { loadPerformance(); }, []);

  const performance = useMemo(() => {
    const storeById = new Map(stores.map(store => [store.id, store]));
    const invoiceTotals = new Map();
    for (const invoice of invoices) {
      const current = invoiceTotals.get(invoice.store_id) || {
        invoice_count: 0, target: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0, overdue_invoice_days: 0
      };
      current.invoice_count += 1;
      current.target += Number(invoice.target || 0);
      current.sales += Number(invoice.invoice_amount || 0);
      current.collections += Number(invoice.total_collected || 0);
      current.outstanding += Number(invoice.outstanding || 0);
      current.overdue += Number(invoice.overdue_amount || 0);
      if (Number(invoice.overdue_amount || 0) > 0) current.overdue_invoice_days = Math.max(current.overdue_invoice_days, Number(invoice.days_overdue || 0));
      invoiceTotals.set(invoice.store_id, current);
    }
    const result = reps.map(rep => {
      const assigned = assignments
        .filter(item => item.representative_id === rep.id)
        .map(item => {
          const store = storeById.get(item.store_id);
          const totals = invoiceTotals.get(item.store_id) || {
            invoice_count: 0, target: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0, overdue_invoice_days: 0
          };
          return { ...totals, store, store_id: item.store_id };
        })
        .filter(item => item.store)
        .sort((a, b) => String(a.store.store_name).localeCompare(String(b.store.store_name)));
      const totals = assigned.reduce((sum, item) => ({
        invoice_count: sum.invoice_count + item.invoice_count,
        target: sum.target + item.target,
        sales: sum.sales + item.sales,
        collections: sum.collections + item.collections,
        outstanding: sum.outstanding + item.outstanding,
        overdue: sum.overdue + item.overdue
      }), { invoice_count: 0, target: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0 });
      return {
        ...rep, assigned, ...totals,
        achievement_percentage: totals.target > 0 ? totals.sales / totals.target * 100 : 0
      };
    });
    return result;
  }, [reps, stores, assignments, invoices]);

  const filtered = performance.filter(rep =>
    String(rep.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    rep.assigned.some(item => [item.store?.store_name, item.store?.city, item.store?.lga].some(value => String(value || '').toLowerCase().includes(search.toLowerCase())))
  );
  const totals = filtered.reduce((sum, rep) => ({
    representatives: sum.representatives + 1,
    stores: sum.stores + rep.assigned.length,
    sales: sum.sales + rep.sales,
    collections: sum.collections + rep.collections,
    outstanding: sum.outstanding + rep.outstanding,
    overdue: sum.overdue + rep.overdue
  }), { representatives: 0, stores: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0 });

  return <div className="rep-dashboard">
    <div className="rep-dashboard-head">
      <div>
        <div className="rep-eyebrow">MANAGEMENT OVERVIEW</div>
        <h2>Representative performance</h2>
        <p>Monitor sales delivery, collections and credit exposure across your field team.</p>
      </div>
      <button className="rep-refresh" onClick={loadPerformance} disabled={busy}><Activity size={16}/>{busy ? 'Updating…' : 'Refresh data'}</button>
    </div>

    <div className="rep-kpi-grid">
      <article className="rep-kpi rep-kpi-sales">
        <div className="rep-kpi-top"><span>Sales achieved</span><span className="rep-kpi-icon"><TrendingUp size={19}/></span></div>
        <strong>{money(totals.sales)}</strong>
        <small>Across {totals.stores} active assigned stores</small>
      </article>
      <article className="rep-kpi">
        <div className="rep-kpi-top"><span>Collections received</span><span className="rep-kpi-icon"><Wallet size={19}/></span></div>
        <strong>{money(totals.collections)}</strong>
        <small>Verified invoice payments · {filtered.reduce((n,r)=>n+r.invoice_count,0)} invoices</small>
      </article>
      <article className="rep-kpi">
        <div className="rep-kpi-top"><span>Outstanding balance</span><span className="rep-kpi-icon"><CreditCard size={19}/></span></div>
        <strong>{money(totals.outstanding)}</strong>
        <small>Unpaid customer balances</small>
      </article>
      <article className="rep-kpi rep-kpi-alert">
        <div className="rep-kpi-top"><span>Overdue balance</span><span className="rep-kpi-icon"><AlertCircle size={19}/></span></div>
        <strong>{money(totals.overdue)}</strong>
        <small>Past-due unpaid balances</small>
      </article>
    </div>

    <div className="rep-overview-strip">
      <div><span className="rep-strip-icon"><Users size={17}/></span><span><small>Active representatives</small><strong>{totals.representatives}</strong></span></div>
      <div><span className="rep-strip-icon"><Store size={17}/></span><span><small>Assigned stores</small><strong>{totals.stores}</strong></span></div>
      <div><span className="rep-strip-icon"><Target size={17}/></span><span><small>Sales target</small><strong>{money(filtered.reduce((n,r)=>n+r.target,0))}</strong></span></div>
      <div><span className="rep-strip-icon"><TrendingUp size={17}/></span><span><small>Overall achievement</small><strong>{filtered.reduce((n,r)=>n+r.target,0)>0 ? (totals.sales/filtered.reduce((n,r)=>n+r.target,0)*100).toFixed(1)+'%' : '—'}</strong></span></div>
    </div>

    <div className="rep-team-panel">
      <div className="rep-team-heading">
        <div><h3>Team performance</h3><p>Representative results and store-level breakdown</p></div>
        <span className="rep-count">{filtered.length} team members</span>
      </div>
      <div className="rep-search"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by representative, store or location…"/></div>
      {busy && reps.length === 0 ? <div className="empty-state">Loading performance records…</div> : filtered.length ? <div className="rep-team-list">
        {filtered.map((rep,index) => <section className="rep-person-card" key={rep.id}>
          <div className="rep-person-head">
            <div className="rep-person-identity">
              <div className="rep-person-avatar">{(rep.full_name || 'R').trim().slice(0,1).toUpperCase()}</div>
              <div><h4>{rep.full_name || 'Unnamed FSS'}</h4><p><span className={rep.active === false ? 'rep-status inactive' : 'rep-status'}>{rep.active === false ? 'Inactive' : 'Active'}</span></p></div>
            </div>
            <div className="rep-assigned-count"><strong>{rep.assigned.length}</strong><span>Assigned stores</span></div>
          </div>
          <div className="rep-person-kpis">
            <div><small>Sales achieved</small><strong>{money(rep.sales)}</strong></div>
            <div><small>Collections</small><strong>{money(rep.collections)}</strong></div>
            <div><small>Outstanding</small><strong>{money(rep.outstanding)}</strong></div>
            <div><small>Overdue</small><strong className={rep.overdue > 0 ? 'rep-danger-text' : ''}>{money(rep.overdue)}</strong></div>
          </div>
          <div className="rep-achievement">
            <div><span>Target achievement</span><strong>{rep.target > 0 ? rep.achievement_percentage.toFixed(1)+'%' : 'No target set'}</strong></div>
            <div className="rep-progress-track"><span style={{width: Math.min(rep.achievement_percentage,100)+'%'}}/></div>
            <small>{money(rep.sales)} achieved of {money(rep.target)} target</small>
          </div>
          <details className="rep-store-details">
            <summary>View assigned stores and financial breakdown <span>{rep.assigned.length} stores</span></summary>
            <div className="table-scroll"><table><thead><tr><th>Store</th><th>Location</th><th className="right">Invoices</th><th className="right">Sales</th><th className="right">Collections</th><th className="right">Outstanding</th><th className="right">Overdue</th><th className="right">Achievement</th></tr></thead><tbody>
              {rep.assigned.map(item => <tr key={item.store_id}><td><strong>{item.store.store_name}</strong></td><td>{[item.store.city,item.store.lga,item.store.state].filter(Boolean).join(', ') || '—'}</td><td className="right">{item.invoice_count}</td><td className="right">{money(item.sales)}</td><td className="right">{money(item.collections)}</td><td className="right">{money(item.outstanding)}</td><td className="right">{money(item.overdue)}</td><td className="right">{item.target > 0 ? (item.sales/item.target*100).toFixed(1)+'%' : '—'}</td></tr>)}
              {rep.assigned.length === 0 && <tr><td colSpan="8">No active stores assigned.</td></tr>}
            </tbody></table></div>
          </details>
        </section>)}
      </div> : <div className="empty-state"><Users size={24}/><strong>{search ? 'No matching representatives or stores' : 'No representatives found'}</strong><span>{search ? 'Try another search.' : 'Create representative accounts and assign stores to see performance here.'}</span></div>}
    </div>
    <div className="rep-dashboard-note"><CheckCircle2 size={17}/><span>Figures are calculated from recorded invoices and verified payment allocations. Outstanding is invoice value less collections; overdue includes only unpaid balances past their due dates. Store results follow the current active representative assignment.</span></div>
  </div>;
}



function MyRepresentativePerformance({ userId, profile, setNotice }) {
  const [stores, setStores] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [period, setPeriod] = useState('month');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadPerformance() {
    setBusy(true);
    setNotice('');
    const { data: assignmentRows, error: assignmentError } = await supabase
      .from('store_assignments')
      .select('store_id')
      .eq('representative_id', userId)
      .eq('active', true);
    if (assignmentError) {
      setNotice(assignmentError.message);
      setBusy(false);
      return;
    }
    const storeIds = [...new Set((assignmentRows || []).map(row => row.store_id).filter(Boolean))];
    if (!storeIds.length) {
      setStores([]);
      setInvoices([]);
      setBusy(false);
      return;
    }
    const [storeResult, invoiceResult] = await Promise.all([
      supabase.from('stores')
        .select('id,store_name,address,city,lga,state,phone,contact_person,active')
        .in('id', storeIds)
        .order('store_name'),
      (() => {
        let query = supabase.from('invoice_financial_report')
          .select('invoice_id,store_id,invoice_number,supplied_date,due_date,target,invoice_amount,total_collected,outstanding,overdue_amount,days_overdue,is_opening_balance,report_period')
          .in('store_id', storeIds);
        const today = new Date();
        const localDate = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
        if (period === 'today') query = query.eq('supplied_date', localDate(today));
        if (period === 'month') {
          const start = new Date(today.getFullYear(), today.getMonth(), 1);
          query = query.gte('supplied_date', localDate(start)).lte('supplied_date', localDate(today));
        }
        if (period === 'custom') {
          if (fromDate) query = query.gte('supplied_date', fromDate);
          if (toDate) query = query.lte('supplied_date', toDate);
        }
        return query;
      })()
    ]);
    const errors = [storeResult.error, invoiceResult.error].filter(Boolean);
    if (errors.length) setNotice(errors.map(error => error.message).join(' · '));
    else {
      setStores(storeResult.data || []);
      setInvoices(invoiceResult.data || []);
    }
    setBusy(false);
  }

  useEffect(() => { loadPerformance(); }, [userId, period, fromDate, toDate]);

  const totals = useMemo(() => invoices.reduce((sum, row) => ({
    count: sum.count + 1,
    target: sum.target + Number(row.target || 0),
    sales: sum.sales + Number(row.invoice_amount || 0),
    collections: sum.collections + Number(row.total_collected || 0),
    outstanding: sum.outstanding + Number(row.outstanding || 0),
    overdue: sum.overdue + Number(row.overdue_amount || 0)
  }), { count: 0, target: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0 }), [invoices]);

  const storePerformance = useMemo(() => {
    const byStore = new Map();
    for (const store of stores) byStore.set(store.id, {
      store, invoice_count: 0, target: 0, sales: 0, collections: 0, outstanding: 0, overdue: 0
    });
    for (const row of invoices) {
      const item = byStore.get(row.store_id);
      if (!item) continue;
      item.invoice_count += 1;
      item.target += Number(row.target || 0);
      item.sales += Number(row.invoice_amount || 0);
      item.collections += Number(row.total_collected || 0);
      item.outstanding += Number(row.outstanding || 0);
      item.overdue += Number(row.overdue_amount || 0);
    }
    return [...byStore.values()].sort((a,b) => a.store.store_name.localeCompare(b.store.store_name));
  }, [stores, invoices]);

  return <div className="rep-dashboard">
    <div className="rep-dashboard-head">
      <div>
        <div className="rep-eyebrow">YOUR SALES RESULTS</div>
        <h2>KPI</h2>
        <p>Welcome, {profile.full_name || 'Field Sales Supervisor (FSS)'}. Track results from the stores assigned to you.</p>
      </div>
      <button className="rep-refresh" onClick={loadPerformance} disabled={busy}><Activity size={16}/>{busy ? 'Updating…' : 'Refresh data'}</button>
    </div>
    <div className="rep-period-filter">
      <div className="rep-period-options">
        {['today','month','all','custom'].map(value => <button key={value} type="button" className={period === value ? 'active' : ''} onClick={() => setPeriod(value)}>{value === 'today' ? 'Today' : value === 'month' ? 'This month' : value === 'all' ? 'All time' : 'Custom range'}</button>)}
      </div>
      {period === 'custom' && <div className="rep-date-range">
        <label>From <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/></label>
        <label>To <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}/></label>
      </div>}
    </div>
    <div className="rep-kpi-grid">
      <article className="rep-kpi rep-kpi-sales"><div className="rep-kpi-top"><span>Sales achieved</span><span className="rep-kpi-icon"><TrendingUp size={19}/></span></div><strong>{money(totals.sales)}</strong><small>{totals.count} invoices in selected period</small></article>
      <article className="rep-kpi"><div className="rep-kpi-top"><span>Collections received</span><span className="rep-kpi-icon"><Wallet size={19}/></span></div><strong>{money(totals.collections)}</strong><small>Payments allocated to these invoices</small></article>
      <article className="rep-kpi"><div className="rep-kpi-top"><span>Outstanding balance</span><span className="rep-kpi-icon"><CreditCard size={19}/></span></div><strong>{money(totals.outstanding)}</strong><small>Unpaid balances on selected invoices</small></article>
      <article className="rep-kpi rep-kpi-alert"><div className="rep-kpi-top"><span>Overdue balance</span><span className="rep-kpi-icon"><AlertCircle size={19}/></span></div><strong>{money(totals.overdue)}</strong><small>Past-due unpaid balances</small></article>
    </div>
    <div className="rep-overview-strip">
      <div><span className="rep-strip-icon"><Store size={17}/></span><span><small>Assigned stores</small><strong>{stores.length}</strong></span></div>
      <div><span className="rep-strip-icon"><Target size={17}/></span><span><small>Sales target</small><strong>{money(totals.target)}</strong></span></div>
      <div><span className="rep-strip-icon"><TrendingUp size={17}/></span><span><small>Target achievement</small><strong>{totals.target > 0 ? (totals.sales / totals.target * 100).toFixed(1)+'%' : '—'}</strong></span></div>
      <div><span className="rep-strip-icon"><ClipboardList size={17}/></span><span><small>Invoices</small><strong>{totals.count}</strong></span></div>
    </div>
    <div className="rep-team-panel">
      <div className="rep-team-heading"><div><h3>My assigned stores</h3><p>Financial performance for each store currently assigned to your account.</p></div><span className="rep-count">{stores.length} stores</span></div>
      {busy && !stores.length ? <div className="empty-state">Loading your performance…</div> : storePerformance.length ? <div className="rep-team-list">
        {storePerformance.map(item => <section className="rep-person-card" key={item.store.id}>
          <div className="rep-person-head"><div className="rep-person-identity"><div className="rep-person-avatar"><Store size={19}/></div><div><h4>{item.store.store_name}</h4><p>{[item.store.city,item.store.lga,item.store.state].filter(Boolean).join(', ') || item.store.address || 'Location not added'}</p></div></div><div className="rep-assigned-count"><strong>{item.invoice_count}</strong><span>Invoices</span></div></div>
          <div className="rep-person-kpis"><div><small>Sales</small><strong>{money(item.sales)}</strong></div><div><small>Collections</small><strong>{money(item.collections)}</strong></div><div><small>Outstanding</small><strong>{money(item.outstanding)}</strong></div><div><small>Overdue</small><strong className={item.overdue > 0 ? 'rep-danger-text' : ''}>{money(item.overdue)}</strong></div></div>
          <div className="rep-achievement"><div><span>Target achievement</span><strong>{item.target > 0 ? (item.sales/item.target*100).toFixed(1)+'%' : 'No target set'}</strong></div><div className="rep-progress-track"><span style={{width: Math.min(item.target > 0 ? item.sales/item.target*100 : 0,100)+'%'}}/></div><small>{money(item.sales)} achieved of {money(item.target)} target</small></div>
        </section>)}
      </div> : <div className="empty-state"><Store size={24}/><strong>No assigned stores yet</strong><span>Your administrator has not assigned any active stores to your account.</span></div>}
    </div>
    <div className="rep-dashboard-note"><CheckCircle2 size={17}/><span>Only active stores assigned to your representative account are shown. Financial figures come from the CRM invoice and payment records. The date filter applies to invoice supply dates.</span></div>
  </div>;
}

function RepresentativesManager({ setNotice }) {
  const [reps, setReps] = useState([]);
  const [stores, setStores] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedRep, setSelectedRep] = useState('');
  const [selectedStore, setSelectedStore] = useState('');
  const [expandedRepId, setExpandedRepId] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ full_name: '', phone: '', address: '', position: 'Field Sales Supervisor (FSS)', active: true });
  const [busy, setBusy] = useState(false);

  async function loadData() {
    setBusy(true);
    const [repResult, storeResult, assignmentResult] = await Promise.all([
      supabase.from('profiles').select('id,full_name,email,phone,address,position,active,role').eq('role', 'representative').order('full_name'),
      supabase.from('stores').select('id,store_name,city,lga,state,active').order('store_name'),
      supabase.from('store_assignments').select('id,store_id,representative_id,assigned_at,assigned_by,active')
    ]);
    const errors = [repResult.error, storeResult.error, assignmentResult.error].filter(Boolean);
    if (errors.length) {
      setNotice(errors.map(error => error.message).join(' · '));
    } else {
      setReps(repResult.data || []);
      setStores(storeResult.data || []);
      setAssignments(assignmentResult.data || []);
    }
    setBusy(false);
  }

  useEffect(() => { loadData(); }, []);

  function startEdit(rep) {
    setEditing(rep.id);
    setForm({
      full_name: rep.full_name || '',
      phone: rep.phone || '',
      address: rep.address || '',
      position: rep.position || 'Field Sales Supervisor (FSS)',
      active: rep.active !== false
    });
    setNotice('');
  }

  async function saveProfile(e) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    const { error } = await supabase.from('profiles').update({
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      position: form.position.trim() || 'Field Sales Supervisor (FSS)',
      active: form.active
    }).eq('id', editing);
    if (error) setNotice(error.message);
    else {
      setEditing(null);
      setNotice('FSS profile updated.');
      await loadData();
    }
    setBusy(false);
  }

  async function addAssignment(e) {
    e.preventDefault();
    if (!selectedRep || !selectedStore) {
      setNotice('Select an FSS and a store.');
      return;
    }
    const existing = assignments.find(item =>
      item.representative_id === selectedRep &&
      item.store_id === selectedStore &&
      item.active !== false
    );
    if (existing) {
      setNotice('This store is already assigned to that FSS.');
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('store_assignments').insert({
      representative_id: selectedRep,
      store_id: selectedStore,
      active: true
    });
    if (error) setNotice(error.message);
    else {
      setSelectedStore('');
      setNotice('Store assigned successfully.');
      await loadData();
    }
    setBusy(false);
  }

  async function toggleAssignment(item) {
    setBusy(true);
    const { error } = await supabase.from('store_assignments')
      .update({ active: item.active === false })
      .eq('id', item.id);
    if (error) setNotice(error.message);
    else {
      setNotice(item.active === false ? 'Store assignment reactivated.' : 'Store assignment removed.');
      await loadData();
    }
    setBusy(false);
  }

  const activeAssignments = assignments.filter(item => item.active !== false);
  const filtered = reps.filter(rep =>
    [rep.full_name, rep.email, rep.phone, rep.position]
      .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );
  const repStoreCount = repId => activeAssignments.filter(item => item.representative_id === repId).length;
  const assignedStoreIds = new Set(activeAssignments.filter(item => item.representative_id === selectedRep).map(item => item.store_id));
  const repAssignments = assignments
    .filter(item => item.representative_id === selectedRep)
    .map(item => ({ ...item, store: stores.find(store => store.id === item.store_id) }))
    .sort((a, b) => String(a.store?.store_name || '').localeCompare(String(b.store?.store_name || '')));

  return <div className="stores-workspace sales-representative-directory-workspace">
    <div className="section-title">
      <div><h2>Sales representative directory</h2><p>Manage team profiles and control which stores each representative can access.</p></div>
      <button className="secondary-btn" onClick={loadData} disabled={busy}><Activity size={16}/> {busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>

    <div className="info-note"><CheckCircle2 size={18}/><span><strong>Adding a team login:</strong> First create the representative's login under Supabase Authentication → Users. The database trigger creates their representative profile automatically. Then refresh this page to edit their details and assign stores.</span></div>


    <div className="panel">
      <div className="panel-heading"><div><h2>Representatives</h2><p>{reps.length} team members registered</p></div><span className="table-count">{reps.filter(rep => rep.active !== false).length} active</span></div>
      <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email or phone…"/></div>
      {busy && reps.length === 0 ? <div className="empty-state">Loading representatives…</div> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>Representative</th><th>Phone</th><th>Position</th><th>Assigned stores</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {filtered.map(rep => <Fragment key={rep.id}><tr className={editing === rep.id ? 'invoice-row-editing' : ''}>
          <td><strong>{rep.full_name || 'Unnamed FSS'}</strong><br/><small>{rep.email || '—'}</small></td>
          <td>{rep.phone || '—'}</td><td>{rep.position || 'Field Sales Supervisor (FSS)'}</td>
          <td>
            <button type="button" className="assigned-count-toggle" onClick={() => setExpandedRepId(current => current === rep.id ? '' : rep.id)}>
              {repStoreCount(rep.id)} {repStoreCount(rep.id) === 1 ? 'store' : 'stores'} <ChevronDown size={14} className={expandedRepId === rep.id ? 'chevron-open' : ''}/>
            </button>
            {expandedRepId === rep.id && <div className="assigned-store-dropdown">
              {activeAssignments.filter(item => item.representative_id === rep.id).map(item => {
                const store = stores.find(entry => entry.id === item.store_id);
                return <div className="assigned-store-option" key={item.id}><Store size={13}/><span>{store?.store_name || 'Store not found'}</span>{store?.city && <small>{store.city}</small>}</div>;
              })}
              {repStoreCount(rep.id) === 0 && <div className="assigned-store-empty">No active stores assigned.</div>}
            </div>}
          </td>
          <td><span className={rep.active === false ? 'status-inactive' : 'status-active'}>{rep.active === false ? 'Inactive' : 'Active'}</span></td>
          <td><div className="row-actions"><button onClick={() => { setSelectedRep(rep.id); startEdit(rep); }}>Edit</button><button onClick={async () => {
            setBusy(true);
            const { error } = await supabase.from('profiles').update({ active: rep.active === false }).eq('id', rep.id);
            if (error) setNotice(error.message);
            else { setNotice(rep.active === false ? 'FSS activated.' : 'FSS deactivated.'); await loadData(); }
            setBusy(false);
          }}>{rep.active === false ? 'Activate' : 'Deactivate'}</button><button onClick={() => setSelectedRep(rep.id)}>Manage stores</button></div></td>
        </tr>{editing === rep.id && <tr className="invoice-inline-edit-row"><td colSpan={6}><form className="invoice-inline-edit-form" onSubmit={saveProfile}><div className="panel-heading"><div><h3>Edit representative — {rep.full_name || 'Selected representative'}</h3><p>Update this team member directly beneath their record.</p></div><button type="button" className="icon-btn" onClick={() => setEditing(null)}><X size={18}/></button></div><div className="store-form-grid"><label>Full name *<input required value={form.full_name} onChange={e => setForm({...form,full_name:e.target.value})}/></label><label>Phone number<input value={form.phone} onChange={e => setForm({...form,phone:e.target.value})} placeholder="080…"/></label><label>Position<input value={form.position} onChange={e => setForm({...form,position:e.target.value})} placeholder="Sales Representative"/></label><label>Account status<select value={form.active ? 'active' : 'inactive'} onChange={e => setForm({...form,active:e.target.value === 'active'})}><option value="active">Active</option><option value="inactive">Inactive</option></select></label><label className="wide-field">Address<input value={form.address} onChange={e => setForm({...form,address:e.target.value})} placeholder="Residential address"/></label></div><div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setEditing(null)}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div></form></td></tr>}</Fragment>)}
      </tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Users size={23}/></div><strong>{search ? 'No matching representatives' : 'No representatives registered yet'}</strong><span>{search ? 'Try another search.' : 'Create a representative login in Supabase Authentication, then refresh this page.'}</span></div>}
    </div>

    <div className="panel" style={{marginTop:18}}>
      <div className="panel-heading"><div><h2>Store assignments</h2><p>Assign a store to one representative. Representatives only see stores assigned to them.</p></div></div>
      <form className="store-form-grid" onSubmit={addAssignment}>
        <label>Representative *
          <select required value={selectedRep} onChange={e => setSelectedRep(e.target.value)}>
            <option value="">Select representative</option>
            {reps.map(rep => <option key={rep.id} value={rep.id}>{rep.full_name || rep.email}</option>)}
          </select>
        </label>
        <label>Store *
          <select required value={selectedStore} onChange={e => setSelectedStore(e.target.value)}>
            <option value="">Select store</option>
            {stores.filter(store => store.active !== false && !assignedStoreIds.has(store.id)).map(store => <option key={store.id} value={store.id}>{store.store_name}</option>)}
          </select>
        </label>
        <div className="wide-field form-footer"><button className="primary-small" disabled={busy || !selectedRep || !selectedStore}><Plus size={15}/> Assign store</button></div>
      </form>
      {selectedRep ? <div className="table-scroll"><table><thead><tr><th>Store</th><th>Location</th><th>Assigned date</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {repAssignments.map(item => <tr key={item.id}>
          <td><strong>{item.store?.store_name || 'Store not found'}</strong></td>
          <td>{[item.store?.city,item.store?.lga,item.store?.state].filter(Boolean).join(', ') || '—'}</td>
          <td>{item.assigned_at ? new Date(item.assigned_at).toLocaleDateString('en-NG') : '—'}</td>
          <td><span className={item.active === false ? 'status-inactive' : 'status-active'}>{item.active === false ? 'Inactive' : 'Active'}</span></td>
          <td><div className="row-actions"><button onClick={() => toggleAssignment(item)}>{item.active === false ? 'Reactivate' : 'Unassign'}</button></div></td>
        </tr>)}
        {repAssignments.length === 0 && <tr><td colSpan="5">No stores assigned to this representative yet.</td></tr>}
      </tbody></table></div> : <div className="empty-state"><span>Select a representative above to view and manage their store assignments.</span></div>}
    </div>
  </div>;
}


function RepresentativeActivityReport({ setNotice }) {
  const [reps, setReps] = useState([]);
  const [stores, setStores] = useState([]);
  const [activities, setActivities] = useState([]);
  const [visits, setVisits] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadReport() {
    setBusy(true);
    setNotice('');
    const [repResult, storeResult, activityResult, visitResult, followupResult] = await Promise.all([
      supabase.from('profiles').select('id,full_name,active').eq('role', 'representative').eq('active', true).is('deleted_at', null).order('full_name'),
      supabase.from('stores').select('id,store_name,city,lga,state').order('store_name'),
      supabase.from('activities').select('id,store_id,representative_id,activity_type,message,outcome,next_follow_up,created_at').order('created_at', { ascending: false }),
      supabase.from('store_visits').select('id,store_id,representative_id,latitude,longitude,visit_time,notes,outcome').order('visit_time', { ascending: false }),
      supabase.from('store_followups').select('id,store_id,follow_up_type,due_date,status,notes,outcome,call_result,customer_response,commitment,next_follow_up_date,created_by,completed_at,created_at,updated_at').order('created_at', { ascending: false })
    ]);
    const errors = [repResult.error, storeResult.error, activityResult.error, visitResult.error, followupResult.error].filter(Boolean);
    if (errors.length) {
      setNotice(errors.map(error => error.message).join(' · '));
      setBusy(false);
      return;
    }
    setReps(repResult.data || []);
    setStores(storeResult.data || []);
    setActivities(activityResult.data || []);
    setVisits(visitResult.data || []);
    setFollowups(followupResult.data || []);
    setBusy(false);
  }

  useEffect(() => { loadReport(); }, []);

  const report = useMemo(() => {
    const storeMap = new Map(stores.map(store => [store.id, store]));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
    return reps.map(rep => {
      const repActivities = activities.filter(row => row.representative_id === rep.id).map(row => ({ ...row, store: storeMap.get(row.store_id) }));
      const repVisits = visits.filter(row => row.representative_id === rep.id).map(row => ({ ...row, store: storeMap.get(row.store_id) }));
      const repFollowups = followups.filter(row => row.created_by === rep.id).map(row => ({ ...row, store: storeMap.get(row.store_id) }));
      const completed = repFollowups.filter(row => row.status === 'completed');
      const pending = repFollowups.filter(row => row.status === 'pending');
      const overdue = pending.filter(row => row.due_date < today);
      const responses = repFollowups.filter(row => row.customer_response || row.outcome);
      const commitments = repFollowups.filter(row => row.commitment);
      const calls = repActivities.filter(row => String(row.activity_type || '').toLowerCase().includes('call'));
      // Older call reminders were stored on activities.next_follow_up, not store_followups.
      const pendingCalls = calls.filter(row => row.next_follow_up);
      const overdueCalls = pendingCalls.filter(row => row.next_follow_up < today);
      const latest = [
        ...repActivities.map(row => ({ date: row.created_at, type: row.activity_type || 'Activity' })),
        ...repVisits.map(row => ({ date: row.visit_time, type: 'Store visit' })),
        ...repFollowups.map(row => ({ date: row.updated_at || row.created_at, type: 'Follow-up' }))
      ].filter(row => row.date).sort((a,b) => new Date(b.date) - new Date(a.date))[0];
      return {
        ...rep, repActivities, repVisits, repFollowups, completed, pending, overdue, responses, commitments, calls, pendingCalls, overdueCalls, latest,
        totalInteractions: repActivities.length + repVisits.length,
      };
    });
  }, [reps, stores, activities, visits, followups]);

  const filtered = report.filter(rep =>
    String(rep.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
    [...rep.repActivities, ...rep.repVisits, ...rep.repFollowups].some(row => {
      const store = stores.find(item => item.id === row.store_id);
      return [store?.store_name, store?.city, store?.lga, row.activity_type, row.message, row.notes, row.customer_response, row.commitment]
        .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()));
    })
  );
  const summary = filtered.reduce((acc, rep) => ({
    reps: acc.reps + 1,
    visits: acc.visits + rep.repVisits.length,
    activities: acc.activities + rep.repActivities.length,
    completed: acc.completed + rep.completed.length,
    pending: acc.pending + rep.pending.length + rep.pendingCalls.length,
    overdue: acc.overdue + rep.overdue.length + rep.overdueCalls.length,
    responses: acc.responses + rep.responses.length
  }), { reps: 0, visits: 0, activities: 0, completed: 0, pending: 0, overdue: 0, responses: 0 });

  const dateText = value => value ? new Date(value).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }) : '—';
  const storeText = row => {
    const store = stores.find(item => item.id === row.store_id);
    return store ? store.store_name + ([store.city, store.lga].filter(Boolean).length ? ' · ' + [store.city, store.lga].filter(Boolean).join(', ') : '') : 'Store not found';
  };

  return <div className="activity-report">
    <div className="activity-report-hero">
      <div><span>FIELD TEAM MONITORING</span><h2>Representative activity & visits</h2><p>Review store visits, customer contacts, follow-up outcomes and pending commitments.</p></div>
      <button className="rep-refresh" onClick={loadReport} disabled={busy}><Activity size={16}/>{busy ? 'Updating…' : 'Refresh report'}</button>
    </div>
    <div className="activity-report-kpis">
      <div><small>Store visits</small><strong>{summary.visits}</strong></div>
      <div><small>Activities logged</small><strong>{summary.activities}</strong></div>
      <div><small>Follow-ups completed</small><strong>{summary.completed}</strong></div>
      <div><small>Pending follow-ups</small><strong>{summary.pending}</strong></div>
      <div className="activity-report-alert"><small>Overdue follow-ups</small><strong>{summary.overdue}</strong></div>
      <div><small>Customer responses</small><strong>{summary.responses}</strong></div>
    </div>
    <div className="panel activity-report-panel">
      <div className="panel-heading"><div><h2>Team activity report</h2><p>{summary.reps} representatives · visits and records attributed to the representative ID saved on each record.</p></div><span className="table-count">{filtered.length} shown</span></div>
      <div className="activity-report-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search representative, store or customer response…"/></div>
      {busy && report.length === 0 ? <div className="empty-state">Loading activity records…</div> : filtered.length ? <div className="activity-report-list">
        {filtered.map(rep => <section className="activity-rep-card" key={rep.id}>
          <div className="activity-rep-head">
            <div className="activity-rep-avatar">{(rep.full_name || 'R').trim().slice(0,1).toUpperCase()}</div>
            <div className="activity-rep-name"><strong>{rep.full_name || 'Unnamed FSS'}</strong><span>Active sales representative</span></div>
            <div className="activity-last-seen"><small>Latest recorded activity</small><strong>{rep.latest ? dateText(rep.latest.date) : 'No activity yet'}</strong></div>
          </div>
          <div className="activity-rep-metrics">
            <div><small>Visits</small><strong>{rep.repVisits.length}</strong></div>
            <div><small>Activities</small><strong>{rep.repActivities.length}</strong></div>
            <div><small>Calls logged</small><strong>{rep.calls.length}</strong></div>
            <div><small>Completed</small><strong>{rep.completed.length}</strong></div>
            <div><small>Pending calls & follow-ups</small><strong>{rep.pending.length + rep.pendingCalls.length}</strong></div>
            <div><small>Overdue</small><strong className={rep.overdue.length + rep.overdueCalls.length ? 'activity-danger' : ''}>{rep.overdue.length + rep.overdueCalls.length}</strong></div>
          </div>
          <details className="activity-rep-details">
            <summary>View visits, activities and customer follow-ups <span>{rep.totalInteractions + rep.repFollowups.length} records</span></summary>
            <div className="activity-detail-section"><h4>Store visits ({rep.repVisits.length})</h4>
              {rep.repVisits.length ? <div className="activity-record-list">{rep.repVisits.map(row => <article key={'v'+row.id}><div><strong>{storeText(row)}</strong><small>{dateText(row.visit_time)}</small></div><p>{row.notes || 'No visit notes recorded.'}</p>{row.outcome && <span>Outcome: {row.outcome}</span>}{row.latitude != null && row.longitude != null && <small>Location captured: {Number(row.latitude).toFixed(5)}, {Number(row.longitude).toFixed(5)}</small>}</article>)}</div> : <p className="activity-empty">No store visits recorded.</p>}
            </div>
            <div className="activity-detail-section"><h4>Activities and calls ({rep.repActivities.length})</h4>
              {rep.repActivities.length ? <div className="activity-record-list">{rep.repActivities.map(row => <article key={'a'+row.id}><div><strong>{storeText(row)} · {row.activity_type || 'Activity'}</strong><small>{dateText(row.created_at)}</small></div>{row.message && <p>{row.message}</p>}{row.outcome && <span>Outcome: {row.outcome}</span>}{row.next_follow_up && <small>Next follow-up: {row.next_follow_up}</small>}</article>)}</div> : <p className="activity-empty">No activities recorded.</p>}
            </div>
            <div className="activity-detail-section"><h4>Pending calls from earlier activity records ({rep.pendingCalls.length})</h4>
              {rep.pendingCalls.length ? <div className="activity-record-list">{rep.pendingCalls.map(row => <article key={'pc'+row.id}><div><strong>{storeText(row)} · {row.activity_type || 'Call'}</strong><small>Call logged {dateText(row.created_at)} · Next follow-up {row.next_follow_up}</small></div><span className={row.next_follow_up < today ? 'activity-danger' : 'activity-complete'}>{row.next_follow_up < today ? 'Overdue call' : 'Pending call'}</span>{row.message && <p>{row.message}</p>}{row.outcome && <p>Last outcome: {row.outcome}</p>}</article>)}</div> : <p className="activity-empty">No pending calls saved in earlier activity records.</p>}
            </div>
            <div className="activity-detail-section"><h4>Customer follow-ups ({rep.repFollowups.length})</h4>
              {rep.repFollowups.length ? <div className="activity-record-list">{rep.repFollowups.map(row => <article key={'f'+row.id}><div><strong>{storeText(row)} · {row.follow_up_type}</strong><small>Created {dateText(row.created_at)} · Due {row.due_date || '—'}</small></div><span className={row.status === 'completed' ? 'activity-complete' : row.status === 'pending' && row.due_date < new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) ? 'activity-danger' : ''}>{row.status}</span>{row.call_result && <small>Call: {row.call_result.replaceAll('_',' ')}</small>}{row.customer_response && <p>Customer: {row.customer_response}</p>}{row.commitment && <p>Commitment: {row.commitment}</p>}{row.next_follow_up_date && <small>Next contact: {row.next_follow_up_date}</small>}{row.notes && <p>Notes: {row.notes}</p>}</article>)}</div> : <p className="activity-empty">No follow-ups recorded by this representative.</p>}
            </div>
          </details>
        </section>)}
      </div> : <div className="empty-state"><Users size={24}/><strong>{search ? 'No matching activity records' : 'No representatives found'}</strong><span>{search ? 'Try another search.' : 'Activity records will appear here as your team logs visits and follow-ups.'}</span></div>}
    </div>
    <div className="rep-dashboard-note"><CheckCircle2 size={17}/><span>Visit and activity totals come from their representative_id fields. Follow-up records are attributed using created_by. Location coordinates appear only when a representative has recorded them during a visit.</span></div>
  </div>;
}



function InactiveStoresDirectory({ userId, profile, isAdmin, isLimitedAdmin, setNotice }) {
  const [stores, setStores] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [schedulingStoreId, setSchedulingStoreId] = useState('');
  const [today, setToday] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }));

  function dateDaysBetween(startDate, endDate) {
    if (!startDate || !endDate) return 0;
    const start = new Date(startDate + 'T00:00:00Z').getTime();
    const end = new Date(endDate + 'T00:00:00Z').getTime();
    return Math.max(0, Math.floor((end - start) / 86400000));
  }

  function formatDate(value) {
    if (!value) return 'No purchase recorded';
    const date = new Date(value + 'T12:00:00Z');
    return new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }).format(date);
  }

  async function loadInactiveStores() {
    setBusy(true);
    const currentToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
    setToday(currentToday);
    const [storeResult, invoiceResult, assignmentResult, followupResult] = await Promise.all([
      supabase.from('stores').select('id,store_name,phone,contact_person,city,lga,state,created_at').eq('active', true).order('store_name'),
      supabase.from('sales_invoices').select('store_id,supplied_date,is_opening_balance').not('supplied_date', 'is', null),
      supabase.from('store_assignments').select('store_id,representative_id,active').eq('active', true),
      supabase.from('store_followups').select('id,store_id,status,due_date,notes,created_at').eq('follow_up_type', 'order').order('created_at', { ascending: false })
    ]);
    const errors = [storeResult.error, invoiceResult.error, assignmentResult.error, followupResult.error].filter(Boolean);
    if (errors.length) {
      setNotice('Could not load inactive stores: ' + errors.map(error => error.message).join(' · '));
      setBusy(false);
      return;
    }

    const representativeIds = [...new Set((assignmentResult.data || []).map(row => row.representative_id).filter(Boolean))];
    let representativeProfiles = [];
    if (representativeIds.length && (isAdmin || isLimitedAdmin)) {
      const { data, error } = await supabase.from('profiles').select('id,full_name').in('id', representativeIds);
      if (!error) representativeProfiles = data || [];
    }
    if (!isAdmin && !isLimitedAdmin && profile?.full_name) {
      representativeProfiles = [{ id: userId, full_name: profile.full_name }];
    }

    const lastPurchaseByStore = {};
    for (const invoice of invoiceResult.data || []) {
      if (invoice.is_opening_balance || !invoice.supplied_date) continue;
      const previous = lastPurchaseByStore[invoice.store_id];
      if (!previous || invoice.supplied_date > previous) lastPurchaseByStore[invoice.store_id] = invoice.supplied_date;
    }
    const profileById = Object.fromEntries(representativeProfiles.map(row => [row.id, row.full_name]));
    const assignmentsByStore = {};
    for (const row of assignmentResult.data || []) {
      if (!row.active) continue;
      const names = assignmentsByStore[row.store_id] || [];
      const name = profileById[row.representative_id];
      if (name && !names.includes(name)) names.push(name);
      assignmentsByStore[row.store_id] = names;
    }
    const latestFollowupByStore = {};
    for (const row of followupResult.data || []) {
      if (!String(row.notes || '').includes('[INACTIVE-STORE]')) continue;
      if (!latestFollowupByStore[row.store_id]) latestFollowupByStore[row.store_id] = row;
    }

    const inactive = (storeResult.data || []).map(store => {
      const lastPurchaseDate = lastPurchaseByStore[store.id] || null;
      const registrationDate = store.created_at
        ? new Date(store.created_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
        : currentToday;
      const referenceDate = lastPurchaseDate || registrationDate;
      const daysInactive = dateDaysBetween(referenceDate, currentToday);
      return {
        ...store,
        lastPurchaseDate,
        registrationDate,
        referenceDate,
        daysInactive,
        representativeNames: assignmentsByStore[store.id] || [],
        latestFollowup: latestFollowupByStore[store.id] || null
      };
    }).filter(store => store.daysInactive >= 30)
      .sort((a, b) => b.daysInactive - a.daysInactive || a.store_name.localeCompare(b.store_name));

    setStores(inactive);
    setAssignments(assignmentResult.data || []);
    setFollowups(followupResult.data || []);
    setBusy(false);
  }

  useEffect(() => { loadInactiveStores(); }, [userId]);

  async function scheduleStoreFollowup(store) {
    setSchedulingStoreId(store.id);
    const lastPurchaseText = store.lastPurchaseDate ? formatDate(store.lastPurchaseDate) : 'No purchase recorded since registration';
    const notes = '[INACTIVE-STORE] 30-day purchase inactivity follow-up. ' +
      'Last purchase: ' + lastPurchaseText + '. ' +
      'Store has been inactive for ' + store.daysInactive + ' days. Contact the store to check stock requirements and discuss the next order.';
    const { error } = await supabase.from('store_followups').insert({
      store_id: store.id,
      follow_up_type: 'order',
      due_date: today,
      notes,
      created_by: userId
    });
    if (error) {
      setNotice('Could not schedule this follow-up: ' + error.message);
    } else {
      setNotice('Follow-up scheduled for ' + store.store_name + '.');
      await loadInactiveStores();
    }
    setSchedulingStoreId('');
  }

  function whatsappUrl(store) {
    let phone = String(store.phone || '').replace(/\D/g, '');
    if (phone.startsWith('0')) phone = '234' + phone.slice(1);
    else if (phone.length === 10) phone = '234' + phone;
    if (!phone) return '';
    const contact = store.contact_person || store.store_name || 'there';
    const lastPurchase = store.lastPurchaseDate ? 'Our records show that your last purchase was on ' + formatDate(store.lastPurchaseDate) + '.' : 'Our records show that we have not yet recorded a purchase for your store.';
    const message = 'Good day ' + contact + ',\n\n' +
      'I hope business is going well.\n\n' +
      'This is a friendly check-in from Zane C Merchant Enterprise. ' + lastPurchase +
      ' We would like to know if you have any current stock requirements or products you would like us to supply.\n\n' +
      'Please let us know how we can support your next order. We appreciate your business and look forward to hearing from you.\n\n' +
      'Thank you,\nZane C Merchant Enterprise';
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message);
  }

  const visibleStores = stores.filter(store =>
    [store.store_name, store.phone, store.contact_person, store.city, store.lga, ...store.representativeNames]
      .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );
  const noPurchaseCount = stores.filter(store => !store.lastPurchaseDate).length;
  const scheduledCount = stores.filter(store => store.latestFollowup?.status === 'pending').length;

  return <div className="inactive-stores-workspace">
    <div className="section-title">
      <div><h2>Inactive Stores</h2><p>Stores with no recorded purchase in the last 30 days.</p></div>
      <button type="button" className="secondary-btn" onClick={loadInactiveStores} disabled={busy}><Activity size={15} className={busy ? 'refreshing-icon' : ''}/>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    <div className="inactive-store-summary">
      <div><span>Inactive stores</span><strong>{stores.length}</strong><small>30 days or more without a purchase</small></div>
      <div><span>No purchase history</span><strong>{noPurchaseCount}</strong><small>Stores with no recorded sales invoice</small></div>
      <div><span>Follow-ups scheduled</span><strong>{scheduledCount}</strong><small>Pending inactivity follow-ups</small></div>
    </div>
    <div className="panel inactive-store-list-panel">
      <div className="panel-heading"><div><h2>Stores requiring attention</h2><p>Purchase activity is measured using invoice supply dates, not payment dates.</p></div><span className="table-count">{visibleStores.length} stores</span></div>
      <div className="inactive-store-toolbar">
        <div className="store-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search store, phone or representative…"/></div>
      </div>
      {visibleStores.length ? <div className="inactive-store-cards">
        {visibleStores.map(store => {
          const wa = whatsappUrl(store);
          const followup = store.latestFollowup;
          return <article className="inactive-store-card" key={store.id}>
            <div className="inactive-store-card-heading">
              <div><h3>{store.store_name}</h3><p>{[store.city, store.lga, store.state].filter(Boolean).join(', ') || 'Location not recorded'}</p></div>
              <span className="inactive-days-badge">{store.daysInactive} days inactive</span>
            </div>
            <div className="inactive-store-details">
              <div><small>Last purchase</small><strong>{store.lastPurchaseDate ? formatDate(store.lastPurchaseDate) : 'No purchase recorded'}</strong></div>
              <div><small>Phone number</small><strong>{store.phone || 'Not provided'}</strong></div>
              <div><small>Assigned FSS</small><strong>{store.representativeNames.length ? store.representativeNames.join(', ') : 'Unassigned'}</strong></div>
              <div><small>Follow-up status</small><strong className={followup?.status === 'pending' ? 'inactive-followup-pending' : followup?.status === 'completed' ? 'inactive-followup-complete' : ''}>{followup?.status === 'pending' ? 'Pending follow-up' : followup?.status === 'completed' ? 'Previously completed' : 'Not scheduled'}</strong></div>
            </div>
            <div className="inactive-store-actions">
              {followup?.status === 'pending'
                ? <span className="inactive-followup-note"><CheckCircle2 size={15}/> Follow-up already scheduled for {followup.due_date}</span>
                : <button type="button" className="primary-small" disabled={!!schedulingStoreId} onClick={() => scheduleStoreFollowup(store)}>{schedulingStoreId === store.id ? 'Scheduling…' : 'Schedule follow-up'}</button>}
              {wa && <a className="followup-whatsapp" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14}/> WhatsApp message</a>}
              {store.phone && <a className="followup-call" href={'tel:' + String(store.phone).replace(/[^\d+]/g, '')}><PhoneCall size={14}/> Call store</a>}
            </div>
          </article>;
        })}
      </div> : <div className="empty-state"><div className="empty-icon"><Store size={23}/></div><strong>{busy ? 'Checking purchase records…' : search ? 'No matching inactive stores' : 'No inactive stores found'}</strong><span>{busy ? 'Please wait while the latest invoices are checked.' : search ? 'Try another store name or phone number.' : 'All active stores have purchased within the last 30 days, or are not yet 30 days old.'}</span></div>}
    </div>
    <div className="rep-dashboard-note"><CheckCircle2 size={17}/><span>Inactive stores are checked daily. Notifications are sent to administrators and the Field Sales Supervisor assigned to each store. Opening-balance records and customer payments do not count as purchases.</span></div>
  </div>;
}

function FollowUpCentre({ isAdmin, isReadOnly = false, setNotice }) {
  const [stores, setStores] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [balances, setBalances] = useState({});
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('pending');
  const [busy, setBusy] = useState(false);
  const [editingOutcomeId, setEditingOutcomeId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [outcomeForm, setOutcomeForm] = useState({ call_result: 'answered', customer_response: '', commitment: '', next_follow_up_date: '' });
  const [form, setForm] = useState({
    store_id: '', follow_up_type: 'payment',
    due_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }),
    notes: ''
  });

  async function loadFollowups() {
    setBusy(true);
    const [storeResult, followupResult, reportResult] = await Promise.all([
      supabase.from('stores').select('id,store_name,phone,contact_person,city,lga').eq('active', true).order('store_name'),
      supabase.from('store_followups').select('id,store_id,follow_up_type,due_date,status,notes,outcome,call_result,customer_response,commitment,next_follow_up_date,created_by,completed_at,created_at,stores(store_name,phone,city)').order('due_date', { ascending: true }),
      supabase.from('invoice_financial_report').select('store_id,outstanding,overdue_amount')
    ]);
    const errors = [storeResult.error, followupResult.error, reportResult.error].filter(Boolean);
    if (errors.length) {
      setNotice(errors.map(error => error.message).join(' · '));
      setBusy(false);
      return;
    }
    const balanceMap = {};
    for (const row of reportResult.data || []) {
      const current = balanceMap[row.store_id] || { outstanding: 0, overdue: 0 };
      current.outstanding += Number(row.outstanding || 0);
      current.overdue += Number(row.overdue_amount || 0);
      balanceMap[row.store_id] = current;
    }
    setStores(storeResult.data || []);
    setFollowups(followupResult.data || []);
    setBalances(balanceMap);
    setBusy(false);
  }

  useEffect(() => { loadFollowups(); }, []);

  async function saveFollowup(event) {
    event.preventDefault();
    if (!form.store_id) { setNotice('Please select a store.'); return; }
    setBusy(true);
    const { error } = await supabase.from('store_followups').insert({
      store_id: form.store_id,
      follow_up_type: form.follow_up_type,
      due_date: form.due_date,
      notes: form.notes.trim() || null
    });
    if (error) setNotice(error.message);
    else {
      setNotice('Follow-up scheduled successfully.');
      setShowForm(false);
      setForm({ store_id: '', follow_up_type: 'payment', due_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }), notes: '' });
      await loadFollowups();
    }
    setBusy(false);
  }

  async function updateFollowup(item, status) {
    setBusy(true);
    const payload = { status, completed_at: status === 'completed' ? new Date().toISOString() : null };
    const { error } = await supabase.from('store_followups').update(payload).eq('id', item.id);
    if (error) setNotice(error.message);
    else { setNotice(status === 'completed' ? 'Follow-up marked completed.' : 'Follow-up reopened.'); await loadFollowups(); }
    setBusy(false);
  }

  async function deleteFollowup(item) {
    setBusy(true);
    const { error } = await supabase.from('store_followups').delete().eq('id', item.id);
    if (error) {
      setNotice('Could not delete follow-up: ' + error.message);
      setBusy(false);
      return;
    }
    setNotice('Follow-up task deleted.');
    setConfirmDeleteId(null);
    await loadFollowups();
    setBusy(false);
  }

  function openOutcomeEditor(item) {
    setEditingOutcomeId(item.id);
    setOutcomeForm({ call_result: item.call_result || 'answered', customer_response: item.customer_response || '', commitment: item.commitment || '', next_follow_up_date: item.next_follow_up_date || '' });
  }

  async function saveCallOutcome(item) {
    setBusy(true);
    const payload = { call_result: outcomeForm.call_result || null, customer_response: outcomeForm.customer_response.trim() || null, commitment: outcomeForm.commitment.trim() || null, next_follow_up_date: outcomeForm.next_follow_up_date || null, outcome: outcomeForm.customer_response.trim() || null };
    const { error } = await supabase.from('store_followups').update(payload).eq('id', item.id);
    if (error) setNotice(error.message);
    else { setNotice('Call outcome saved successfully.'); setEditingOutcomeId(null); await loadFollowups(); }
    setBusy(false);
  }

  function whatsappLink(item) {
    const store = stores.find(row => row.id === item.store_id) || item.stores || {};
    const phone = String(store.phone || '').replace(/\D/g, '');
    if (!phone) return '';
    const balance = balances[item.store_id] || { outstanding: 0, overdue: 0 };
    const due = balance.outstanding;
    const message = item.follow_up_type === 'payment'
      ? 'Hello ' + (store.contact_person || 'there') + ', this is a friendly payment reminder from Zane C Merchant Enterprise. Your outstanding account balance is ' + money(due) + '. Please let us know when payment can be made. Thank you.'
      : 'Hello ' + (store.contact_person || 'there') + ', this is ' + (item.follow_up_type === 'order' ? 'a follow-up on your next order' : 'a relationship check-in') + ' from Zane C Merchant Enterprise. Please let us know how we can assist. Thank you.';
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message);
  }

  function callLink(item) {
    const store = stores.find(row => row.id === item.store_id) || item.stores || {};
    const rawPhone = String(store.phone || '').trim();
    if (!rawPhone) return '';
    const phone = rawPhone.replace(/[^\\d+]/g, '');
    return phone ? 'tel:' + phone : '';
  }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  const isPastDue = item => item.status === 'pending' && item.due_date < today;
  const visible = followups.filter(item => {
    const matchesStatus = filter === 'all' ||
      (filter === 'pending' ? item.status === 'pending' && !isPastDue(item) :
       filter === 'past_due' ? isPastDue(item) : item.status === filter);
    const storeName = item.stores?.store_name || '';
    const matchesSearch = [storeName, item.follow_up_type, item.notes].some(value => String(value || '').toLowerCase().includes(search.toLowerCase()));
    return matchesStatus && matchesSearch;
  });
  const pendingCount = followups.filter(item => item.status === 'pending' && !isPastDue(item)).length;
  const completedCount = followups.filter(item => item.status === 'completed').length;
  const overdueCount = followups.filter(isPastDue).length;

  return <div className="followup-workspace">
    <div className="followup-hero">
      <div><span className="followup-eyebrow">CUSTOMER RELATIONSHIP MANAGEMENT</span><h2>Follow-up centre</h2><p>Keep payment, order and relationship follow-ups organised.</p></div>
      <button className="followup-add" onClick={() => setShowForm(v => !v)}><Plus size={16}/> Schedule follow-up</button>
    </div>
    <div className="followup-stats" aria-label="Follow-up status filters">
      <button type="button" className={'followup-stat-card' + (filter === 'pending' ? ' active' : '')} aria-pressed={filter === 'pending'} onClick={() => setFilter('pending')}><span>Pending</span><strong>{pendingCount}</strong><small>View pending tasks</small></button>
      <button type="button" className={'followup-stat-card' + (filter === 'completed' ? ' active' : '')} aria-pressed={filter === 'completed'} onClick={() => setFilter('completed')}><span>Completed</span><strong>{completedCount}</strong><small>View completed tasks</small></button>
      <button type="button" className={'followup-stat-card followup-stat-alert' + (filter === 'past_due' ? ' active' : '')} aria-pressed={filter === 'past_due'} onClick={() => setFilter('past_due')}><span>Past due</span><strong>{overdueCount}</strong><small>View overdue tasks</small></button>
    </div>
    {showForm && <form className="panel followup-form" onSubmit={saveFollowup}>
      <div className="panel-heading"><div><h2>Schedule a follow-up</h2><p>Choose the store and the reason for contacting them.</p></div><button type="button" className="icon-btn" onClick={() => setShowForm(false)}><X size={18}/></button></div>
      <div className="followup-form-grid">
        <label>Store *<select required value={form.store_id} onChange={e => setForm({ ...form, store_id: e.target.value })}><option value="">Select a store</option>{stores.map(store => <option key={store.id} value={store.id}>{store.store_name}</option>)}</select></label>
        <label>Follow-up type<select value={form.follow_up_type} onChange={e => setForm({ ...form, follow_up_type: e.target.value })}><option value="payment">Payment reminder</option><option value="order">Order follow-up</option><option value="relationship">Relationship check</option><option value="visit">Store visit</option><option value="other">Other</option></select></label>
        <label>Due date<input type="date" required value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })}/></label>
        <label className="followup-wide">Notes<textarea rows="3" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="What should be discussed or checked?"/></label>
      </div>
      <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save follow-up'}</button></div>
    </form>}
    <div className="panel followup-list-panel">
      <div className="panel-heading"><div><h2>Follow-up tasks</h2><p>{isAdmin || isReadOnly ? 'Team-wide follow-up records.' : 'Follow-ups you have scheduled for your assigned stores.'}</p></div><button className="secondary-btn" onClick={loadFollowups} disabled={busy}><Activity size={15}/> Refresh</button></div>
      <div className="followup-toolbar">
        <div className="store-search"><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search store or task…"/></div>
        <select value={filter} onChange={e => setFilter(e.target.value)}><option value="pending">Pending</option><option value="completed">Completed</option><option value="past_due">Past due</option><option value="cancelled">Cancelled</option><option value="all">All tasks</option></select>
      </div>
      {visible.length ? <div className="followup-cards">{visible.map(item => {
        const store = stores.find(row => row.id === item.store_id) || item.stores || {};
        const balance = balances[item.store_id] || { outstanding: 0, overdue: 0 };
        const wa = whatsappLink(item);
        const call = callLink(item);
        const late = item.status === 'pending' && item.due_date < new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
        return <article className="followup-card followup-card-redesigned" key={item.id}>
          <div className="followup-card-heading">
            <div className="followup-card-identity">
              <div className="followup-task-icon"><ClipboardList size={19}/></div>
              <div className="followup-task-info"><strong>{store.store_name || 'Store'}</strong><span>{({ payment: 'Payment reminder', order: 'Order follow-up', relationship: 'Relationship check', visit: 'Store visit', other: 'Other' })[item.follow_up_type] || item.follow_up_type}</span></div>
            </div>
            <span className={'followup-status ' + (item.status === 'completed' ? 'done' : late ? 'late' : 'waiting')}>{item.status === 'completed' ? 'Completed' : late ? 'Past due' : 'Pending'}</span>
          </div>
          <div className="followup-card-details">
            <div className="followup-due-detail"><CalendarDays size={15}/><span><small>Due date</small><strong>{item.due_date}</strong></span></div>
            {store.city && <div className="followup-location-detail"><MapPinned size={15}/><span>{store.city}</span></div>}
          </div>
          {item.notes && <div className="followup-notes"><strong>Task notes</strong><p>{item.notes}</p></div>}
          {item.follow_up_type === 'payment' && <div className="followup-balance"><span>Outstanding balance</span><strong>{money(balance.outstanding)}</strong>{balance.overdue > 0 && <small>{money(balance.overdue)} overdue</small>}</div>}
          {(item.call_result || item.customer_response || item.commitment || item.next_follow_up_date) && <div className="followup-outcome-summary"><strong>Last call record</strong>{item.call_result && <span>Call: {({ answered: 'Answered', no_answer: 'No answer', busy: 'Busy', switched_off: 'Switched off' })[item.call_result] || item.call_result}</span>}{item.customer_response && <p>{item.customer_response}</p>}{item.commitment && <span>Commitment: {item.commitment}</span>}{item.next_follow_up_date && <span>Next follow-up: {item.next_follow_up_date}</span>}</div>}
          {editingOutcomeId === item.id && <div className="followup-outcome-editor">
            <label>Call result<select value={outcomeForm.call_result} onChange={e => setOutcomeForm({ ...outcomeForm, call_result: e.target.value })}><option value="answered">Answered</option><option value="no_answer">No answer</option><option value="busy">Busy</option><option value="switched_off">Switched off</option></select></label>
            <label>Customer response<textarea rows="2" value={outcomeForm.customer_response} onChange={e => setOutcomeForm({ ...outcomeForm, customer_response: e.target.value })} placeholder="What did the customer say?"/></label>
            <label>Payment or order commitment<textarea rows="2" value={outcomeForm.commitment} onChange={e => setOutcomeForm({ ...outcomeForm, commitment: e.target.value })} placeholder="e.g. ₦200,000 payment on Friday or next order next week"/></label>
            <label>Next follow-up date<input type="date" value={outcomeForm.next_follow_up_date} onChange={e => setOutcomeForm({ ...outcomeForm, next_follow_up_date: e.target.value })}/></label>
            <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setEditingOutcomeId(null)}>Cancel</button><button type="button" className="primary-small" disabled={busy} onClick={() => saveCallOutcome(item)}>{busy ? 'Saving…' : 'Save call record'}</button></div>
          </div>}
          {!isReadOnly && <div className="followup-card-actions">
            <div className="followup-primary-actions">
              <button className="secondary-btn" disabled={busy} onClick={() => editingOutcomeId === item.id ? setEditingOutcomeId(null) : openOutcomeEditor(item)}>{editingOutcomeId === item.id ? 'Close call record' : item.call_result || item.customer_response || item.commitment ? 'Edit call record' : 'Record call outcome'}</button>
              {item.status === 'pending' ? <button className="primary-small" disabled={busy} onClick={() => updateFollowup(item, 'completed')}><CheckCircle2 size={14}/> Mark complete</button> : item.status === 'completed' ? <button className="secondary-btn" disabled={busy} onClick={() => updateFollowup(item, 'pending')}>Reopen</button> : null}
            </div>
            <div className="followup-contact-actions">
              {call && <a className="followup-call" href={call}><PhoneCall size={14}/> Call store</a>}
              {wa && <a className="followup-whatsapp" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14}/> WhatsApp</a>}
            </div>
            <div className="followup-delete-area">
              {confirmDeleteId === item.id ? <><span className="followup-delete-prompt">Delete this task?</span><button type="button" className="secondary-btn followup-delete" disabled={busy} onClick={() => deleteFollowup(item)}>{busy ? 'Deleting…' : 'Confirm delete'}</button><button type="button" className="secondary-btn" disabled={busy} onClick={() => setConfirmDeleteId(null)}>Keep task</button></> : <button type="button" className="secondary-btn followup-delete" disabled={busy} onClick={() => setConfirmDeleteId(item.id)}><Trash2 size={14}/> Delete task</button>}
            </div>
          </div>}
        </article>;
      })}</div> : <div className="empty-state"><div className="empty-icon"><ClipboardList size={23}/></div><strong>{busy ? 'Loading follow-ups…' : 'No follow-up tasks found'}</strong><span>Schedule a payment, order or relationship follow-up to get started.</span></div>}
    </div>
    <div className="rep-dashboard-note"><CheckCircle2 size={17}/><span>Payment reminders use the live outstanding balance from invoice records. WhatsApp opens a prepared message for you to review before sending.</span></div>
  </div>;
}


function TeamChat({ userId, profile, readOnly = false, setNotice }) {
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingChat, setLoadingChat] = useState(true);
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [mentionQuery, setMentionQuery] = useState(null);
  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const messageInputRef = useRef(null);

  async function loadChat() {
    const [messageResult, memberResult] = await Promise.all([
      supabase.from('team_messages').select('id,sender_id,message,created_at,edited_at,attachment_path,attachment_name,attachment_type,reply_to_message_id').order('created_at', { ascending: true }).limit(300),
      supabase.from('team_chat_members').select('id,full_name,avatar_url,role').order('full_name', { ascending: true })
    ]);
    const errors = [messageResult.error, memberResult.error].filter(Boolean);
    if (errors.length) setNotice(errors.map(error => error.message).join(' · '));
    else { setMessages(messageResult.data || []); setMembers(memberResult.data || []); }
    setLoadingChat(false);
  }

  useEffect(() => {
    loadChat();
    const channel = supabase.channel('zane-team-chat')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_messages' }, () => loadChat())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length]);

  function displayMessageText(value) {
    return String(value || '').replace(/@\[((?:[^\]]+))\]\([0-9a-f-]{36}\)/gi, '@$1');
  }

  function encodeMessageText(value) {
    let encoded = value;
    [...members].sort((a, b) => (b.full_name || '').length - (a.full_name || '').length).forEach(member => {
      const name = member.full_name || 'Team member';
      encoded = encoded.split('@' + name).join('@[' + name + '](' + member.id + ')');
    });
    return encoded;
  }

  function updateDraft(value) {
    setDraft(encodeMessageText(value));
    const cursor = messageInputRef.current?.selectionStart ?? value.length;
    const match = value.slice(0, cursor).match(/(?:^|\s)@([^\s@]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  }

  function insertMention(member) {
    const input = messageInputRef.current;
    const visibleDraft = displayMessageText(draft);
    const cursor = input?.selectionStart ?? visibleDraft.length;
    const before = visibleDraft.slice(0, cursor);
    const match = before.match(/(?:^|\s)@([^\s@]*)$/);
    const start = match ? cursor - match[1].length - 1 : cursor;
    const token = '@' + (member.full_name || 'Team member') + ' ';
    const next = visibleDraft.slice(0, start) + token + visibleDraft.slice(cursor);
    setDraft(encodeMessageText(next));
    setMentionQuery(null);
    requestAnimationFrame(() => { input?.focus(); const nextCursor = start + token.length; input?.setSelectionRange(nextCursor, nextCursor); });
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && !file) || busy) return;
    setBusy(true); setNotice('');
    if (editingMessageId) {
      const { error } = await supabase.from('team_messages').update({ message: text, edited_at: new Date().toISOString() }).eq('id', editingMessageId).eq('sender_id', userId);
      if (error) setNotice('Message could not be edited: ' + error.message);
      else { setDraft(''); setEditingMessageId(null); setMentionQuery(null); await loadChat(); }
      setBusy(false);
      return;
    }
    let attachment = {};
    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'attachment';
      const path = userId + '/' + Date.now() + '-' + safeName;
      const { error: uploadError } = await supabase.storage.from('team-chat-files').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
      if (uploadError) { setNotice('Attachment upload failed: ' + uploadError.message); setBusy(false); return; }
      attachment = { attachment_path: path, attachment_name: file.name, attachment_type: file.type || null };
    }
    const { error } = await supabase.from('team_messages').insert({ sender_id: userId, message: text || (file ? file.name : ''), reply_to_message_id: replyTo?.id || null, ...attachment });
    if (error) setNotice('Message could not be sent: ' + error.message);
    else { setDraft(''); setFile(null); setReplyTo(null); setMentionQuery(null); if (fileInputRef.current) fileInputRef.current.value = ''; await loadChat(); }
    setBusy(false);
  }

  function startEditing(message) {
    setEditingMessageId(message.id);
    setReplyTo(null);
    setFile(null);
    setDraft(message.message || '');
    setMentionQuery(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    messageInputRef.current?.focus();
  }

  async function deleteMessage(message) {
    if (!window.confirm('Delete this message for everyone? This cannot be undone.')) return;
    const { error } = await supabase.from('team_messages').delete().eq('id', message.id).eq('sender_id', userId);
    if (error) setNotice('Message could not be deleted: ' + error.message);
    else { setNotice('Message deleted for everyone.'); await loadChat(); }
  }

  async function openAttachment(message) {
    if (!message.attachment_path) return;
    const { data, error } = await supabase.storage.from('team-chat-files').createSignedUrl(message.attachment_path, 60);
    if (error) setNotice('Could not open attachment: ' + error.message);
    else if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  const memberById = Object.fromEntries(members.map(member => [member.id, member]));
  const messageById = Object.fromEntries(messages.map(message => [message.id, message]));
  const formatTime = value => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  const formatDay = value => new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));

  function renderMessageText(value, mine) {
    return String(value || '').split(/(@\[[^\]]+\]\([0-9a-f-]{36}\))/gi).map((part, index) => {
      const mention = part.match(/^@\[[^\]]+\]\(([0-9a-f-]{36})\)$/i);
      if (!mention) return <Fragment key={index}>{part}</Fragment>;
      const person = memberById[mention[1]];
      return <strong key={index} className="team-chat-mention">@{person?.full_name || 'teammate'}</strong>;
    });
  }

  const suggestions = mentionQuery === null ? [] : members.filter(member => member.id !== userId && (member.full_name || '').toLowerCase().includes(mentionQuery)).slice(0, 5);
  const lastMessage = messages[messages.length - 1];
  const myName = profile?.full_name || 'You';

  return <section className="team-chat-shell" aria-label="Team messenger">
    <header className="team-chat-header">
      <div className="team-chat-brand"><div className="team-chat-brand-icon"><MessageCircle size={22}/></div><div><h2>Team messenger</h2><p><span className="team-chat-live-dot"/> {members.length} team members · Live conversation</p></div></div>
      <button type="button" className="team-chat-refresh" onClick={loadChat}><Activity size={15}/> Refresh</button>
    </header>
    <div className="team-chat-members">
      <div className="team-chat-members-label">TEAM MEMBERS</div>
      <div className="team-chat-member-list">
        {members.map(member => <div key={member.id} className="team-chat-member" title={member.role === 'admin' ? 'Administrator' : member.role === 'limited_admin' ? 'Sector Admin' : 'Field Sales Supervisor (FSS)'}>
          <span className="team-chat-avatar">{member.avatar_url ? <img src={member.avatar_url} alt=""/> : (member.full_name || 'U').slice(0,1).toUpperCase()}<i/></span>
          <span><strong>{member.id === userId ? 'You' : member.full_name || 'Team member'}</strong><small>{member.id === userId ? 'Your account' : member.role === 'admin' ? 'Administrator' : member.role === 'limited_admin' ? 'Sector Admin' : 'Team member'}</small></span>
        </div>)}
      </div>
    </div>
    <div className="team-chat-wallpaper" aria-live="polite">
      <div className="team-chat-date-chip">TEAM CONVERSATION</div>
      {loadingChat ? <div className="team-chat-empty">Loading messages…</div> : messages.length ? messages.map(message => {
        const mine = message.sender_id === userId;
        const sender = memberById[message.sender_id];
        const parent = message.reply_to_message_id ? messageById[message.reply_to_message_id] : null;
        const parentSender = parent ? memberById[parent.sender_id] : null;
        return <div key={message.id} className={'team-chat-message-row ' + (mine ? 'mine' : 'theirs')}>
          {!mine && <span className="team-chat-message-avatar">{sender?.avatar_url ? <img src={sender.avatar_url} alt=""/> : (sender?.full_name || 'T').slice(0,1).toUpperCase()}</span>}
          <article className="team-chat-bubble">
            {!mine && <div className="team-chat-sender">{sender?.full_name || 'Team member'}</div>}
            {parent && <div className="team-chat-reply-quote"><strong>{parentSender?.full_name || 'Team member'}</strong><span>{parent.message ? renderMessageText(parent.message, false) : parent.attachment_name || 'Attachment'}</span></div>}
            {message.message && <div className="team-chat-message-text">{renderMessageText(message.message, mine)}</div>}
            {message.attachment_path && <button type="button" className="team-chat-attachment" onClick={() => openAttachment(message)}><FileText size={17}/><span>{message.attachment_name || 'Open attachment'}</span></button>}
            <footer><time title={formatDay(message.created_at)}>{formatTime(message.created_at)}{message.edited_at ? ' · edited' : ''}</time>{!readOnly && <><button type="button" onClick={() => { setReplyTo(message); setEditingMessageId(null); messageInputRef.current?.focus(); }}>Reply</button>{mine && <><button type="button" onClick={() => startEditing(message)}>Edit</button><button type="button" onClick={() => deleteMessage(message)}>Delete</button></>}</>}</footer>
          </article>
        </div>;
      }) : <div className="team-chat-empty"><MessageCircle size={30}/><strong>No messages yet</strong><span>Start the conversation with your team.</span></div>}
      <div ref={bottomRef}/>
    </div>
    {!readOnly && <form className="team-chat-composer" onSubmit={sendMessage}>
      <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain" hidden onChange={event => setFile(event.target.files?.[0] || null)}/>
      {editingMessageId && <div className="team-chat-replying"><span><strong>Editing your message</strong><small>Changes will be visible to everyone.</small></span><button type="button" onClick={() => { setEditingMessageId(null); setDraft(''); }} aria-label="Cancel edit"><X size={17}/></button></div>}
      {replyTo && <div className="team-chat-replying"><span><strong>Replying to {memberById[replyTo.sender_id]?.full_name || 'team member'}</strong><small>{replyTo.message ? renderMessageText(replyTo.message, false) : replyTo.attachment_name || 'Attachment'}</small></span><button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X size={17}/></button></div>}
      {file && <div className="team-chat-file-chip">{file.name}<button type="button" onClick={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}>Remove</button></div>}
      <div className="team-chat-compose-row">
        {!editingMessageId && <button type="button" className="team-chat-attach" title="Attach image or file" onClick={() => fileInputRef.current?.click()} disabled={busy}><Plus size={21}/></button>}
        <div className="team-chat-input-wrap">
          <textarea ref={messageInputRef} value={displayMessageText(draft)} onChange={event => updateDraft(event.target.value)} rows={1} placeholder="Message your team…" />
          {suggestions.length > 0 && <div className="team-chat-mentions">{suggestions.map(member => <button key={member.id} type="button" onMouseDown={event => event.preventDefault()} onClick={() => insertMention(member)}><span className="team-chat-mention-avatar">{(member.full_name || 'T').slice(0,1).toUpperCase()}</span><span>{member.full_name || 'Team member'}<small>{member.role === 'admin' ? 'Admin' : 'Field Sales Supervisor (FSS)'}</small></span></button>)}</div>}
        </div>
        <button type="submit" className="team-chat-send" disabled={busy || !draft.trim()} aria-label={editingMessageId ? 'Save message changes' : 'Send message'}>{busy ? '…' : editingMessageId ? 'Save' : <MessageCircle size={20}/>}</button>
      </div>
      <div className="team-chat-compose-hint">{editingMessageId ? 'Save changes to update the message for everyone.' : 'Enter to send · Use @ to mention a teammate · Attach a file with +'}</div>
    </form>}
    <div className="team-chat-privacy">Messages and attachments are private to signed-in team members.</div>
  </section>;
}

function StoreFinderMap({ setNotice, isAdmin, userId }) {
  const mapElement = useRef(null);
  const searchInputRef = useRef(null);
  const mapRef = useRef(null);
  const markerLayerRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapProvider, setMapProvider] = useState('osm');
  const [googleKey, setGoogleKey] = useState(() => { try { return localStorage.getItem('zane_google_maps_demo_key') || ''; } catch { return ''; } });
  const [googleKeyDraft, setGoogleKeyDraft] = useState('');
  const [places, setPlaces] = useState([]);
  const googleMapRef = useRef(null);
  const googleMarkersRef = useRef([]);
  const [busy, setBusy] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [searchText, setSearchText] = useState('Edo State, Nigeria');
  const [placeCount, setPlaceCount] = useState(0);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [gpsMessage, setGpsMessage] = useState('Use your location to find stores around you.');
  const [showRegistration, setShowRegistration] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prospects, setProspects] = useState([]);
  const [reviewBusy, setReviewBusy] = useState('');
  const [form, setForm] = useState({ store_name: '', contact_person: '', phone: '', email: '', address: '', city: '', lga: '', state: 'Edo' });

  useEffect(() => {
    let cancelled = false;
    setMapReady(false);
    if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
    googleMapRef.current = null;
    googleMarkersRef.current.forEach(marker => marker.setMap(null));
    googleMarkersRef.current = [];
    if (mapProvider === 'google' && !googleKey) return () => { cancelled = true; };
    const initialise = async () => {
      if (mapProvider === 'osm') {
        if (!document.querySelector('link[data-leaflet-css]')) {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
          link.dataset.leafletCss = 'true';
          document.head.appendChild(link);
        }
        if (!window.L) {
          await new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-leaflet-js]');
            if (existing) { existing.addEventListener('load', resolve, { once: true }); existing.addEventListener('error', reject, { once: true }); return; }
            const script = document.createElement('script');
            script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
            script.dataset.leafletJs = 'true';
            script.onload = resolve; script.onerror = reject;
            document.body.appendChild(script);
          });
        }
        if (cancelled || !mapElement.current) return;
        const map = window.L.map(mapElement.current).setView([6.335, 5.6037], 10);
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
        mapRef.current = map;
        markerLayerRef.current = window.L.layerGroup().addTo(map);
      } else {
        if (!window.google?.maps) {
          await new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-google-maps-js]');
            if (existing) { existing.addEventListener('load', resolve, { once: true }); existing.addEventListener('error', reject, { once: true }); return; }
            const script = document.createElement('script');
            script.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(googleKey) + '&v=weekly';
            script.async = true; script.defer = true; script.dataset.googleMapsJs = 'true';
            script.onload = resolve; script.onerror = reject;
            document.head.appendChild(script);
          });
        }
        if (cancelled || !mapElement.current || !window.google?.maps) return;
        googleMapRef.current = new window.google.maps.Map(mapElement.current, {
          center: { lat: 6.335, lng: 5.6037 }, zoom: 10, mapTypeControl: true,
          streetViewControl: false, fullscreenControl: true, mapTypeId: 'roadmap'
        });
      }
      if (!cancelled) setMapReady(true);
    };
    initialise().catch(() => setNotice(mapProvider === 'google'
      ? 'Google Maps could not load. Check your Demo Key and internet connection.'
      : 'The map could not load. Please check your internet connection and try again.'));
    return () => { cancelled = true; if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } };
  }, [setNotice, mapProvider, googleKey]);

  useEffect(() => {
    if (!mapReady) return;
    if (mapProvider === 'osm' && markerLayerRef.current && window.L) {
      markerLayerRef.current.clearLayers();
      places.forEach(place => {
        const marker = window.L.marker([place.lat, place.lon]).addTo(markerLayerRef.current);
        marker.bindPopup('<strong>' + escapeMapText(place.name) + '</strong><br/>' + escapeMapText(place.type.replaceAll('_', ' ')) + (place.address ? '<br/>' + escapeMapText(place.address) : ''));
        marker.on('click', () => { setSelectedPlace(place); setShowRegistration(false); setForm(current => ({ ...current, store_name: place.name === 'Unnamed shop' ? '' : place.name, address: place.address || '', city: place.city || '', state: 'Edo' })); });
      });
    } else if (mapProvider === 'google' && googleMapRef.current && window.google?.maps) {
      googleMarkersRef.current.forEach(marker => marker.setMap(null));
      googleMarkersRef.current = places.map(place => {
        const marker = new window.google.maps.Marker({ position: { lat: place.lat, lng: place.lon }, map: googleMapRef.current, title: place.name });
        marker.addListener('click', () => { setSelectedPlace(place); setShowRegistration(false); setForm(current => ({ ...current, store_name: place.name === 'Unnamed shop' ? '' : place.name, address: place.address || '', city: place.city || '', state: 'Edo' })); });
        return marker;
      });
    }
  }, [places, mapReady, mapProvider]);

  async function loadProspects() {
    const query = supabase.from('store_prospects')
      .select('id,store_name,contact_person,phone,email,address,city,lga,state,latitude,longitude,status,review_note,submitted_by,created_at,source_place_id')
      .order('created_at', { ascending: false }).limit(100);
    const { data, error } = await query;
    if (error) { setNotice('Could not load store submissions: ' + error.message); return; }
    setProspects(data || []);
  }

  useEffect(() => { loadProspects(); }, [isAdmin, userId]);

  async function findStores(searchCenter = null) {
    const map = mapProvider === 'google' ? googleMapRef.current : mapRef.current;
    if (!map) return;
    setBusy(true);
    setSelectedPlace(null);
    setShowRegistration(false);
    setNotice('');
    try {
      let south, west, north, east;
      if (searchCenter && Number.isFinite(searchCenter.lat) && Number.isFinite(searchCenter.lon)) {
        const radius = searchCenter.radius || 7000;
        const latOffset = radius / 111320;
        const lonOffset = radius / (111320 * Math.max(0.2, Math.cos(searchCenter.lat * Math.PI / 180)));
        south = searchCenter.lat - latOffset;
        north = searchCenter.lat + latOffset;
        west = searchCenter.lon - lonOffset;
        east = searchCenter.lon + lonOffset;
      } else {
        const bounds = mapProvider === 'google' ? map.getBounds()?.toJSON() : map.getBounds();
        if (!bounds) throw new Error('Map area is not ready yet. Please try again.');
        south = mapProvider === 'google' ? bounds.south : bounds.getSouth();
        west = mapProvider === 'google' ? bounds.west : bounds.getWest();
        north = mapProvider === 'google' ? bounds.north : bounds.getNorth();
        east = mapProvider === 'google' ? bounds.east : bounds.getEast();
      }
      const box = '(' + south + ',' + west + ',' + north + ',' + east + ')';
      const query = '[out:json][timeout:35];(nwr["shop"~"supermarket|convenience|general|department_store|mall|wholesale|kiosk|greengrocer|chemist|clothes|variety_store"]' + box + ';nwr["amenity"~"marketplace|market"]' + box + ';);out center tags;';
      const endpoints = ['https://overpass.kumi.systems/api/interpreter','https://overpass-api.de/api/interpreter','https://overpass.nchc.org.tw/api/interpreter'];
      let data = null;
      let lastError = null;
      for (const endpoint of endpoints) {
        try {
          const response = await fetch(endpoint + '?data=' + encodeURIComponent(query));
          if (!response.ok) throw new Error('Store data server returned ' + response.status);
          data = await response.json();
          break;
        } catch (error) { lastError = error; }
      }
      if (!data) throw new Error(lastError?.message || 'All free map store-search servers are temporarily unavailable. Please try again.');
      const places = (data.elements || []).map(item => ({
        id: item.type + '-' + item.id,
        name: item.tags?.name || item.tags?.['name:en'] || item.tags?.brand || item.tags?.operator || 'Unnamed shop',
        type: item.tags?.shop || item.tags?.amenity || 'retail',
        lat: Number(item.lat ?? item.center?.lat),
        lon: Number(item.lon ?? item.center?.lon),
        address: [item.tags?.['addr:street'], item.tags?.['addr:suburb'], item.tags?.['addr:city']].filter(Boolean).join(', '),
        city: item.tags?.['addr:city'] || item.tags?.['addr:town'] || item.tags?.['addr:suburb'] || ''
      })).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon));
      setPlaces(places);
      setPlaceCount(places.length);
      setGpsMessage(places.length ? 'Found ' + places.length + ' mapped businesses. Select a marker or a result below.' : 'No shops are recorded in OpenStreetMap for this area yet. Try a wider area or another town.');
    } catch (error) {
      setPlaces([]);
      setPlaceCount(0);
      setNotice(error.message || 'Unable to search for stores right now.');
    } finally {
      setBusy(false);
    }
  }

  function locateMe() {
    if (!navigator.geolocation) { setGpsMessage('GPS location is not supported by this browser.'); return; }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(position => {
      if (mapProvider === 'google') googleMapRef.current?.setCenter({ lat: position.coords.latitude, lng: position.coords.longitude }), googleMapRef.current?.setZoom(15); else mapRef.current?.setView([position.coords.latitude, position.coords.longitude], 15);
      setGpsMessage('Your current GPS location is shown on the map. Tap Find stores nearby.');
      if (mapProvider === 'osm' && window.L && mapRef.current) window.L.circleMarker([position.coords.latitude, position.coords.longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#1769aa', fillOpacity: 1 }).addTo(mapRef.current).bindPopup('Your current location').openPopup(); else if (mapProvider === 'google' && googleMapRef.current) new window.google.maps.Marker({ position: { lat: position.coords.latitude, lng: position.coords.longitude }, map: googleMapRef.current, title: 'Your current location' });
      setGpsBusy(false);
    }, error => {
      setGpsMessage(error.code === 1 ? 'Location permission was denied. Allow location access in your browser settings.' : 'Could not get your GPS location. Please try again.');
      setGpsBusy(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  async function searchArea() {
    if (!searchText.trim() || !(mapProvider === 'google' ? googleMapRef.current : mapRef.current)) return;
    setNotice('');
    try {
      const queryText = searchText.trim().toLowerCase().includes('edo') ? searchText.trim() + ', Nigeria' : searchText.trim() + ', Edo State, Nigeria';
      const response = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(queryText));
      if (!response.ok) throw new Error('Location search is temporarily unavailable.');
      const results = await response.json();
      if (!results.length) throw new Error('We could not find that location. Try a town or LGA in Edo State.');
      const lat = Number(results[0].lat);
      const lon = Number(results[0].lon);
      if (mapProvider === 'google') {
        googleMapRef.current?.setCenter({ lat, lng: lon });
        googleMapRef.current?.setZoom(13);
      } else {
        mapRef.current?.setView([lat, lon], 13);
      }
      setGpsMessage('Area found. Searching for supermarkets and shops nearby…');
      await findStores({ lat, lon, radius: 7000 });
    } catch (error) { setNotice(error.message || 'Could not search this area.'); }
  }

  async function submitProspect(event) {
    event.preventDefault();
    if (!selectedPlace || !form.store_name.trim()) return;
    setSaving(true);
    setNotice('');
    const payload = {
      store_name: form.store_name.trim(), contact_person: form.contact_person.trim() || null,
      phone: form.phone.trim() || null, email: form.email.trim() || null,
      address: form.address.trim() || null, city: form.city.trim() || null,
      lga: form.lga.trim() || null, state: form.state.trim() || 'Edo',
      latitude: selectedPlace.lat, longitude: selectedPlace.lon,
      source: mapProvider === 'google' ? 'google_maps_demo' : 'openstreetmap', source_place_id: selectedPlace.id, submitted_by: userId
    };
    const { error } = await supabase.from('store_prospects').insert(payload);
    if (error) setNotice('Store submission failed: ' + error.message);
    else {
      setNotice('Store submitted for admin review. It will not enter the registered stores list until approved.');
      setShowRegistration(false);
      await loadProspects();
    }
    setSaving(false);
  }

  async function reviewProspect(prospect, decision) {
    if (!isAdmin || reviewBusy) return;
    setReviewBusy(prospect.id);
    setNotice('');
    if (decision === 'approve') {
      let duplicate = null;
      if (prospect.phone) {
        const byPhone = await supabase.from('stores').select('id,store_name').eq('phone', prospect.phone).limit(1).maybeSingle();
        if (byPhone.error) { setNotice(byPhone.error.message); setReviewBusy(''); return; }
        duplicate = byPhone.data;
      }
      if (!duplicate) {
        const byName = await supabase.from('stores').select('id,store_name').ilike('store_name', prospect.store_name.trim()).limit(20);
        if (byName.error) { setNotice(byName.error.message); setReviewBusy(''); return; }
        duplicate = (byName.data || []).find(store => String(store.store_name).trim().toLowerCase() === prospect.store_name.trim().toLowerCase());
      }
      if (duplicate) {
        const { error } = await supabase.from('store_prospects').update({ status: 'duplicate', matched_store_id: duplicate.id, reviewed_by: userId, reviewed_at: new Date().toISOString(), review_note: 'Possible match: ' + duplicate.store_name }).eq('id', prospect.id);
        if (error) setNotice(error.message);
        else setNotice('Possible duplicate found. The submission was marked as duplicate and was not added.');
      } else {
        const { data: store, error: insertError } = await supabase.from('stores').insert({
          store_name: prospect.store_name, contact_person: prospect.contact_person, phone: prospect.phone,
          email: prospect.email, address: prospect.address, city: prospect.city, lga: prospect.lga,
          state: prospect.state || 'Edo', latitude: prospect.latitude, longitude: prospect.longitude, active: true
        }).select('id').single();
        if (insertError) setNotice('Could not approve store: ' + insertError.message);
        else {
          const { error } = await supabase.from('store_prospects').update({ status: 'approved', matched_store_id: store.id, reviewed_by: userId, reviewed_at: new Date().toISOString() }).eq('id', prospect.id);
          if (error) setNotice('Store was created, but its review status could not be updated: ' + error.message);
          else setNotice('Store approved and added to the registered stores list.');
        }
      }
    } else {
      const { error } = await supabase.from('store_prospects').update({ status: 'rejected', reviewed_by: userId, reviewed_at: new Date().toISOString(), review_note: 'Not approved by administrator.' }).eq('id', prospect.id);
      if (error) setNotice(error.message);
      else setNotice('Store submission rejected.');
    }
    await loadProspects();
    setReviewBusy('');
  }

  const routeUrl = selectedPlace ? 'https://www.google.com/maps/dir/?api=1&destination=' + selectedPlace.lat + '%2C' + selectedPlace.lon : '';
  const pending = prospects.filter(item => item.status === 'pending');
  return <div className="store-finder">
    <div className="store-finder-intro"><div><h2>Discover supermarkets and shops around Edo State</h2><p>Explore mapped businesses, use your phone GPS and search by town or area.</p></div><span className="map-source">{mapProvider === 'google' ? 'Google Maps Demo' : 'OpenStreetMap'}</span></div>
    <div className="map-provider-switch"><button type="button" className={mapProvider === 'osm' ? 'active' : ''} onClick={() => { setMapProvider('osm'); setSelectedPlace(null); }}>OpenStreetMap</button><button type="button" className={mapProvider === 'google' ? 'active' : ''} onClick={() => { setMapProvider('google'); setSelectedPlace(null); }}>Google Maps Demo</button></div>
    {mapProvider === 'google' && <div className="google-demo-key panel"><div><strong>Google Maps Demo Key</strong><p>Paste the free key from Google to enable the interactive Google map on this device.</p></div><form onSubmit={event => { event.preventDefault(); const key = googleKeyDraft.trim(); if (!key) return; try { localStorage.setItem('zane_google_maps_demo_key', key); } catch {} setGoogleKey(key); setGoogleKeyDraft(''); setNotice('Google Maps Demo Key saved on this device.'); }}><input aria-label="Google Maps Demo Key" value={googleKeyDraft} onChange={event => setGoogleKeyDraft(event.target.value)} placeholder={googleKey ? 'Enter a replacement key' : 'Paste your Google Demo Key'} /><button className="primary-small" type="submit">Save key</button>{googleKey && <button className="secondary-btn" type="button" onClick={() => { try { localStorage.removeItem('zane_google_maps_demo_key'); } catch {} setGoogleKey(''); setGoogleKeyDraft(''); }}>Remove key</button>}</form><small><a href="https://mapsplatform.google.com/maps-demo-key/" target="_blank" rel="noreferrer">Get a free Google Maps Demo Key</a> · No billing account or credit card required. Demo limits apply.</small></div>}
    <div className="map-search-panel">
      <label className="map-search-label" htmlFor="store-finder-location-input">Search by town, LGA or area</label>
      <input ref={searchInputRef} id="store-finder-location-input" name="location" type="text" inputMode="text" autoComplete="off" enterKeyHint="done" aria-label="Town, LGA or area to search" value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Type a town, LGA or area in Edo State"/>
      <button className="secondary-btn" type="button" onClick={searchArea} disabled={busy || !searchText.trim()}><Search size={16}/> Search area</button>
    </div>
    <div className="store-finder-toolbar">
      <button className="secondary-btn" type="button" onClick={locateMe} disabled={gpsBusy}><LocateFixed size={16}/>{gpsBusy ? 'Locating…' : 'My GPS location'}</button>
      <button className="primary-small" type="button" onClick={findStores} disabled={!mapReady || busy}>{busy ? 'Searching…' : 'Find stores on map'}</button>
    </div>
    <div className="map-status"><span>{gpsMessage}</span><strong>{placeCount} mapped places found</strong></div>
    {mapProvider === 'google' && !googleKey ? <div className="store-finder-map map-key-placeholder">Add your free Google Maps Demo Key above to load Google Maps.</div> : <div ref={mapElement} className="store-finder-map" aria-label={mapProvider === 'google' ? 'Google map showing shops and supermarkets in Edo State' : 'OpenStreetMap showing shops and supermarkets in Edo State'}/> }
    {places.length > 0 && <div className="map-results-list panel">
      <div className="panel-heading"><div><h3>Nearby mapped stores</h3><p>{places.length} businesses found in this search area.</p></div></div>
      <div className="map-results-items">{places.slice(0, 40).map(place => <button key={place.id} type="button" className="map-result-item" onClick={() => { setSelectedPlace(place); setShowRegistration(false); setForm(current => ({ ...current, store_name: place.name === 'Unnamed shop' ? '' : place.name, address: place.address || '', city: place.city || '', state: 'Edo' })); if (mapProvider === 'google') googleMapRef.current?.panTo({ lat: place.lat, lng: place.lon }); else mapRef.current?.setView([place.lat, place.lon], 16); }}>
        <strong>{place.name}</strong><span>{place.type.replaceAll('_', ' ')}{place.address ? ' · ' + place.address : place.city ? ' · ' + place.city : ''}</span>
      </button>)}</div>
      {places.length > 40 && <small>Showing the first 40 results. Zoom in or search a smaller area to narrow the list.</small>}
    </div>}
    {selectedPlace && <div className="map-place-card"><div><strong>{selectedPlace.name}</strong><span>{selectedPlace.type.replaceAll('_', ' ')}{selectedPlace.address ? ' · ' + selectedPlace.address : ''}</span><small>Coordinates: {selectedPlace.lat.toFixed(5)}, {selectedPlace.lon.toFixed(5)}</small></div><div className="map-place-actions"><a className="secondary-btn" href={routeUrl} target="_blank" rel="noreferrer">Open directions</a><button className="primary-small" type="button" onClick={() => setShowRegistration(value => !value)}>{showRegistration ? 'Close form' : 'Add to CRM'}</button></div></div>}
    {selectedPlace && showRegistration && <form className="store-prospect-form panel" onSubmit={submitProspect}>
      <div className="panel-heading"><div><h2>Submit new store</h2><p>Check the details before sending this store for admin review.</p></div></div>
      <div className="store-prospect-grid">
        <label>Store name *<input required value={form.store_name} onChange={e => setForm({ ...form, store_name: e.target.value })}/></label>
        <label>Contact person<input value={form.contact_person} onChange={e => setForm({ ...form, contact_person: e.target.value })} placeholder="Store manager or owner"/></label>
        <label>Phone number<input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="080…"/></label>
        <label>Email address<input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/></label>
        <label className="store-prospect-wide">Address<input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })}/></label>
        <label>Town / City<input value={form.city} onChange={e => setForm({ ...form, city: e.target.value })}/></label>
        <label>LGA<input value={form.lga} onChange={e => setForm({ ...form, lga: e.target.value })}/></label>
      </div>
      <div className="store-prospect-actions"><span>GPS coordinates will be saved automatically.</span><button className="primary-small" type="submit" disabled={saving}>{saving ? 'Submitting…' : 'Submit for review'}</button></div>
    </form>}
    <div className="panel store-prospect-review">
      <div className="panel-heading"><div><h2>{isAdmin ? 'Store submissions for review' : 'My store submissions'}</h2><p>{isAdmin ? 'Approve new outlets or reject submissions. Possible duplicates are checked first.' : 'Track the stores you have submitted to the administrator.'}</p></div><div className="store-actions"><span className="table-count">{isAdmin ? pending.length + ' pending' : prospects.length + ' submissions'}</span><button className="secondary-btn" type="button" onClick={loadProspects}>Refresh</button></div></div>
      {prospects.length ? <div className="store-prospect-list">{(isAdmin ? prospects : prospects.filter(item => item.submitted_by === userId)).map(item => <article className="store-prospect-row" key={item.id}>
        <div className="store-prospect-info"><strong>{item.store_name}</strong><span>{[item.city,item.lga,item.phone].filter(Boolean).join(' · ') || 'No extra contact details'}</span><small>Submitted {new Date(item.created_at).toLocaleDateString('en-NG')} · {item.status}</small>{item.review_note && <small>{item.review_note}</small>}</div>
        {isAdmin && item.status === 'pending' && <div className="store-prospect-actions"><button className="primary-small" type="button" disabled={!!reviewBusy} onClick={() => reviewProspect(item,'approve')}>{reviewBusy === item.id ? 'Checking…' : 'Approve'}</button><button className="danger-btn" type="button" disabled={!!reviewBusy} onClick={() => reviewProspect(item,'reject')}>Reject</button></div>}
      </article>)}</div> : <div className="empty-state"><strong>No store submissions yet</strong><span>Choose a map marker and use Add to CRM to submit a new outlet.</span></div>}
    </div>
    <div className="map-disclaimer">Store discovery results are still collected from OpenStreetMap community data, even when viewing them on Google Maps. Google Maps provides an alternative map display, not a separate Google business search. Confirm store details before submitting. New submissions are not added to registered stores until an administrator approves them.</div>
  </div>;
}

function escapeMapText(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function AppSettings({ isAdmin, userId, darkMode, setDarkMode, enablePushNotifications, pushBusy, setNotice }) {
  return <div className="business-settings">
    <div className="section-title"><div><h2>App settings</h2><p>Manage your display and notification preferences on this device.</p></div></div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Appearance</h2><p>Choose the display theme for the website and app.</p></div><button type="button" className="theme-toggle" onClick={() => setDarkMode(value => !value)} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>{darkMode ? <Sun size={17}/> : <Moon size={17}/>}<span>{darkMode ? 'Light mode' : 'Dark mode'}</span></button></div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Notifications</h2><p>Enable phone notifications for this device.</p></div><button type="button" className="push-enable-btn" onClick={enablePushNotifications} disabled={pushBusy}>{pushBusy ? 'Enabling…' : 'Enable alerts'}</button></div>
    </div>
    {isAdmin && <BusinessProfileSettings userId={userId} setNotice={setNotice}/>}
  </div>;
}

function BusinessProfileSettings({ userId, setNotice }) {
  const emptyProfile = {
    business_name: 'ZANE C MERCHANT ENTERPRISE',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: 'Edo'
  };
  const [form, setForm] = useState(emptyProfile);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadBusinessProfile();
  }, []);

  async function loadBusinessProfile() {
    setLoadingProfile(true);
    const { data, error } = await supabase
      .from('business_profile_settings')
      .select('business_name,phone,email,address,city,state')
      .eq('id', 1)
      .maybeSingle();
    if (error) {
      setNotice(error.message);
    } else if (data) {
      setForm({ ...emptyProfile, ...data });
    }
    setLoadingProfile(false);
  }

  function updateField(field, value) {
    setForm(current => ({ ...current, [field]: value }));
  }

  async function saveBusinessProfile(event) {
    event.preventDefault();
    if (!form.business_name.trim()) {
      setNotice('Please enter the business name.');
      return;
    }
    setSaving(true);
    setNotice('');
    const { error } = await supabase.from('business_profile_settings').upsert({
      id: 1,
      business_name: form.business_name.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || 'Edo',
      updated_by: userId,
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) {
      setNotice(error.message);
    } else {
      setNotice('Business profile saved successfully.');
      await loadBusinessProfile();
    }
    setSaving(false);
  }

  return <div className="business-settings">
    <div className="section-title">
      <div><h2>Business profile</h2><p>Update the official contact details for your business workspace.</p></div>
      <span className="status-active">ADMIN ONLY</span>
    </div>
    <form className="panel store-form" onSubmit={saveBusinessProfile}>
      <div className="panel-heading"><div><h2>Company information</h2><p>These details are stored centrally and can be used by other CRM features later.</p></div></div>
      {loadingProfile ? <div className="empty-state"><strong>Loading business profile…</strong></div> : <>
        <div className="store-form-grid business-profile-grid">
          <label className="wide-field">Business name
            <input type="text" value={form.business_name} onChange={event => updateField('business_name', event.target.value)} placeholder="Enter registered business name" required/>
          </label>
          <label>Business phone
            <input type="tel" value={form.phone} onChange={event => updateField('phone', event.target.value)} placeholder="Enter business phone number"/>
          </label>
          <label>Business email
            <input type="email" value={form.email} onChange={event => updateField('email', event.target.value)} placeholder="Enter business email address"/>
          </label>
          <label className="wide-field">Business address
            <input type="text" value={form.address} onChange={event => updateField('address', event.target.value)} placeholder="Enter office or business address"/>
          </label>
          <label>City / Town
            <input type="text" value={form.city} onChange={event => updateField('city', event.target.value)} placeholder="Enter city or town"/>
          </label>
          <label>State
            <input type="text" value={form.state} onChange={event => updateField('state', event.target.value)} placeholder="Enter state"/>
          </label>
        </div>
        <div className="form-footer"><button className="primary-small" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save business profile'}</button></div>
      </>}
    </form>
    <div className="info-note"><CheckCircle2 size={18}/><span><strong>Your existing CRM records are safe.</strong> Saving this profile only updates the company contact details. It does not change invoices, collections, store records or user login accounts.</span></div>
  </div>;
}


function UserAccessManagement({ currentUserId, setNotice }) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState('');
  const [deletingUserId, setDeletingUserId] = useState('');
  const [form, setForm] = useState({ full_name: '', phone: '', address: '', position: '', role: 'representative', active: true });
  const [newUser, setNewUser] = useState({ full_name: '', email: '', phone: '', address: '', position: '', role: 'representative' });

  async function loadUsers() {
    setBusy(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('id,full_name,email,phone,address,position,role,active,created_at,deleted_at')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (error) setNotice('Could not load users: ' + error.message);
    else setUsers(data || []);
    setBusy(false);
  }

  useEffect(() => { loadUsers(); }, []);

  function startEdit(user) {
    setEditingId(user.id);
    setForm({
      full_name: user.full_name || '',
      phone: user.phone || '',
      address: user.address || '',
      position: user.position || '',
      role: user.role || 'representative',
      active: user.active !== false
    });
    setNotice('');
  }

  async function createUser(event) {
    event.preventDefault();
    if (creatingUser) return;
    if (!newUser.full_name.trim() || !newUser.email.trim()) {
      setNotice('Enter the new user’s full name and email address.');
      return;
    }
    setCreatingUser(true);
    setNotice('');
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: {
          full_name: newUser.full_name.trim(),
          email: newUser.email.trim(),
          phone: newUser.phone.trim(),
          address: newUser.address.trim(),
          position: newUser.position.trim(),
          role: newUser.role
        }
      });
      if (error) throw new Error(error.message || 'The invitation could not be sent.');
      if (data?.error) throw new Error(data.error);
      setNotice(data?.message || 'User invitation sent successfully.');
      setNewUser({ full_name: '', email: '', phone: '', address: '', position: '', role: 'representative' });
      setShowCreateForm(false);
      await loadUsers();
    } catch (error) {
      setNotice(error?.message || 'Could not create the user. Please try again.');
    } finally {
      setCreatingUser(false);
    }
  }

  async function deleteUser(user) {
    if (!user?.id || deletingUserId) return;
    if (user.id === currentUserId) {
      setNotice('You cannot delete your own administrator account.');
      return;
    }
    setDeletingUserId(user.id);
    setNotice('');
    try {
      const { data, error } = await supabase.functions.invoke('admin-delete-user', {
        body: { user_id: user.id }
      });
      if (error) throw new Error(error.message || 'The user could not be deleted.');
      if (data?.error) throw new Error(data.error);
      setDeleteConfirmId('');
      setEditingId('');
      setNotice(data?.message || 'User deleted successfully.');
      await loadUsers();
    } catch (error) {
      setNotice(error?.message || 'Could not delete this user. Please try again.');
    } finally {
      setDeletingUserId('');
    }
  }

  async function saveUser(event) {
    event.preventDefault();
    if (!editingId || !form.full_name.trim()) {
      setNotice("Please enter the user’s full name.");
      return;
    }
    const original = users.find(user => user.id === editingId);
    if (!original) return;
    if (editingId === currentUserId && (form.role !== original.role || form.active !== original.active)) {
      setNotice('For security, you cannot change your own role or account status here.');
      return;
    }
    if (original.role === 'admin' && original.active !== false && (form.role !== 'admin' || !form.active)) {
      const otherActiveAdmins = users.filter(user => user.id !== editingId && user.role === 'admin' && user.active !== false);
      if (!otherActiveAdmins.length) {
        setNotice('At least one other active administrator is required before changing this account.');
        return;
      }
    }
    setBusy(true);
    const { error } = await supabase.from('profiles').update({
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      position: form.position.trim() || null,
      role: form.role,
      active: form.active
    }).eq('id', editingId);
    if (error) setNotice('Could not save user settings: ' + error.message);
    else {
      setNotice('User profile and access settings updated.');
      setEditingId('');
      await loadUsers();
    }
    setBusy(false);
  }

  const filteredUsers = users.filter(user =>
    [user.full_name, user.email, user.phone, user.position, user.role]
      .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()))
  );
  const activeCount = users.filter(user => user.active !== false).length;
  const adminCount = users.filter(user => user.role === 'admin' && user.active !== false).length;
  const sectorAdminCount = users.filter(user => user.role === 'limited_admin' && user.active !== false).length;

  return <div className="business-settings">
    <div className="section-title">
      <div><h2>User &amp; access management</h2><p>Manage registered CRM accounts, user details, roles and account access.</p></div>
      <span className="status-active">ADMIN ONLY</span>
    </div>
    <div className="user-access-stats">
      <div className="user-access-stat-card"><span>Registered accounts</span><strong>{users.length}</strong><small>All CRM profiles</small></div>
      <div className="user-access-stat-card"><span>Active accounts</span><strong>{activeCount}</strong><small>Can sign in to the CRM</small></div>
      <div className="user-access-stat-card"><span>Active administrators</span><strong>{adminCount}</strong><small>Full administrative access</small></div>
      <div className="user-access-stat-card"><span>Sector admins</span><strong>{sectorAdminCount}</strong><small>Restricted access</small></div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Registered users</h2><p>Administrators and sales representatives</p></div><div className="row-actions"><button type="button" className="primary-small" onClick={() => { setShowCreateForm(value => !value); setEditingId(''); }}><Plus size={15}/>{showCreateForm ? 'Close form' : 'Create user'}</button><button className="secondary-btn" type="button" onClick={loadUsers} disabled={busy}><Activity size={16}/>{busy ? 'Refreshing…' : 'Refresh'}</button></div></div>
      {showCreateForm && <form className="panel followup-form" onSubmit={createUser}>
        <div className="panel-heading"><div><h3>Create a new CRM user</h3><p>An invitation email will be sent so the person can set their own password.</p></div><button type="button" className="icon-btn" onClick={() => setShowCreateForm(false)} aria-label="Close create user form"><X size={18}/></button></div>
        <div className="store-form-grid">
          <label>Full name *<input required value={newUser.full_name} onChange={event => setNewUser({...newUser,full_name:event.target.value})} placeholder="Full name"/></label>
          <label>Email address *<input required type="email" value={newUser.email} onChange={event => setNewUser({...newUser,email:event.target.value})} placeholder="name@example.com"/></label>
          <label>Phone number<input value={newUser.phone} onChange={event => setNewUser({...newUser,phone:event.target.value})}/></label>
          <label>Position<input value={newUser.position} onChange={event => setNewUser({...newUser,position:event.target.value})} placeholder="Sales Representative / Manager"/></label>
          <label>Role<select value={newUser.role} onChange={event => setNewUser({...newUser,role:event.target.value})}><option value="representative">Representative</option><option value="limited_admin">Sector Admin</option><option value="admin">Full Administrator</option></select></label>
          <label className="wide-field">Address<input value={newUser.address} onChange={event => setNewUser({...newUser,address:event.target.value})}/></label>
        </div>
        <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setShowCreateForm(false)} disabled={creatingUser}>Cancel</button><button type="submit" className="primary-small" disabled={creatingUser}>{creatingUser ? 'Sending invitation…' : 'Create user & send invitation'}</button></div>
      </form>}
      <div className="store-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, email, phone or role…"/></div>
      {filteredUsers.length ? <div className="table-scroll"><table><thead><tr><th>User</th><th>Role</th><th>Position</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {filteredUsers.map(user => <Fragment key={user.id}>
          <tr className={editingId === user.id ? 'invoice-row-editing' : ''}>
            <td><strong>{user.full_name || 'Unnamed user'}</strong><br/><small>{user.email || 'No email'}</small><small>{user.phone || ''}</small></td>
            <td>{user.role === 'admin' ? 'Full Administrator' : user.role === 'limited_admin' ? 'Sector Admin' : 'Field Sales Supervisor (FSS)'}</td>
            <td>{user.position || '—'}</td>
            <td><span className={user.active === false ? 'status-inactive' : 'status-active'}>{user.active === false ? 'Inactive' : 'Active'}</span></td>
            <td>
              <div className="row-actions">
                <button type="button" onClick={() => { setDeleteConfirmId(''); startEdit(user); }}>Edit access</button>
                {user.id !== currentUserId && <button type="button" className="user-delete" onClick={() => { setEditingId(''); setDeleteConfirmId(value => value === user.id ? '' : user.id); }} disabled={Boolean(deletingUserId)}>Delete user</button>}
              </div>
              {deleteConfirmId === user.id && <div className="user-delete-confirm">
                <strong>Delete {user.full_name || user.email}?</strong>
                <span>Their login and access will be removed. Sales, collections, visits and other history will be kept.</span>
                <div className="row-actions">
                  <button type="button" className="user-delete" onClick={() => deleteUser(user)} disabled={Boolean(deletingUserId)}>{deletingUserId === user.id ? 'Deleting…' : 'Confirm delete'}</button>
                  <button type="button" onClick={() => setDeleteConfirmId('')} disabled={Boolean(deletingUserId)}>Cancel</button>
                </div>
              </div>}
            </td>
          </tr>
          {editingId === user.id && <tr className="invoice-inline-edit-row"><td colSpan={5}><form className="invoice-inline-edit-form" onSubmit={saveUser}>
            <div className="panel-heading"><div><h3>Edit user — {user.full_name || user.email}</h3><p>Changes apply to this person's CRM profile and access.</p></div><button type="button" className="icon-btn" onClick={() => setEditingId('')}><X size={18}/></button></div>
            <div className="store-form-grid">
              <label>Full name *<input required value={form.full_name} onChange={event => setForm({...form,full_name:event.target.value})}/></label>
              <label>Phone number<input value={form.phone} onChange={event => setForm({...form,phone:event.target.value})}/></label>
              <label>Position<input value={form.position} onChange={event => setForm({...form,position:event.target.value})} placeholder="Sales Representative / Manager"/></label>
              <label>Role<select value={form.role} disabled={user.id === currentUserId} onChange={event => setForm({...form,role:event.target.value})}><option value="representative">Representative</option><option value="limited_admin">Sector Admin</option><option value="admin">Full Administrator</option></select></label>
              <label>Account status<select value={form.active ? 'active' : 'inactive'} disabled={user.id === currentUserId} onChange={event => setForm({...form,active:event.target.value === 'active'})}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
              <label className="wide-field">Address<input value={form.address} onChange={event => setForm({...form,address:event.target.value})}/></label>
            </div>
            <div className="form-footer"><button type="button" className="secondary-btn" onClick={() => setEditingId('')}>Cancel</button><button className="primary-small" disabled={busy}>{busy ? 'Saving…' : 'Save user settings'}</button></div>
          </form></td></tr>}
        </Fragment>)}
      </tbody></table></div> : <div className="empty-state"><Users size={22}/><strong>{search ? 'No matching users' : 'No user profiles found'}</strong><span>{search ? 'Try another search.' : 'Refresh after creating a login account.'}</span></div>}
    </div>
    <div className="info-note"><AlertCircle size={18}/><span><strong>Access protection:</strong> You cannot change your own role or deactivate your own account here. The system also prevents removing the last active administrator. New users receive an invitation email and create their own password.</span></div>
  </div>;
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