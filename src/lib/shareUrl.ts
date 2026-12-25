const PUBLIC_URL_STORAGE_KEY = 'livsy_public_app_url';
let serverPublicOriginCache = '';

export async function fetchServerPublicOrigin(): Promise<string> {
  try {
    const res = await fetch('/api/config/public');
    if (!res.ok) return '';
    const data = (await res.json()) as { publicAppUrl?: string };
    const normalized = (data.publicAppUrl || '').trim().replace(/\/+$/, '');
    serverPublicOriginCache = normalized;
    return normalized;
  } catch {
    return '';
  }
}

export function isPrivatePreviewOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return /^https:\/\/ais-dev-/i.test(window.location.origin);
}

export function getSuggestedSharedOrigin(): string {
  if (typeof window === 'undefined') return '';
  if (isPrivatePreviewOrigin()) {
    return window.location.origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  return window.location.origin;
}

export function getSavedPublicOrigin(): string {
  if (typeof window === 'undefined') return serverPublicOriginCache;
  return (
    (localStorage.getItem(PUBLIC_URL_STORAGE_KEY) || '').trim().replace(/\/+$/, '') ||
    serverPublicOriginCache
  );
}

export function savePublicOrigin(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) {
    localStorage.removeItem(PUBLIC_URL_STORAGE_KEY);
    return serverPublicOriginCache;
  }
  // Ensure protocol is present so QR codes always open reliably on phone cameras
  const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  localStorage.setItem(PUBLIC_URL_STORAGE_KEY, normalized);
  return normalized;
}

export function getShareableOrigin(): string {
  if (typeof window === 'undefined') return serverPublicOriginCache;
  const saved = getSavedPublicOrigin();
  if (saved) return saved;
  return window.location.origin;
}

export function getShareableJoinUrl(sessionCode: string): string {
  const code = sessionCode.trim().toUpperCase();
  return `${getShareableOrigin()}/session/${encodeURIComponent(code)}`;
}
