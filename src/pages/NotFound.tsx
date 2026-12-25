import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';

export function NotFound() {
  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />
      <main className="flex-1 flex flex-col items-center justify-center px-4 text-center">
        <p className="font-mono-tabular text-xs font-semibold text-stone-500 mb-2">404</p>
        <h1 className="font-display text-2xl font-bold text-stone-900">Page not found</h1>
        <p className="text-sm text-stone-600 mt-2 max-w-sm">
          The page or session route you requested could not be found.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            to="/"
            className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            Back Home
          </Link>
          <Link
            to="/join"
            className="px-4 py-2 text-sm font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg"
          >
            Join a Session
          </Link>
        </div>
      </main>
    </div>
  );
}
