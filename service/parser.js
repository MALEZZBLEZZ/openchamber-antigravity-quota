const FIVE_HOUR_SECONDS = 5 * 60 * 60;
const WEEKLY_SECONDS = 7 * 24 * 60 * 60;

const WINDOW_META = {
  '5h': { key: '5h', windowSeconds: FIVE_HOUR_SECONDS },
  weekly: { key: '7d', windowSeconds: WEEKLY_SECONDS },
};

const clampPercent = (value) => {
  const rounded = Math.round(value * 10) / 10;
  if (rounded < 0) return 0;
  if (rounded > 100) return 100;
  return rounded;
};

export const parseResetTimeMs = (value) => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.trunc(ms);
};

export const mapWindowKey = (bucket) => {
  const rawWindow = typeof bucket?.window === 'string' ? bucket.window.trim().toLowerCase() : '';
  if (Object.hasOwn(WINDOW_META, rawWindow)) {
    return WINDOW_META[rawWindow];
  }
  const id = typeof bucket?.id === 'string' ? bucket.id.trim().toLowerCase() : '';
  if (id.endsWith('-5h') || id.includes('5h')) {
    return WINDOW_META['5h'];
  }
  if (id.endsWith('-weekly') || id.includes('weekly') || id.includes('7d')) {
    return WINDOW_META.weekly;
  }
  if (rawWindow) {
    return { key: rawWindow.slice(0, 64), windowSeconds: null };
  }
  if (id) {
    return { key: id.slice(0, 64), windowSeconds: null };
  }
  return null;
};

const shouldReplaceSummaryWindow = (current, candidate) => {
  if (!current) return true;
  const currentUsed = current.usedPercent ?? -1;
  const candidateUsed = candidate.usedPercent ?? -1;
  if (candidateUsed !== currentUsed) {
    return candidateUsed > currentUsed;
  }
  if (candidate.resetAt !== null && (current.resetAt === null || candidate.resetAt < current.resetAt)) {
    return true;
  }
  return false;
};

export const parseAgyUsagePayload = (rawPayload) => {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return {
      ok: false,
      configured: true,
      error: 'Unexpected response from agy usage',
      usage: null,
    };
  }

  if (typeof rawPayload.status === 'string' && rawPayload.status !== 'SUCCESS') {
    const detail = typeof rawPayload.error === 'string' && rawPayload.error.trim()
      ? rawPayload.error.trim()
      : `agy usage returned status ${rawPayload.status}`;
    return {
      ok: false,
      configured: true,
      error: detail,
      usage: null,
    };
  }

  const groups = rawPayload?.command?.data?.groups;
  if (!Array.isArray(groups) || groups.length === 0) {
    return {
      ok: false,
      configured: true,
      error: 'No quota groups returned by agy usage',
      usage: null,
    };
  }

  const summaryWindows = {};
  const models = {};

  for (const group of groups) {
    if (!group || typeof group !== 'object') continue;
    const groupName = typeof group.name === 'string' ? group.name.trim() : '';
    const buckets = Array.isArray(group.buckets) ? group.buckets : [];
    const groupWindows = {};

    for (const bucket of buckets) {
      if (!bucket || typeof bucket !== 'object') continue;
      const meta = mapWindowKey(bucket);
      if (!meta) continue;

      const remainingFraction = Number(bucket.remaining_fraction);
      if (!Number.isFinite(remainingFraction)) continue;

      const usedPercent = clampPercent((1 - remainingFraction) * 100);
      const resetAt = parseResetTimeMs(bucket.reset_time);

      const windowEntry = {
        usedPercent,
        windowSeconds: meta.windowSeconds,
        resetAt,
      };

      groupWindows[meta.key] = windowEntry;

      if (shouldReplaceSummaryWindow(summaryWindows[meta.key], windowEntry)) {
        summaryWindows[meta.key] = { ...windowEntry };
      }
    }

    if (groupName && Object.keys(groupWindows).length > 0) {
      models[groupName] = { windows: groupWindows };
    }
  }

  if (Object.keys(summaryWindows).length === 0) {
    return {
      ok: false,
      configured: true,
      error: 'No valid quota buckets returned by agy usage',
      usage: null,
    };
  }

  const usage = Object.keys(models).length > 0
    ? { windows: summaryWindows, models }
    : { windows: summaryWindows };

  return {
    ok: true,
    configured: true,
    planLabel: 'Antigravity',
    usage,
  };
};
