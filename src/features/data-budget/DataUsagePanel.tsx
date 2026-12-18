import { Icon } from '../../shared/components/Icon';

export function DataUsagePanel({
  budgetMb,
  hasOnlineSources,
}: {
  budgetMb: number;
  hasOnlineSources: boolean;
}) {
  return (
    <section className="utility-card">
      <div className="utility-heading">
        <span className="utility-icon">
          <Icon name="pulse" size={20} />
        </span>
        <h2>Data usage</h2>
      </div>
      <div className="metric">
        <strong>{hasOnlineSources ? '—' : '0 MB'}</strong>
        <span>/ {budgetMb.toLocaleString()} MB budget</span>
      </div>
      {!hasOnlineSources && (
        <progress
          aria-label="Audio transfer against budget"
          max={budgetMb}
          value={0}
        />
      )}
      <p>
        {hasOnlineSources
          ? 'Exact online transfer totals are unavailable.'
          : 'Local playback uses no internet data for audio.'}
      </p>
      <a className="text-link" href="#settings">
        Manage budget <Icon name="arrow" size={16} />
      </a>
    </section>
  );
}
