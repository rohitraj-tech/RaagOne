import { useState } from 'react';
import { Icon } from '../../shared/components/Icon';
import { presets, type QualityPreset } from '../audio-sources/online-source';
import type { PassportSettings } from '../data-budget/budget';

export function SettingsView({
  budgetMb,
  budgetPeriod = 'session',
  warningPercent = 100,
  listeningMinutes,
  allowQualityAdjustment,
  save,
  qualityPreset,
  saveQuality,
}: PassportSettings & {
  save: (
    settings: Pick<
      PassportSettings,
      | 'budgetMb'
      | 'listeningMinutes'
      | 'allowQualityAdjustment'
      | 'budgetPeriod'
      | 'warningPercent'
    >,
  ) => Promise<boolean>;
  saveQuality: (preset: QualityPreset) => Promise<boolean>;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <section className="content-panel stack">
      <div className="utility-heading">
        <span className="utility-icon">
          <Icon name="pulse" />
        </span>
        <h2>Data Passport settings</h2>
      </div>
      <p>
        Plan a listening session using an estimated data budget. Local and saved
        audio use no network data.
      </p>
      <form
        key={[
          budgetMb,
          listeningMinutes,
          allowQualityAdjustment,
          budgetPeriod,
          warningPercent,
        ].join('-')}
        className="online-form stack"
        onChange={() => setSaved(false)}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const budget = Number(data.get('budget'));
          const period = data.get('period');
          const threshold = Number(data.get('threshold'));
          if (
            (period !== 'daily' &&
              period !== 'monthly' &&
              period !== 'session') ||
            !Number.isInteger(threshold) ||
            threshold < 1 ||
            threshold > 100
          )
            return;
          const minutes = Number(data.get('minutes'));
          if (
            !Number.isInteger(budget) ||
            budget < 0 ||
            budget > 100000 ||
            !Number.isInteger(minutes) ||
            minutes < 1 ||
            minutes > 1440
          )
            return;
          void save({
            budgetMb: budget,
            budgetPeriod: period,
            warningPercent: threshold,
            listeningMinutes: minutes,
            allowQualityAdjustment: data.has('adjust'),
          }).then(setSaved);
        }}
      >
        <label>
          Budget (MB)
          <input
            name="budget"
            required
            type="number"
            min={0}
            max={100000}
            step={1}
            defaultValue={budgetMb}
          />
        </label>
        <label>
          Desired listening duration (minutes)
          <input
            name="minutes"
            required
            type="number"
            min={1}
            max={1440}
            step={1}
            defaultValue={listeningMinutes}
          />
        </label>
        <label>
          Budget period
          <select name="period" defaultValue={budgetPeriod}>
            <option value="session">This tab session</option>
            <option value="daily">Daily across tabs</option>
            <option value="monthly">Monthly across tabs</option>
          </select>
        </label>
        <label>
          Warn at (% of budget)
          <input
            name="threshold"
            type="number"
            min={1}
            max={100}
            step={1}
            required
            defaultValue={warningPercent}
          />
        </label>
        <label className="online-consent">
          <input
            name="adjust"
            type="checkbox"
            defaultChecked={allowQualityAdjustment}
          />
          Allow Data Passport to lower the bitrate
        </label>
        <button type="submit" className="accent-button justify-self-start">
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
        Quality is chosen before online playback. Data Passport estimates usage,
        and your carrier may report a different total.
      </p>
    </section>
  );
}
