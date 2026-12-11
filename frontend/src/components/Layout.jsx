import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Compass, Plus, User, LogOut, LogIn, ScanLine, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isExplore = location.pathname === '/';

  const signOut = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#0d1117] text-slate-100 md:flex">
      {/* Desktop slim navigation rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:sticky md:top-0 md:z-[1100] md:flex md:h-dvh md:w-[76px] md:shrink-0 md:flex-col md:items-center md:justify-between md:border-r md:border-white/[0.08] md:bg-[#0f141c] md:py-4"
      >
        <div className="flex w-full flex-col items-center gap-5">
          <Link
            to="/"
            title="CivicTrace"
            className="grid h-10 w-10 place-items-center rounded-xl bg-[#1b222e] text-[#e79f43] ring-1 ring-white/10 transition hover:bg-[#232c3b]"
          >
            <ScanLine size={20} />
          </Link>

          <nav className="flex w-full flex-col items-center gap-2 px-2">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `flex w-full flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`
              }
            >
              <Compass size={19} />
              <span>Explore</span>
            </NavLink>

            <NavLink
              to="/solved"
              className={({ isActive }) =>
                `flex w-full flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`
              }
            >
              <CheckCircle2 size={19} />
              <span>Solved</span>
            </NavLink>

            <NavLink
              to="/submit"
              title="Report an issue"
              className={({ isActive }) =>
                `flex w-full flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-semibold transition ${
                  isActive
                    ? 'bg-[#e79f43] text-[#0d1117]'
                    : 'bg-[#e79f43]/90 text-[#0d1117] hover:bg-[#e79f43]'
                }`
              }
            >
              <Plus size={19} strokeWidth={2.4} />
              <span>Report</span>
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) =>
                `flex w-full flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                }`
              }
            >
              <User size={19} />
              <span>Profile</span>
            </NavLink>
          </nav>
        </div>

        <div className="flex w-full flex-col items-center gap-2 px-2">
          {user ? (
            <button
              type="button"
              onClick={signOut}
              title={`Sign out (${user.name})`}
              className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-slate-400 transition hover:bg-white/[0.05] hover:text-slate-200"
            >
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          ) : (
            <Link
              to="/login"
              title="Sign in"
              className="flex w-full flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.05] hover:text-white"
            >
              <LogIn size={18} />
              <span>Sign in</span>
            </Link>
          )}
        </div>
      </aside>

      {/* Main content area */}
      <main
        className={
          isExplore
            ? 'relative h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] w-full flex-1 overflow-hidden md:h-dvh'
            : 'min-h-dvh w-full flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'
        }
      >
        {children}
      </main>

      {/* Mobile bottom navigation: Explore, Solved, Report, Profile */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-[1100] flex min-h-16 items-center border-t border-white/[0.08] bg-[#0f141c]/95 px-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur-md md:hidden"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition ${
              isActive ? 'text-white' : 'text-slate-400'
            }`
          }
        >
          <Compass size={20} />
          <span>Explore</span>
        </NavLink>

        <NavLink
          to="/solved"
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition ${
              isActive ? 'text-white' : 'text-slate-400'
            }`
          }
        >
          <CheckCircle2 size={20} />
          <span>Solved</span>
        </NavLink>

        <NavLink
          to="/submit"
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-semibold transition ${
              isActive ? 'text-[#f3b562]' : 'text-[#e79f43]'
            }`
          }
        >
          <Plus size={20} strokeWidth={2.4} />
          <span>Report</span>
        </NavLink>

        <NavLink
          to="/profile"
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium transition ${
              isActive ? 'text-white' : 'text-slate-400'
            }`
          }
        >
          <User size={20} />
          <span>Profile</span>
        </NavLink>
      </nav>
    </div>
  );
}
