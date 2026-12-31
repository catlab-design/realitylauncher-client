// index.html already shows the splash. The launcher itself, styles included, loads behind it:
// a style sheet imported here would hold back the first paint.
void Promise.resolve(window.__splash?.drawn).then(() => import('./boot'));

export {};
