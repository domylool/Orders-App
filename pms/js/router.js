// Router hash-based minimale con parametri di query.
const routes = new Map();
let notFound = null;
let current = null;

export function route(path, handler) {
  routes.set(path, handler);
}

export function setNotFound(fn) { notFound = fn; }

export function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const params = {};
  new URLSearchParams(qs || '').forEach((v, k) => { params[k] = v; });
  return { path: path || '/', params };
}

export function navigate(path, params = {}) {
  const qs = new URLSearchParams(params).toString();
  location.hash = path + (qs ? '?' + qs : '');
}

export function currentRoute() { return current; }

export function startRouter(mount) {
  const run = () => {
    const { path, params } = parseHash();
    current = { path, params };
    const h = routes.get(path) || notFound;
    mount.scrollTop = 0;
    window.scrollTo(0, 0);
    if (h) h(mount, params);
  };
  window.addEventListener('hashchange', run);
  run();
  return run;
}
