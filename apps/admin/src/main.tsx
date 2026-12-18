import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AdminResource, PermissionKey } from '@glocal-health/shared'
import { ROLE_LABELS } from '@glocal-health/shared'
import { Activity, BadgePercent, Bell, BookOpen, Boxes, Building2, CalendarCheck, CreditCard, FileText, FlaskConical, FolderTree, LayoutDashboard, LifeBuoy, LogOut, MapPinned, Menu, Megaphone, Newspaper, Pill, ScrollText, ShieldCheck, Stethoscope, TestTubes, Ticket, Truck, Users, type LucideIcon } from 'lucide-react'
import { StrictMode, Suspense, lazy, useEffect, useState, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import { boot, signIn, signOut, useAct, useCan, useSession } from './lib'
import './styles.css'
import { Button, Empty, Field, Input, Skeleton, Toasts } from './ui'

const part = <T extends Record<string, ComponentType<any>>>(load: () => Promise<T>, name: keyof T) => lazy(async () => ({ default: (await load())[name]! }))
const bookings = () => import('./pages/bookings'), clinical = () => import('./pages/clinical'), people = () => import('./pages/people'), system = () => import('./pages/system'), catalog = () => import('./pages/catalog')
const Dashboard = part(() => import('./pages/dashboard'), 'Dashboard'), Live = part(() => import('./pages/live'), 'Live')
const Bookings = part(bookings, 'Bookings'), Booking = part(bookings, 'Booking')
const Reports = part(clinical, 'Reports'), Report = part(clinical, 'Report'), Workspace = part(clinical, 'Workspace'), Visit = part(clinical, 'Visit'), Appointments = part(clinical, 'Appointments')
const Customers = part(people, 'Customers'), Customer = part(people, 'Customer'), Collectors = part(people, 'Collectors'), Payments = part(people, 'Payments'), Tickets = part(people, 'Tickets'), TicketPage = part(people, 'TicketPage'), Prescriptions = part(people, 'Prescriptions')
const Staff = part(system, 'Staff'), Roles = part(system, 'Roles'), Audit = part(system, 'Audit'), Broadcasts = part(system, 'Broadcasts')
const Crud = part(catalog, 'Crud')

interface Item { to: string; label: string; icon: LucideIcon; need: PermissionKey[]; el: React.ReactNode }
const crud = (key: AdminResource) => <Crud key={key} name={key} />
const NAV: { title: string; items: Item[] }[] = [
  { title: 'My work', items: [{ to: '/workspace', label: 'My appointments', icon: Stethoscope, need: ['doctor.work'], el: <Workspace /> }] },
  {
    title: 'Operations', items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, need: ['dashboard.view'], el: <Dashboard /> },
      { to: '/bookings', label: 'Bookings', icon: CalendarCheck, need: ['bookings.read'], el: <Bookings /> },
      { to: '/live', label: 'Live tracking', icon: MapPinned, need: ['bookings.read'], el: <Live /> },
      { to: '/reports', label: 'Reports', icon: FileText, need: ['reports.read'], el: <Reports /> },
      { to: '/collectors', label: 'Collectors', icon: Truck, need: ['collectors.manage', 'bookings.read'], el: <Collectors /> },
      { to: '/laboratories', label: 'Laboratories', icon: Building2, need: ['labs.manage'], el: crud('laboratories') },
    ],
  },
  {
    title: 'Customers', items: [
      { to: '/customers', label: 'Customers', icon: Users, need: ['customers.read'], el: <Customers /> },
      { to: '/support', label: 'Support', icon: LifeBuoy, need: ['support.manage'], el: <Tickets /> },
      { to: '/prescriptions', label: 'Prescriptions', icon: Pill, need: ['support.manage'], el: <Prescriptions /> },
      { to: '/appointments', label: 'Appointments', icon: Activity, need: ['consultations.read'], el: <Appointments /> },
      { to: '/payments', label: 'Payments', icon: CreditCard, need: ['payments.read'], el: <Payments /> },
    ],
  },
  {
    title: 'Catalogue', items: [
      { to: '/tests', label: 'Tests and scans', icon: TestTubes, need: ['catalog.manage'], el: crud('tests') },
      { to: '/packages', label: 'Packages', icon: Boxes, need: ['catalog.manage'], el: crud('packages') },
      { to: '/categories', label: 'Categories', icon: FolderTree, need: ['catalog.manage'], el: crud('categories') },
      { to: '/parameters', label: 'Parameters', icon: FlaskConical, need: ['catalog.manage'], el: crud('parameters') },
      { to: '/doctors', label: 'Doctors', icon: Stethoscope, need: ['doctors.manage'], el: crud('doctors') },
    ],
  },
  {
    title: 'Growth', items: [
      { to: '/coupons', label: 'Coupons', icon: Ticket, need: ['marketing.manage'], el: crud('coupons') },
      { to: '/offers', label: 'Offers', icon: Megaphone, need: ['marketing.manage'], el: crud('offers') },
      { to: '/plans', label: 'Plans', icon: BadgePercent, need: ['marketing.manage'], el: crud('plans') },
      { to: '/articles', label: 'Articles', icon: Newspaper, need: ['content.manage'], el: crud('articles') },
      { to: '/article-categories', label: 'Article topics', icon: BookOpen, need: ['content.manage'], el: crud('articleCategories') },
      { to: '/notifications', label: 'Notifications', icon: Bell, need: ['notifications.send'], el: <Broadcasts /> },
    ],
  },
  {
    title: 'System', items: [
      { to: '/staff', label: 'Staff', icon: Users, need: ['roles.manage'], el: <Staff /> },
      { to: '/roles', label: 'Roles', icon: ShieldCheck, need: ['roles.manage'], el: <Roles /> },
      { to: '/audit', label: 'Audit log', icon: ScrollText, need: ['audit.read'], el: <Audit /> },
    ],
  },
]
const DETAIL: Omit<Item, 'label' | 'icon'>[] = [
  { to: '/bookings/:id', need: ['bookings.read'], el: <Booking /> },
  { to: '/reports/:id', need: ['reports.read'], el: <Report /> },
  { to: '/customers/:id', need: ['customers.read'], el: <Customer /> },
  { to: '/support/:id', need: ['support.manage'], el: <TicketPage /> },
  { to: '/workspace/:id', need: ['doctor.work'], el: <Visit /> },
]

