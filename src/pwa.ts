export function registerPwa() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .catch(error =>
          console.error('Service worker registration failed:', error)
        );
    });
  }
}
