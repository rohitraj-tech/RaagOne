import { useState } from 'react';
import { cleanText } from './audio-metadata';
import {
  audioTypes,
  validateOnlineSource,
  type AudioType,
  type AudioVariant,
} from './online-source';
import type { Track } from '../player/model';

interface VariantInput {
  id: number;
  url: string;
  type: AudioType;
  bitrate: string;
}
const newVariant = (id: number): VariantInput => ({
  id,
  url: '',
  type: 'audio/mpeg',
  bitrate: '128',
});

export function OnlineSourceForm({
  add,
}: {
  add: (track: Track) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [variants, setVariants] = useState([newVariant(0)]);
  const [authorized, setAuthorized] = useState(false);
  const [offlineAllowed, setOfflineAllowed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  function edit(id: number, changes: Partial<VariantInput>) {
    setVariants((previous) =>
      previous.map((variant) =>
        variant.id === id ? { ...variant, ...changes } : variant,
      ),
    );
  }

  async function submit() {
    setSaving(true);
    setMessage('');
    try {
      const name = cleanText(title);
      if (!name) throw new Error('Enter an audio title.');
      const sources: AudioVariant[] = variants.map(
        ({ url, type, bitrate }) => ({
          url,
          type,
          bitrateKbps: Number(bitrate),
        }),
      );
      const online = validateOnlineSource(
        sources,
        authorized,
        window.location.origin,
      );
      await add({
        id: crypto.randomUUID(),
        title: name,
        online: { ...online, offlineAllowed },
        addedAt: Date.now(),
      });
      setError(false);
      setMessage('Online audio added to your library.');
      setTitle('');
      setVariants([newVariant(0)]);
      setAuthorized(false);
      setOfflineAllowed(false);
    } catch (issue) {
      setError(true);
      setMessage(
        issue instanceof Error
          ? issue.message
          : 'Online audio could not be saved.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="content-panel">
      <summary>Add online audio</summary>
      <form
        className="stack online-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p>
          Use direct audio-only links provided by a host that permits
          cross-origin playback. PulseLite requests the selected variant when
          you press Play. Use public links without secrets, including in the
          path. The audio host can see your IP address.
        </p>
        <label>
          Online audio title
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
          />
        </label>
        {variants.map((variant, index) => (
          <fieldset key={variant.id} className="online-variant">
            <legend>Variant {index + 1}</legend>
            <label>
              Audio URL
              <input
                type="url"
                autoComplete="off"
                required
                maxLength={2048}
                value={variant.url}
                onChange={(event) =>
                  edit(variant.id, { url: event.currentTarget.value })
                }
              />
            </label>
            <label>
              Audio format
              <select
                value={variant.type}
                onChange={(event) =>
                  edit(variant.id, {
                    type: event.currentTarget.value as AudioType,
                  })
                }
              >
                {Object.entries(audioTypes).map(([type, name]) => (
                  <option key={type} value={type}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bitrate (kbps)
              <input
                type="number"
                required
                min={8}
                max={10000}
                step={1}
                value={variant.bitrate}
                onChange={(event) =>
                  edit(variant.id, { bitrate: event.currentTarget.value })
                }
              />
            </label>
            {variants.length > 1 && (
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  setVariants((previous) =>
                    previous.filter(({ id }) => id !== variant.id),
                  )
                }
              >
                Remove variant {index + 1}
              </button>
            )}
          </fieldset>
        ))}
        <button
          className="secondary-button"
          type="button"
          disabled={variants.length >= 8}
          onClick={() =>
            setVariants((previous) => [
              ...previous,
              newVariant((previous.at(-1)?.id ?? 0) + 1),
            ])
          }
        >
          Add bitrate variant
        </button>
        <label className="online-consent">
          <input
            type="checkbox"
            required
            checked={authorized}
            onChange={(event) => setAuthorized(event.currentTarget.checked)}
          />
          I have permission to play these audio-only files. Each variant is the
          same track.
        </label>
        <label className="online-consent">
          <input
            type="checkbox"
            checked={offlineAllowed}
            onChange={(event) => setOfflineAllowed(event.currentTarget.checked)}
          />
          I also have permission to save offline copies of these audio files.
        </label>
        <div>
          <button className="accent-button" type="submit" disabled={saving}>
            Save online audio
          </button>
        </div>
        {message && <p role={error ? 'alert' : 'status'}>{message}</p>}
      </form>
    </details>
  );
}
