import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaControls({
  showSettings,
  busy,
}: {
  showSettings: boolean;
  busy: boolean;
}) {
  const [install, setInstall] = useState<InstallPromptEvent>();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [waiting, setWaiting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const lifecycle = new AbortController();
    const signal = lifecycle.signal;
    window.addEventListener(
      'beforeinstallprompt',
      (event) => {
        event.preventDefault();
        setInstall(event as InstallPromptEvent);
      },
      { signal },
    );
    window.addEventListener('appinstalled', () => setInstall(undefined), {
      signal,
    });

    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      const base = new URL(import.meta.env.BASE_URL, window.location.origin);
      void navigator.serviceWorker
        .register(new URL('sw.js', base), {
          scope: base.pathname,
          updateViaCache: 'none',
        })
        .then((worker) => {
          if (signal.aborted) return;
          const watch = () => {
            if (worker.waiting && navigator.serviceWorker.controller)
              setWaiting(true);
            worker.installing?.addEventListener(
              'statechange',
              () => {
                if (worker.waiting && navigator.serviceWorker.controller)
                  setWaiting(true);
              },
              { signal },
            );
          };
          worker.addEventListener('updatefound', watch, { signal });
          setRegistration(worker);
          watch();
        })
        .catch(() => {
          if (!signal.aborted)
            setMessage('The offline app shell could not be registered.');
        });
    }
    return () => lifecycle.abort();
  }, []);

  async function check() {
    if (!registration) return;
    try {
      await registration.update();
    } catch {
      setMessage(
        'Could not check for updates. Connect to the internet and try again.',
      );
    }
  }

  function apply() {
    const worker = registration?.waiting;
    if (!worker || busy) return;
    setApplying(true);
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => window.location.reload(),
      { once: true },
    );
    worker.postMessage({ type: 'SKIP_WAITING' });
  }

  if (!showSettings && !waiting && !install) return null;
  return (
    <section
      className="content-panel stack"
      aria-label="App installation and updates"
    >
      {showSettings && (
        <>
          <h2>Install PulseLite</h2>
          {!install && (
            <p>
              Use your browser’s Install or Add to Home Screen option when
              available.
            </p>
          )}
        </>
      )}
      {install && (
        <button
          type="button"
          className="accent-button"
          onClick={() => {
            void install
              .prompt()
              .then(() => setInstall(undefined))
              .catch(() => setInstall(undefined));
          }}
        >
          Install PulseLite
        </button>
      )}
      {showSettings && registration && !waiting && (
        <button
          type="button"
          className="secondary-button"
          onClick={() => void check()}
        >
          Check for app updates
        </button>
      )}
      {waiting && (
        <div className="row-actions">
          <p>
            {busy
              ? 'An update is ready. Finish the current transfer to apply it.'
              : 'An app update is ready.'}
          </p>
          <button
            type="button"
            className="accent-button"
            disabled={busy || applying}
            onClick={apply}
          >
            Update app
          </button>
        </div>
      )}
      {showSettings && message && <p role="status">{message}</p>}
    </section>
  );
}
