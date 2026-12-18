import { useState } from 'react';
import { Icon } from '../../shared/components/Icon';
import { presets, type QualityPreset } from '../audio-sources/online-source';

export function SettingsView({
  budgetMb,
  save,
  qualityPreset,
  saveQuality,
}: {
  budgetMb: number;
  save: (budget: number) => Promise<boolean>;
  qualityPreset: QualityPreset;
  saveQuality: (preset: QualityPreset) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(String(budgetMb));
  const [saved, setSaved] = useState(false);

  return (
    <section className="content-panel stack">
      <div className="utility-heading">
        <span className="utility-icon">
          <Icon name="pulse" />
        </span>
        <h2>Listening data budget</h2>
      </div>
      <p>
        Your budget is stored on this device. Local audio uses no network data.
        Your browser does not report exact transfer totals for online playback.
      </p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const value = Number(draft);
          if (Number.isInteger(value) && value >= 1 && value <= 100000) {
            void save(value).then(setSaved);
          }
        }}
      >
        <label>
          Budget (MB)
          <input
            required
            type="number"
            min={1}
            max={100000}
            step={1}
            value={draft}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
              setSaved(false);
            }}
          />
        </label>
        <button type="submit" className="accent-button">
          Save budget
        </button>
      </form>
      {saved && <p role="status">Budget updated.</p>}
      <label className="online-quality">
        Online audio quality
        <select
          value={qualityPreset}
          onChange={(event) =>
            void saveQuality(event.currentTarget.value as QualityPreset)
          }
        >
          {Object.entries(presets).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p>
        Quality is chosen before online playback using the available variants.
      </p>
    </section>
  );
}
