// EclipSes: phones get the mobile app, but a wide touch screen (a foldable
// opened, a tablet) gets the desktop layout with the sidebar beside the page,
// like Notion. The server picks the app from the user agent and the
// `eclipses_layout` cookie; this keeps the cookie in line with the screen width
// and reloads when the device crosses the breakpoint (folding / unfolding).

const COOKIE = 'eclipses_layout';
const DESKTOP_MIN_WIDTH = 768;
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry/i;

type Layout = 'mobile' | 'desktop';

function wantedLayout(): Layout {
  return window.innerWidth >= DESKTOP_MIN_WIDTH ? 'desktop' : 'mobile';
}

function writeCookie(layout: Layout) {
  document.cookie = `${COOKIE}=${layout}; path=/; max-age=31536000; samesite=lax`;
}

function isTouchDevice() {
  return (
    MOBILE_UA.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
  );
}

/**
 * Call before mounting the app. Returns false when the page is being reloaded
 * into the other app, in which case the app should not be mounted.
 */
export function syncEclipsesLayout(current: Layout): boolean {
  if (typeof window === 'undefined' || !isTouchDevice()) return true;

  const wanted = wantedLayout();
  writeCookie(wanted);
  if (wanted !== current) {
    window.location.reload();
    return false;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const next = wantedLayout();
      if (next !== current) {
        writeCookie(next);
        window.location.reload();
      }
    }, 400);
  });
  return true;
}
