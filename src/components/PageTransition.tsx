import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

interface PageTransitionProps {
  children: ReactNode;
}

/**
 * Wraps the active route so every page-to-page navigation triggers a smooth
 * glide-in entrance, subtle luminous wash fade, and top teal sweep bar.
 */
export function PageTransition({ children }: PageTransitionProps) {
  const location = useLocation();
  const [transitionKey, setTransitionKey] = useState(0);
  const [showOverlay, setShowOverlay] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    setTransitionKey((k) => k + 1);
    setShowOverlay(true);
    const timer = window.setTimeout(() => setShowOverlay(false), 540);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  return (
    <>
      {showOverlay && (
        <>
          <div key={`sweep-${transitionKey}`} className="route-sweep-bar" aria-hidden="true" />
          <div key={`curtain-${transitionKey}`} className="route-curtain" aria-hidden="true" />
        </>
      )}
      <div key={location.pathname} className="animate-page-enter">
        {children}
      </div>
    </>
  );
}
