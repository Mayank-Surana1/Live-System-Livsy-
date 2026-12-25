import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LivsyLogo } from './LivsyLogo';

export function Navbar() {
  const { firebaseUser, hostProfile, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('livsy_theme') === 'dark' ? 'dark' : 'light';
  });
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    window.localStorage.setItem('livsy_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const handleSignOut = async () => {
    setMobileOpen(false);
    await signOut();
    navigate('/');
  };

  const closeMobile = () => setMobileOpen(false);

  const isStudent = hostProfile?.role === 'student';
  const navLinkClass = (active: boolean) =>
    `transition-colors whitespace-nowrap shrink-0 ${
      active
        ? 'text-teal-800 font-semibold'
        : 'text-stone-600 hover:text-stone-900'
    }`;

  const mobileItemClass = (active: boolean) =>
    `block px-3 py-3 text-sm font-medium rounded-lg transition-colors ${
      active
        ? 'bg-teal-50 text-teal-800 font-semibold'
        : 'text-stone-700 hover:bg-[#F2EFE9]'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-[#FFFEFB]/90 backdrop-blur-md border-b border-[#E2DDD3]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
        <Link
          to="/"
          onClick={closeMobile}
          className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
        >
          <LivsyLogo size="md" />
          <span>Livsy</span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <Link to="/join" className={navLinkClass(location.pathname === '/join')}>
            Join Session
          </Link>
          {firebaseUser ? (
            <>
              <Link
                to={isStudent ? '/student/dashboard' : '/host/dashboard'}
                className={navLinkClass(
                  location.pathname === '/host/dashboard' ||
                    location.pathname === '/student/dashboard',
                )}
              >
                {isStudent ? 'My Sessions' : 'Dashboard'}
              </Link>
              {!isStudent && (
                <Link
                  to="/host/create-session"
                  className={navLinkClass(location.pathname === '/host/create-session')}
                >
                  New Session
                </Link>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="text-stone-600 hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/register/student"
                className={navLinkClass(location.pathname === '/register/student')}
              >
                Student Sign Up
              </Link>
              <Link
                to="/register/host"
                className={navLinkClass(location.pathname === '/register/host')}
              >
                Host Sign Up
              </Link>
              <Link to="/login" className={navLinkClass(location.pathname === '/login')}>
                Sign In
              </Link>
            </>
          )}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E2DDD3] text-stone-600 hover:text-stone-900 hover:bg-[#EFEBE2] transition-colors cursor-pointer"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <Link
            to={firebaseUser && !isStudent ? '/host/create-session' : '/join'}
            onClick={closeMobile}
            className="hidden sm:inline-flex px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            {firebaseUser && !isStudent ? 'Create Session' : 'Join with Code'}
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-stone-700 hover:bg-[#EFEBE2] transition-colors cursor-pointer"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav className="md:hidden border-t border-[#E2DDD3] bg-[#FFFEFB] px-4 py-3 space-y-1 shadow-lg animate-tab-enter">
          <Link
            to="/join"
            onClick={closeMobile}
            className={mobileItemClass(location.pathname === '/join')}
          >
            Join Session with Code
          </Link>
          {firebaseUser ? (
            <>
              <Link
                to={isStudent ? '/student/dashboard' : '/host/dashboard'}
                onClick={closeMobile}
                className={mobileItemClass(
                  location.pathname === '/host/dashboard' ||
                    location.pathname === '/student/dashboard',
                )}
              >
                {isStudent ? 'My Sessions' : 'Host Dashboard'}
              </Link>
              {!isStudent && (
                <Link
                  to="/host/create-session"
                  onClick={closeMobile}
                  className={mobileItemClass(location.pathname === '/host/create-session')}
                >
                  Create New Session
                </Link>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full text-left block px-3 py-3 text-sm font-medium rounded-lg text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/register/student"
                onClick={closeMobile}
                className={mobileItemClass(location.pathname === '/register/student')}
              >
                Student Sign Up
              </Link>
              <Link
                to="/register/host"
                onClick={closeMobile}
                className={mobileItemClass(location.pathname === '/register/host')}
              >
                Teacher / Host Sign Up
              </Link>
              <Link
                to="/login"
                onClick={closeMobile}
                className={mobileItemClass(location.pathname === '/login')}
              >
                Sign In
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
