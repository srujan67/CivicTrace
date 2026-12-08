import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Map, List, User, Plus, LogOut, ScanLine } from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const nav = [
    ['/', 'Overview', Map],
    ['/map', 'Civic Map', ScanLine],
    ['/reports', 'Reports', List],
  ];
  const signOut = async () => { await logout(); navigate('/login'); };
  return (
    <div className="min-h-screen bg-[#edf1f4]">
      <header className="sticky top-0 z-[1000] border-b border-white/10 bg-[#101827] text-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center px-4 md:px-6">
          <Link to="/" className="mr-8 flex items-center gap-2 font-bold tracking-tight">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#e79f43] text-[#101827]"><ScanLine size={20}/></span>
            CivicTrace
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {nav.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({isActive}) => `flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-white/10 text-white' : 'text-slate-300 hover:text-white'}`}>
                <Icon size={16}/>{label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {user ? (
              <>
                <Link to="/submit" className="hidden items-center gap-2 rounded-lg bg-[#e79f43] px-3 py-2 text-sm font-semibold text-[#101827] sm:flex"><Plus size={16}/>Report issue</Link>
                <Link to="/profile" className="grid h-9 w-9 place-items-center rounded-full border border-white/20 text-slate-200" title="Profile"><User size={17}/></Link>
                <button onClick={signOut} className="grid h-9 w-9 place-items-center text-slate-400 hover:text-white" title="Log out"><LogOut size={17}/></button>
              </>
            ) : (
              <Link to="/login" className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#101827]">Sign in</Link>
            )}
          </div>
        </div>
      </header>
      <main>{children}</main>
      <nav className="fixed bottom-0 left-0 right-0 z-[1000] flex border-t border-slate-200 bg-white p-2 md:hidden">
        {nav.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({isActive}) => `flex flex-1 flex-col items-center gap-1 py-1 text-xs ${isActive ? 'text-[#b86f20]' : 'text-slate-500'}`}><Icon size={19}/>{label}</NavLink>
        ))}
        {user && <Link to="/submit" className="flex flex-1 flex-col items-center gap-1 py-1 text-xs text-slate-500"><Plus size={19}/>Report</Link>}
      </nav>
    </div>
  );
}
