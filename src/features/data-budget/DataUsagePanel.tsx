import { useMemo, useSyncExternalStore } from 'react';
import { networkHints } from '../audio-sources/online-source';
import type { OfflineCache } from '../offline-storage/offline-cache';
import type { AudioController } from '../player/audio-controller';
import { Icon } from '../../shared/components/Icon';
import {
  affordableVariants,
  bytesPerMb,
  estimateBytes,
  listeningSeconds,
  planningSeconds,
  remainingBudget,
  remainingGoal,
} from './budget';
import type { DataPassport } from './data-passport';

function formatData(bytes: number): string {
  const value = Math.max(0, bytes) / bytesPerMb;
  if (value > 0 && value < 0.001) return '<0.001 MB';
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 3 })} MB`;
}

function formatMinutes(seconds: number): string {
  if (seconds > 0 && seconds < 6) return '<0.1 min';
  return `${(seconds / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} min`;
}

export function DataUsagePanel({
  passport,
  offline,
  controller,
}: {
  passport: DataPassport;
  offline: OfflineCache;
  controller: AudioController;
}) {
  const { settings, ledger, reservedBytes, resetAt, syncFailed } =
    useSyncExternalStore(passport.subscribe, passport.getSnapshot);
  const order = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().order,
  );
  const current = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().currentId,
  );
  const saved = useSyncExternalStore(
    offline.subscribe,
    () => offline.getSnapshot().savedIds,
  );
  const activeBitrate = useSyncExternalStore(controller.subscribe, () => {
    const state = controller.getSnapshot();
    return state.playRequested ? state.bitrateKbps : null;
  });
  const tracks = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot().queue,
  );
  const compatible = useMemo(() => {
    const upcoming = new Map(tracks.map((track) => [track.id, track]));
    const queuedOnline = order
      .slice(Math.max(0, current === null ? 0 : order.indexOf(current)))
      .find((id) => upcoming.get(id)?.online && !saved.has(id));
    const variants = queuedOnline
      ? (upcoming.get(queuedOnline)?.online?.variants ?? [])
      : [];
    return variants.filter(({ type }) => Boolean(passport.canPlay(type)));
  }, [tracks, order, current, saved, passport]);
  const preferred = passport.choosePreferred(
    compatible,
    networkHints(navigator),
  );
  const budget = remainingBudget(settings, ledger);
  const horizon = planningSeconds(settings, ledger);
  const affordable = affordableVariants(
    compatible,
    budget - reservedBytes,
    horizon,
  );
  const projected =
    settings.allowQualityAdjustment && preferred
      ? (affordable.find(
          ({ bitrateKbps }) => bitrateKbps <= preferred.bitrateKbps,
        ) ?? preferred)
      : preferred;
  const projectedBitrate = activeBitrate ?? projected?.bitrateKbps;

  return (
    <section className="utility-card">
      <div className="utility-heading">
        <span className="utility-icon">
          <Icon name="pulse" size={20} />
        </span>
        <h2>Data Passport</h2>
      </div>
      <div className="metric">
        <strong>{formatData(budget)}</strong>
        <span>/ {settings.budgetMb.toLocaleString()} MB budget</span>
      </div>
      <p>
        Estimated remaining {settings.budgetPeriod} budget
        {budget < 0 ? ` · ${formatData(-budget)} over budget` : ''}
      </p>
      {resetAt !== null && (
        <p>
          Shared across tabs. Resets {new Date(resetAt).toLocaleString()} (local
          time).
        </p>
      )}
      {syncFailed && (
        <p role="alert">
          Shared usage could not be verified. Check storage before going online.
        </p>
      )}
      <dl className="grid gap-1 text-sm">
        <div>
          <dt>Estimated streaming</dt>
          <dd>{formatData(ledger.estimatedBytes)}</dd>
        </div>
        <div>
          <dt>Measured download payload</dt>
          <dd>{formatData(ledger.measuredBytes)}</dd>
        </div>
        <div>
          <dt>Network transfer total</dt>
          <dd>{ledger.networkUnknown ? 'Unknown' : 'No online activity'}</dd>
        </div>
        <div>
          <dt>Remaining listening goal</dt>
          <dd>{formatMinutes(remainingGoal(settings, ledger))}</dd>
        </div>
        {!!reservedBytes && (
          <div>
            <dt>Pending download reservation</dt>
            <dd>{formatData(reservedBytes)}</dd>
          </div>
        )}
        {projectedBitrate !== undefined && (
          <>
            <div>
              <dt>Estimated online consumption for {formatMinutes(horizon)}</dt>
              <dd>
                {formatData(estimateBytes(projectedBitrate, horizon))} at{' '}
                {projectedBitrate} kbps
              </dd>
            </div>
            <div>
              <dt>Estimated online time remaining</dt>
              <dd>
                {formatMinutes(
                  listeningSeconds(budget - reservedBytes, projectedBitrate),
                )}
              </dd>
            </div>
            <div>
              <dt>Affordable quality for that duration</dt>
              <dd>
                {affordable.length
                  ? `${[...new Set(affordable.map(({ bitrateKbps }) => bitrateKbps))].join(', ')} kbps`
                  : 'No affordable variant'}
              </dd>
            </div>
          </>
        )}
      </dl>
      <p>
        Local and saved audio use no network data. Browser buffering and network
        overhead can differ from the estimate. Your carrier’s total is unknown.
      </p>
      <a className="text-link" href="#settings">
        Manage Data Passport <Icon name="arrow" size={16} />
      </a>
    </section>
  );
}

export function BudgetWarning({
  passport,
  cancel,
}: {
  passport: DataPassport;
  cancel: (kind: 'stream' | 'download') => void;
}) {
  const { warning, settings, ledger, reservedBytes } = useSyncExternalStore(
    passport.subscribe,
    passport.getSnapshot,
  );
  if (!warning) return null;
  return (
    <section
      aria-label="Data Passport warning"
      className="content-panel stack mb-4"
    >
      <h2>
        {warning.kind === 'stream'
          ? 'Review online playback'
          : 'Review offline download'}
      </h2>
      <p role="alert">
        {warning.bytes === undefined ? (
          <>
            The download size for {warning.title} is unknown. Continue only if
            you accept the data cost. The transfer must provide a verifiable
            size to be saved.
          </>
        ) : (
          <>
            {warning.title} may exceed your{' '}
            {(settings.warningPercent ?? 100) < 100
              ? 'warning threshold'
              : 'estimated budget'}
            . {formatData(warning.bytes)}{' '}
            {warning.kind === 'stream'
              ? 'estimated for your listening plan'
              : 'reported file size'}
            , {formatData(remainingBudget(settings, ledger) - reservedBytes)}{' '}
            available.
          </>
        )}
      </p>
      <div className="row-actions">
        {warning.kind === 'stream' &&
          warning.lower.map((variant) => (
            <button
              type="button"
              className="secondary-button"
              key={variant.url}
              onClick={() => passport.respond(variant)}
            >
              Play at {variant.bitrateKbps} kbps
            </button>
          ))}
        {warning.kind === 'stream' && warning.lowerOverride && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              if (warning.lowerOverride)
                passport.respond(warning.lowerOverride);
            }}
          >
            Override at {warning.lowerOverride.bitrateKbps} kbps
          </button>
        )}
        <button
          type="button"
          className="accent-button"
          onClick={() => passport.respond('override')}
        >
          {warning.kind === 'stream' ? 'Play anyway' : 'Download anyway'}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={() => cancel(warning.kind)}
        >
          Cancel data request
        </button>
        <a
          className="text-link"
          href="#settings"
          onClick={() => cancel(warning.kind)}
        >
          Edit Data Passport
        </a>
      </div>
    </section>
  );
}