const Logo = () => <div className="brand"><svg width="28" height="28" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="9" fill="#0b7a75" /><path d="M16 7c4 5.200 6.500 8.200 6.500 11.500a6.500 6.500 0 0 1-13 0C9.500 15.200 12 12.200 16 7z" fill="#fff" /></svg>Glocal Health</div>

const Login = () => {
  const [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const go = useAct(() => signIn(email, password), { fail: () => {} })
  return (
    <main className="login">
      <form onSubmit={(e) => { e.preventDefault(); go.mutate() }}>
        <Logo />
        <div><h1>Staff sign in</h1><p className="muted">Use the email your administrator gave you.</p></div>
        <Field label="Email"><Input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" error={go.error?.message}><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button kind="primary" type="submit" busy={go.isPending}>Sign in</Button>
      </form>
    </main>
  )
}

const Shell = () => {
  const { me } = useSession()
  const can = useCan()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); scrollTo(0, 0) }, [pathname])
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(...i.need)) })).filter((g) => g.items.length)
  const allowed = [...NAV.flatMap((g) => g.items), ...DETAIL].filter((i) => can(...i.need))
  const first = groups[0]?.items[0]?.to
  return (
    <div className="shell">
      <nav className={`nav ${open ? 'open' : ''}`} aria-label="Main">
        <Logo />
        {groups.map((g) => <div key={g.title}><h2>{g.title}</h2>{g.items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/'}><i.icon size={17} aria-hidden />{i.label}</NavLink>)}</div>)}
        <div className="who">
          <div><div className="strong">{me?.profile?.fullName ?? me?.email}</div><div className="muted small-text">{me && ROLE_LABELS[me.role]}</div></div>
          <Button small onClick={() => void signOut()}><LogOut size={15} aria-hidden />Sign out</Button>
        </div>
      </nav>
      <button type="button" className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />
      <div>
        <Button className="menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={18} aria-hidden />Menu</Button>
        <main className="main">
          <Suspense fallback={<Skeleton />}>
            <Routes>
              {allowed.map((i) => <Route key={i.to} path={i.to} element={i.el} />)}
              {first && !can('dashboard.view') && <Route path="/" element={<Navigate to={first} replace />} />}
              <Route path="*" element={<Empty title="You cannot open this page" text="It does not exist, or your role does not include it." />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

const App = () => {
  const { status } = useSession()
  return status === 'loading' ? <Skeleton /> : status === 'in' ? <Shell /> : <Login />
}
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: (n, e: any) => n < 2 && (e.status === 0 || e.status >= 500) } } })
void boot()
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}><BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}><App /></BrowserRouter><Toasts /></QueryClientProvider></StrictMode>)
