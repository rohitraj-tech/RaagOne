import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AudioController } from '../player/audio-controller';
import {
  searchYouTube,
  youtubeEmbedUrl,
  youtubeVideoId,
  type YouTubeVideo,
} from './youtube';

export function YouTubeSearch({ controller }: { controller: AudioController }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="stack">
      <button
        type="button"
        className="secondary-button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Close YouTube search' : 'Search on YouTube'}
      </button>
      {open && <YouTubeSearchForm controller={controller} />}
    </div>
  );
}

function YouTubeSearchForm({ controller }: { controller: AudioController }) {
  const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState('');
  const [key, setKey] = useState('');
  const [results, setResults] = useState<YouTubeVideo[]>([]);
  const [selected, setSelected] = useState<YouTubeVideo>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const heading = useId();
  const player = useRef<HTMLElement>(null);

  useEffect(() => {
    function stopWhenHidden() {
      if (document.hidden) setSelected(undefined);
    }
    // Close the embed when the app's own audio is requested. The two
    // playback engines cannot share a queue or expose the same controls.
    const unsubscribe = controller.subscribe(() => {
      if (controller.getSnapshot().playRequested) setSelected(undefined);
    });
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      unsubscribe();
      request.current?.abort();
      request.current = null;
    };
  }, [controller]);

  useEffect(() => {
    if (selected) player.current?.focus();
  }, [selected]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent) return;
    const term = query.trim();
    request.current?.abort();
    request.current = null;
    setSelected(undefined);
    setResults([]);
    setNotice('');
    setError('');
    setBusy(false);

    if (!navigator.onLine) {
      setError('Connect to the internet to use YouTube.');
      return;
    }

    const linkedId = youtubeVideoId(term);
    if (linkedId) {
      setResults([{ id: linkedId, title: 'Linked YouTube video' }]);
      return;
    }
    if (term.includes('://')) {
      setError('Use an HTTPS YouTube watch or share link.');
      return;
    }
    if (!term) {
      setError('Enter a song, artist or YouTube link.');
      return;
    }
    if (!key.trim()) {
      setError('Enter a YouTube Data API key to search by name.');
      return;
    }

    const operation = new AbortController();
    const deadline = AbortSignal.timeout(10_000);
    request.current = operation;
    setBusy(true);
    try {
      const matches = await searchYouTube(
        term,
        key.trim(),
        AbortSignal.any([operation.signal, deadline]),
      );
      if (request.current !== operation) return;
      setResults(matches);
      setNotice(matches.length ? '' : 'No embeddable music results found.');
    } catch (failure) {
      if (operation.signal.aborted) return;
      setError(
        deadline.aborted
          ? 'YouTube search timed out. Try again.'
          : failure instanceof TypeError || failure instanceof SyntaxError
            ? 'YouTube could not be reached or returned an invalid response.'
            : failure instanceof Error
              ? failure.message
              : 'YouTube search failed.',
      );
    } finally {
      if (request.current === operation) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function play(video: YouTubeVideo) {
    controller.pause();
    setSelected(video);
  }

  return (
    <section className="online-variant stack" aria-labelledby={heading}>
      <h2 id={heading}>YouTube search</h2>
      <p className="muted">
        Search sends your query and browser API key to YouTube API Services.
        Playing a result connects to YouTube. RaagOne clears the query, key and
        results when you close this panel or leave Search.
      </p>
      <p className="row-actions">
        <a
          className="text-link"
          href="https://www.youtube.com/t/terms"
          target="_blank"
          rel="noreferrer"
        >
          YouTube Terms of Service
        </a>
        <a
          className="text-link"
          href="https://policies.google.com/privacy"
          target="_blank"
          rel="noreferrer"
        >
          Google Privacy Policy
        </a>
      </p>
      <label className="online-consent">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => {
            setConsent(event.currentTarget.checked);
            if (!event.currentTarget.checked) {
              request.current?.abort();
              request.current = null;
              setSelected(undefined);
              setResults([]);
              setQuery('');
              setKey('');
              setNotice('');
              setError('');
              setBusy(false);
            }
          }}
        />
        I agree to the privacy notice above and the YouTube Terms of Service.
      </label>
      {consent && (
        <>
          <form
            className="online-form stack"
            onSubmit={(event) => void submit(event)}
          >
            <label>
              Song, artist or YouTube link
              <input
                autoComplete="off"
                maxLength={256}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <label>
              YouTube Data API key (search by name)
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                maxLength={160}
                value={key}
                onChange={(event) => setKey(event.currentTarget.value)}
              />
            </label>
            <p className="muted">
              Use a browser key restricted to this website and the YouTube Data
              API. Pasted video links work without a key.
            </p>
            <div className="row-actions">
              <button type="submit" className="accent-button">
                Find on YouTube
              </button>
            </div>
          </form>
          {busy && <p role="status">Searching YouTube…</p>}
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          {selected && (
            <section
              ref={player}
              tabIndex={-1}
              className="stack"
              aria-label="YouTube playback"
            >
              <h3>{selected.title}</h3>
              <iframe
                className="youtube-player"
                title={'YouTube player for ' + selected.title}
                src={youtubeEmbedUrl(selected.id)}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
              <p className="muted">
                YouTube uses its own controls and data usage. Playback stops
                when you leave Search or hide this tab.
              </p>
              <div className="row-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelected(undefined)}
                >
                  Stop YouTube playback
                </button>
                <a
                  className="text-link"
                  href={'https://www.youtube.com/watch?v=' + selected.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  Watch on YouTube
                </a>
              </div>
            </section>
          )}
          {!!results.length && (
            <ul className="stack" aria-label="YouTube results">
              {results.map((video) => (
                <li key={video.id} className="online-variant">
                  <div className="wrap">
                    <strong>{video.title}</strong>
                    {video.channel && <p className="muted">{video.channel}</p>}
                  </div>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => play(video)}
                    aria-label={'Play on YouTube: ' + video.title}
                  >
                    Play on YouTube
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
