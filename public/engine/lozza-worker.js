// Lozza NNUE browser worker loader. Engine source is MIT-licensed and served by jsDelivr.
// Upstream: https://github.com/op12no2/lozza
try {
  importScripts('https://cdn.jsdelivr.net/gh/op12no2/lozza@main/lozzaNNUE.js');
} catch (error) {
  self.postMessage('info string Lozza load error: ' + (error && error.message ? error.message : String(error)));
}
