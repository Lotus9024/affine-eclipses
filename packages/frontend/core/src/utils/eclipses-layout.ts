// EclipSes: phones get the mobile app, but a wide touch screen (a foldable
// opened, a tablet, a phone in a wide split screen) gets the desktop layout
// with the sidebar beside the page, like Notion. The server picks the app from
// the user agent and the `eclipses_layout` cookie (the cookie only counts for
// phones and tablets; computers always get the desktop app). This keeps the
// cookie in line with the screen width and reloads when the device crosses the
// breakpoint (folding / unfolding, entering / leaving split screen).

const COOKIE = 'eclipses_layout';
const COOKIE_RE = /(?:^|;\s*)eclipses_layout=(desktop|mobile)(?:;|$)/;
// Hysteresis: between the two widths the current app stays, so a resize that
// lands in the middle never bounces between apps.
const DESKTOP_MIN_WIDTH = 700;
const MOBILE_MAX_WIDTH = 600;
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry/i;
// Reload-loop guard: at most this many layout reloads per window of time.
const GUARD_KEY = 'eclipses_layout_reloads';
const GUARD_MAX = 3;
const GUARD_WINDOW_MS = 60_000;

type Layout = 'mobile' | 'desktop';

function wantedLayout(current: Layout): Layout {
  const width = window.innerWidth;
  if (width >= DESKTOP_MIN_WIDTH) return 'desktop';
  if (width < MOBILE_MAX_WIDTH) return 'mobile';
  return current;
}

function readCookie(): string | undefined {
  try {
    return COOKIE_RE.exec(document.cookie)?.[1];
  } catch {
    return undefined;
  }
}

/** Returns true when the cookie really holds the value (cookies may be off). */
function writeCookie(layout: Layout): boolean {
  try {
    document.cookie = `${COOKIE}=${layout}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    return false;
  }
  return readCookie() === layout;
}

/**
 * Phones, foldables and tablets (the server's notion: only these honour the
 * cookie). Computers, touch laptops included, are not.
 */
export function isPhoneDevice() {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as { userAgentData?: { mobile?: boolean } })
    .userAgentData;
  return uaData?.mobile === true || MOBILE_UA.test(navigator.userAgent);
}

function reloadAllowed(): boolean {
  try {
    const now = Date.now();
    const recent = (
      JSON.parse(sessionStorage.getItem(GUARD_KEY) ?? '[]') as number[]
    ).filter(t => now - t < GUARD_WINDOW_MS);
    if (recent.length >= GUARD_MAX) return false;
    recent.push(now);
    sessionStorage.setItem(GUARD_KEY, JSON.stringify(recent));
    return true;
  } catch {
    // no sessionStorage: allow, the cookie check already stops most loops
    return true;
  }
}

/** Switches to the other app; false when it is not safe to reload. */
function switchTo(layout: Layout): boolean {
  if (!writeCookie(layout) || !reloadAllowed()) return false;
  window.location.reload();
  return true;
}

/**
 * Call before mounting the app. Returns false when the page is being reloaded
 * into the other app, in which case the app should not be mounted.
 */
export function syncEclipsesLayout(current: Layout): boolean {
  try {
    if (typeof window === 'undefined' || !isPhoneDevice()) return true;
    // lets CSS tighten the desktop app on a wide touch screen (Fold, tablet)
    document.documentElement.dataset.eclipsesTouch = 'true';

    const wanted = wantedLayout(current);
    if (wanted !== current) {
      if (switchTo(wanted)) return false;
    } else if (readCookie() !== current) {
      writeCookie(current);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = wantedLayout(current);
        if (next !== current) switchTo(next);
      }, 500);
    });
  } catch (err) {
    console.error('Failed to sync layout', err);
  }
  return true;
}

// Like Notion on a tablet or an opened Z Fold: a touch screen keeps the desktop
// sidebar as a drawer over the page until the page is really wide (portrait
// Fold ~884px gets the drawer, landscape ~1104px keeps it docked). Computers
// keep AFFiNE's own breakpoint.
const TOUCH_SIDEBAR_DRAWER_BELOW = 1024;
const SIDEBAR_DRAWER_BELOW = 768;

/** Width under which the desktop sidebar floats over the page as a drawer */
export function sidebarDrawerBelow() {
  return isPhoneDevice() ? TOUCH_SIDEBAR_DRAWER_BELOW : SIDEBAR_DRAWER_BELOW;
}

/** Whether the desktop sidebar starts as a drawer (read before first render) */
export function startsWithSidebarDrawer() {
  if (typeof window === 'undefined') return false;
  if (BUILD_CONFIG.isElectron || BUILD_CONFIG.isMobileEdition) return false;
  return document.body
    ? document.body.clientWidth < sidebarDrawerBelow()
    : window.innerWidth < sidebarDrawerBelow();
}
