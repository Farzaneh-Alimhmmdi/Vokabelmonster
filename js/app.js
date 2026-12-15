import { openDB, getAllCards } from './db.js';
import { renderSearch } from './ui/search.js';
import { renderReview } from './ui/review.js';
import { renderWords } from './ui/words.js';
import { renderLists } from './ui/lists.js';
import { renderStats } from './ui/stats.js';
import { renderSettings } from './ui/settings.js';
import { APP_VERSION } from './version.js';
import { updateDueCountBadge } from './reminders.js';

const ROUTES = {
  search: renderSearch,
  review: renderReview,
  words: renderWords,
  lists: renderLists,
  stats: renderStats,
  settings: renderSettings,
};
const HEADER_COLLAPSE_SCROLL = Number.parseFloat(
  getComputedStyle(document.documentElement).getPropertyValue('--header-collapse-scroll')
);
let appServiceWorkerRegistration = null;

function getRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return ROUTES[hash] ? hash : 'search';
}

function updateNetworkStatus() {
  const pill = document.getElementById('network-status');
  if (!pill) return;
  if (navigator.onLine) {
    pill.textContent = 'Online';
    pill.classList.remove('offline');
  } else {
    pill.textContent = 'Offline';
    pill.classList.add('offline');
  }
}

async function updateReviewDueIndicator() {
  const dot = document.getElementById('review-due-dot');
  const reviewTab = document.querySelector('.tab-link[data-route="review"]');
  if (!dot || !reviewTab) return;
  try {
    const cards = await getAllCards();
    const due = cards.some((card) => card.srs && card.srs.state !== 'new' && (card.srs.due ?? 0) <= Date.now());
    dot.hidden = !due;
    reviewTab.setAttribute('aria-label', due ? 'Review, cards due' : 'Review');
  } catch {
    dot.hidden = true;
  }
}

function updateHeaderCollapse() {
  const header = document.querySelector('.app-header');
  if (header) header.classList.toggle('is-collapsed', window.scrollY > HEADER_COLLAPSE_SCROLL);
}

const errorLog = [];
let lastSuccessfulRoute = 'search';

export function getErrorLog() {
  return [...errorLog];
}

function logAppError(msg) {
  errorLog.unshift({ ts: new Date().toISOString(), msg: String(msg) });
  if (errorLog.length > 20) errorLog.pop();
}

function showErrorBoundary(error, route = getRoute()) {
  const main = document.getElementById('app-main');
  if (!main) return;
  main.innerHTML = '';
  const card = document.createElement('section');
  card.className = 'card app-error-boundary';
  const heading = document.createElement('h2');
  heading.textContent = 'This screen could not be opened';
  const message = document.createElement('p');
  message.className = 'banner banner-error';
  message.setAttribute('role', 'alert');
  message.textContent = error?.message || String(error || 'Unknown error');
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'btn btn-primary';
  back.textContent = 'Back';
  back.onclick = () => {
    const target = lastSuccessfulRoute !== route ? lastSuccessfulRoute : 'search';
    if (getRoute() === target) renderCurrentRoute();
    else window.location.hash = `#/${target}`;
  };
  card.append(heading, message, back);
  main.appendChild(card);
}

