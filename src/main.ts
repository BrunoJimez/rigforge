import { RigApp } from './app';

const app = new RigApp();
app.mount();

declare global {
  interface Window {
    __rigforge?: RigApp;
  }
}

window.__rigforge = app;

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app.link.dispose();
    app.audio.dispose();
  });
}