async function renderCurrentRoute() {
  const route = getRoute();
  const main = document.getElementById('app-main');
  if (!main) return;
  main.classList.remove('words-screen', 'list-detail-container', 'search-screen', 'review-screen', 'stats-screen', 'settings-screen', 'lists-screen');

  document.querySelectorAll('.tab-link').forEach((link) => {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  try {
    await ROUTES[route](main);
    lastSuccessfulRoute = route;
    updateReviewDueIndicator();
  } catch (err) {
    logAppError(`Error rendering ${route}: ${err?.message || String(err)}`);
    showErrorBoundary(err, route);
  }
}

window.addEventListener('error', (e) => {
  const location = e.filename ? ` (${e.filename}:${e.lineno || 0}:${e.colno || 0})` : '';
  const message = `${e.message || 'Unknown error'}${location}`;
  logAppError(message);
  showErrorBoundary(new Error(message));
});

window.addEventListener('unhandledrejection', (e) => {
  const message = e.reason?.message || String(e.reason || 'Unhandled rejection');
  logAppError(message);
  showErrorBoundary(e.reason instanceof Error ? e.reason : new Error(message));
});

function getWorkerVersion(worker) {
  if (typeof MessageChannel === 'undefined') return Promise.resolve('');
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => resolve(''), 1200);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timeout);
      resolve(String(event.data?.version || ''));
      channel.port1.close();
    };
    worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
  });
}

function showUpdateToast(version = '') {
  if (document.getElementById('sw-update-toast')) return;
  const toast = document.createElement('div');
  toast.id = 'sw-update-toast';
  toast.className = 'update-toast';

  const txt = document.createElement('span');
  txt.textContent = version ? `Version ${version} is ready.` : 'A new app version is ready.';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-primary btn-sm';
  btn.textContent = 'Reload';
  btn.onclick = () => {
    btn.disabled = true;
    btn.textContent = 'Updating…';
    const worker = appServiceWorkerRegistration?.waiting;
    if (worker) {
      let didReload = false;
      let timeoutId = 0;
      const reloadOnControl = () => {
        if (didReload) return;
        didReload = true;
        window.clearTimeout(timeoutId);
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', reloadOnControl, { once: true });
      worker.postMessage({ type: 'SKIP_WAITING' });
      timeoutId = window.setTimeout(reloadOnControl, 5000);
      return;
    }
    window.location.reload();
  };

  toast.append(txt, btn);
  document.body.appendChild(toast);
}

async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    appServiceWorkerRegistration = reg;
    if (reg.waiting && navigator.serviceWorker.controller) {
      getWorkerVersion(reg.waiting).then(showUpdateToast);
    }
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          getWorkerVersion(worker).then(showUpdateToast);
        }
      });
    });
    // Ask the browser to revalidate sw.js instead of waiting for its periodic check.
    reg.update().catch((err) => console.warn('Service worker update check failed:', err));
  } catch (err) {
    console.warn('Service worker registration failed:', err);
  }
}

export async function checkForAppUpdate() {
  if (!('serviceWorker' in navigator)) return 'Service worker updates are not supported in this browser.';
  const reg = appServiceWorkerRegistration || await navigator.serviceWorker.getRegistration('./');
  if (!reg) return 'The app update service is not registered yet.';
  appServiceWorkerRegistration = reg;
  await reg.update();
  if (reg.waiting || reg.installing) return `Checking for an update to v${APP_VERSION}…`;
  return `Update check complete. App version: v${APP_VERSION}.`;
}

async function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Ignore if unsupported
    }
  }
}

async function init() {
  updateNetworkStatus();
  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  window.addEventListener('hashchange', renderCurrentRoute);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void updateDueCountBadge();
  });
  window.addEventListener('scroll', updateHeaderCollapse, { passive: true });
  updateHeaderCollapse();

  try {
    await openDB();
  } catch (err) {
    console.error('IndexedDB init failed:', err);
  }

  await requestPersistence();
  void updateDueCountBadge();
  await registerSW();
  await renderCurrentRoute();
}

init().catch((err) => {
  const main = document.getElementById('app-main');
  if (!main) return;
  main.innerHTML = '';
  const card = document.createElement('section');
  card.className = 'card';
  const h2 = document.createElement('h2');
  h2.textContent = 'Startup Error';
  const p = document.createElement('p');
  p.className = 'banner banner-error';
  p.textContent = err?.message || String(err);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-primary';
  btn.textContent = 'Reload';
  btn.onclick = () => window.location.reload();
  card.append(h2, p, btn);
  main.appendChild(card);
});
