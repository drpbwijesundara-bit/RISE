import type {
  LayoutMetrics,
  LayoutPreferences,
  MeasuredContentHeights,
  StageCounts,
} from '../types/rise';

export const WINDOW_HEADER_HEIGHT = 54;
export const CONTAINER_GAP_TOTAL = 24; // Two 12px interactive slot dividers

export const TASKS_MIN_HEIGHT = 128;
export const COMPLETED_MIN_HEIGHT = 88;
export const MIDDLE_CHROME_HEIGHT = 40; // Unified Active Workflow grip bar (30px) + sub-divider (10px)
export const ONGOING_MIN_HEIGHT = 78;
export const PENDING_MIN_HEIGHT = 78;
export const MIDDLE_MIN_HEIGHT = MIDDLE_CHROME_HEIGHT + ONGOING_MIN_HEIGHT + PENDING_MIN_HEIGHT;

const ITEM_ROW_HEIGHT = 48;
const TASKS_BASE_CHROME = 88; // Pinned header + quick-add bar
const SUBSECTION_BASE_CHROME = 36;
const COMPLETED_BASE_CHROME = 42;
const HYSTERESIS_THRESHOLD_PX = 7;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function allocateWithBounds(
  totalBudget: number,
  desired: number[],
  mins: number[],
  maxs: number[],
  slackWeights: number[]
): number[] {
  const n = desired.length;
  const result = mins.slice();
  const minSum = mins.reduce((a, b) => a + b, 0);

  if (totalBudget <= minSum) {
    const scale = totalBudget / Math.max(1, minSum);
    return mins.map((m) => Math.max(40, Math.floor(m * scale)));
  }

  let remaining = totalBudget - minSum;
  const clampedDesired = desired.map((d, i) => clamp(d, mins[i], maxs[i]));
  const desiredExtra = clampedDesired.map((d, i) => Math.max(0, d - mins[i]));
  const totalDesiredExtra = desiredExtra.reduce((a, b) => a + b, 0);

  if (totalDesiredExtra >= remaining && totalDesiredExtra > 0) {
    for (let i = 0; i < n; i++) {
      const share = (desiredExtra[i] / totalDesiredExtra) * remaining;
      result[i] += share;
    }
  } else {
    for (let i = 0; i < n; i++) {
      result[i] = clampedDesired[i];
    }
    remaining = totalBudget - result.reduce((a, b) => a + b, 0);
    if (remaining > 0) {
      const totalWeight = slackWeights.reduce((a, b) => a + b, 0) || 1;
      for (let i = 0; i < n; i++) {
        const capRoom = Math.max(0, maxs[i] - result[i]);
        const add = Math.min(capRoom, (slackWeights[i] / totalWeight) * remaining);
        result[i] += add;
      }
      // Distribute any leftover capacity if one container hit maxs[i]
      const leftover = totalBudget - result.reduce((a, b) => a + b, 0);
      if (leftover > 0.5) {
        for (let i = 0; i < n; i++) {
          const room = Math.max(0, maxs[i] - result[i]);
          if (room > 0) {
            const extra = Math.min(room, leftover);
            result[i] += extra;
            break;
          }
        }
      }
    }
  }

  const rounded = result.map((v) => Math.round(v));
  const diff = Math.round(totalBudget) - rounded.reduce((a, b) => a + b, 0);
  if (diff !== 0) {
    rounded[1] = Math.max(mins[1], rounded[1] + diff);
  }
  return rounded;
}

/**
 * Computes physical vertical repositioning of the Active Workflow middle slot
 * when dragged up or down between Tasks (top) and Completed (bottom).
 */
export function computeMovedMiddleRatios(
  dy: number,
  startTasksH: number,
  startMiddleH: number,
  startCompletedH: number,
  availableBodyHeight: number
): { manualTasksRatio: number; manualMiddleRatio: number } {
  const minTasks = Math.max(TASKS_MIN_HEIGHT, Math.round(availableBodyHeight * 0.15));
  const minCompleted = Math.max(COMPLETED_MIN_HEIGHT, Math.round(availableBodyHeight * 0.15));
  const minMiddle = Math.max(MIDDLE_MIN_HEIGHT, Math.round(availableBodyHeight * 0.15));

  // Preserve middle container height as it moves vertically, clamped within Tasks/Completed bounds
  const clampedMiddleH = clamp(
    startMiddleH,
    minMiddle,
    Math.min(Math.round(availableBodyHeight * 0.7), availableBodyHeight - minTasks - minCompleted)
  );
  const maxTasks = availableBodyHeight - clampedMiddleH - minCompleted;
  const nextTasksH = clamp(startTasksH + dy, minTasks, maxTasks);

  let tasksRatio = nextTasksH / availableBodyHeight;
  let middleRatio = clampedMiddleH / availableBodyHeight;

  // Enforce Firestore & blueprint invariants (0.15..0.75, sum <= 0.85)
  tasksRatio = clamp(tasksRatio, 0.15, 0.75);
  middleRatio = clamp(middleRatio, 0.15, 0.75);
  if (tasksRatio + middleRatio > 0.85) {
    tasksRatio = clamp(0.85 - middleRatio, 0.15, 0.75);
  }

  return {
    manualTasksRatio: Number(tasksRatio.toFixed(4)),
    manualMiddleRatio: Number(middleRatio.toFixed(4)),
  };
}

export function computeLayoutMetrics(
  windowBodyBudget: number,
  counts: StageCounts,
  prefs: LayoutPreferences,
  measured?: MeasuredContentHeights,
  previous?: { metrics: LayoutMetrics; counts: StageCounts } | null
): LayoutMetrics {
  const availableBodyHeight = Math.max(
    TASKS_MIN_HEIGHT + MIDDLE_MIN_HEIGHT + COMPLETED_MIN_HEIGHT,
    Math.round(windowBodyBudget - WINDOW_HEADER_HEIGHT - CONTAINER_GAP_TOTAL)
  );

  let tasksHeight: number;
  let middleHeight: number;
  let completedHeight: number;
  let ongoingHeight: number;
  let pendingHeight: number;

  if (prefs.layoutMode === 'manual') {
    const minTasksRatio = Math.max(0.15, TASKS_MIN_HEIGHT / availableBodyHeight);
    const minMiddleRatio = Math.max(0.15, MIDDLE_MIN_HEIGHT / availableBodyHeight);
    const minCompletedRatio = Math.max(0.15, COMPLETED_MIN_HEIGHT / availableBodyHeight);

    const tRatio = clamp(
      prefs.manualTasksRatio,
      minTasksRatio,
      1 - minMiddleRatio - minCompletedRatio
    );
    const mRatio = clamp(
      prefs.manualMiddleRatio,
      minMiddleRatio,
      1 - tRatio - minCompletedRatio
    );

    tasksHeight = Math.round(availableBodyHeight * tRatio);
    middleHeight = Math.round(availableBodyHeight * mRatio);
    completedHeight = Math.max(
      COMPLETED_MIN_HEIGHT,
      availableBodyHeight - tasksHeight - middleHeight
    );

    const middleInner = Math.max(
      ONGOING_MIN_HEIGHT + PENDING_MIN_HEIGHT,
      middleHeight - MIDDLE_CHROME_HEIGHT
    );
    const minSubRatio = ONGOING_MIN_HEIGHT / middleInner;
    const maxSubRatio = 1 - PENDING_MIN_HEIGHT / middleInner;
    const subRatio = clamp(prefs.manualOngoingSubRatio, minSubRatio, maxSubRatio);
    ongoingHeight = Math.round(middleInner * subRatio);
    pendingHeight = middleInner - ongoingHeight;
  } else {
    // Intelligent Adaptive Auto Mode:
    // Blend actual measured content height with item count heuristics.
    const measureOrEstimate = (
      count: number,
      minItems: number,
      measuredListH: number | undefined,
      chromeH: number,
      pad: number
    ) => {
      const countEstimate = Math.max(minItems, count) * ITEM_ROW_HEIGHT;
      const contentH =
        measuredListH && measuredListH > 0 && count > 0
          ? measuredListH * 0.65 + countEstimate * 0.35
          : countEstimate;
      return chromeH + contentH + pad;
    };

    const tasksDemand = measureOrEstimate(
      counts.tasks,
      counts.tasks === 0 && counts.completed === 0 ? 1.4 : 1.15,
      measured?.tasks,
      TASKS_BASE_CHROME,
      10
    );

    const ongoingDemand = measureOrEstimate(
      counts.ongoing,
      1.1,
      measured?.ongoing,
      SUBSECTION_BASE_CHROME,
      8
    );

    const pendingDemand = measureOrEstimate(
      counts.pending,
      1.1,
      measured?.pending,
      SUBSECTION_BASE_CHROME,
      8
    );

    const middleDemand = MIDDLE_CHROME_HEIGHT + ongoingDemand + pendingDemand;

    const completedDemand = measureOrEstimate(
      counts.completed,
      counts.completed === 0 ? 0.8 : 1.0,
      measured?.completed,
      COMPLETED_BASE_CHROME,
      10
    );

    // Relative workload asymmetry pushes the middle slot toward the lighter side:
    // - Tasks >> Completed => Tasks gets higher slack & max, pushing Active Workflow downward
    // - Completed >> Tasks => Completed gets higher slack & max, pushing Active Workflow upward
    // - Both empty/few => Active Workflow receives generous focus space
    const workloadDiff = counts.tasks - counts.completed;
    const isVeryFewBoth = counts.tasks <= 2 && counts.completed <= 2;

    let tasksSlackWeight = 0.38;
    let middleSlackWeight = 0.42;
    let completedSlackWeight = 0.2;

    if (isVeryFewBoth) {
      tasksSlackWeight = 0.36;
      middleSlackWeight = 0.48;
      completedSlackWeight = 0.16;
    } else if (workloadDiff >= 2) {
      // Scenario A: Tasks has substantially more items -> move middle downward
      const shift = Math.min(0.2, workloadDiff * 0.04);
      tasksSlackWeight = 0.44 + shift;
      middleSlackWeight = 0.4 - shift * 0.3;
      completedSlackWeight = Math.max(0.1, 0.16 - shift * 0.7);
    } else if (workloadDiff <= -2) {
      // Scenario B: Completed has substantially more items -> move middle upward
      const shift = Math.min(0.22, Math.abs(workloadDiff) * 0.04);
      completedSlackWeight = 0.28 + shift;
      middleSlackWeight = 0.4 - shift * 0.25;
      tasksSlackWeight = Math.max(0.16, 0.32 - shift * 0.75);
    } else {
      // Scenario C: Balanced counts -> stable centered middle slot
      tasksSlackWeight = 0.36;
      middleSlackWeight = 0.4;
      completedSlackWeight = 0.24;
    }

    const maxTasks = Math.round(availableBodyHeight * (workloadDiff >= 2 ? 0.62 : 0.54));
    const maxMiddle = Math.round(availableBodyHeight * 0.64);
    const maxCompleted = Math.round(availableBodyHeight * (workloadDiff <= -2 ? 0.54 : 0.44));

    const [tH, mH, cH] = allocateWithBounds(
      availableBodyHeight,
      [tasksDemand, middleDemand, completedDemand],
      [TASKS_MIN_HEIGHT, MIDDLE_MIN_HEIGHT, COMPLETED_MIN_HEIGHT],
      [maxTasks, maxMiddle, maxCompleted],
      [tasksSlackWeight, middleSlackWeight, completedSlackWeight]
    );

    tasksHeight = tH;
    middleHeight = mH;
    completedHeight = cH;

    // Hysteresis guard: if viewport and item counts are unchanged and delta is tiny (< threshold),
    // retain previous allocation to eliminate micro-oscillation from ResizeObserver noise.
    if (
      previous &&
      previous.metrics.availableBodyHeight === availableBodyHeight &&
      previous.counts.tasks === counts.tasks &&
      previous.counts.ongoing === counts.ongoing &&
      previous.counts.pending === counts.pending &&
      previous.counts.completed === counts.completed
    ) {
      const maxDelta = Math.max(
        Math.abs(tasksHeight - previous.metrics.tasksHeight),
        Math.abs(middleHeight - previous.metrics.middleHeight),
        Math.abs(completedHeight - previous.metrics.completedHeight)
      );
      if (maxDelta < HYSTERESIS_THRESHOLD_PX) {
        tasksHeight = previous.metrics.tasksHeight;
        middleHeight = previous.metrics.middleHeight;
        completedHeight = previous.metrics.completedHeight;
      }
    }

    const middleInner = Math.max(
      ONGOING_MIN_HEIGHT + PENDING_MIN_HEIGHT,
      middleHeight - MIDDLE_CHROME_HEIGHT
    );

    const [oH, pH] = allocateWithBounds(
      middleInner,
      [ongoingDemand, pendingDemand],
      [ONGOING_MIN_HEIGHT, PENDING_MIN_HEIGHT],
      [middleInner - PENDING_MIN_HEIGHT, middleInner - ONGOING_MIN_HEIGHT],
      [
        counts.ongoing >= counts.pending ? 0.54 : 0.46,
        counts.pending > counts.ongoing ? 0.54 : 0.46,
      ]
    );

    ongoingHeight = oH;
    pendingHeight = pH;

    if (
      previous &&
      previous.metrics.middleHeight === middleHeight &&
      previous.counts.ongoing === counts.ongoing &&
      previous.counts.pending === counts.pending
    ) {
      if (Math.abs(ongoingHeight - previous.metrics.ongoingHeight) < HYSTERESIS_THRESHOLD_PX) {
        ongoingHeight = previous.metrics.ongoingHeight;
        pendingHeight = middleInner - ongoingHeight;
      }
    }
  }

  return {
    availableBodyHeight,
    tasksHeight,
    middleHeight,
    completedHeight,
    ongoingHeight,
    pendingHeight,
    tasksRatio: tasksHeight / availableBodyHeight,
    middleRatio: middleHeight / availableBodyHeight,
    completedRatio: completedHeight / availableBodyHeight,
    ongoingSubRatio: ongoingHeight / Math.max(1, ongoingHeight + pendingHeight),
  };
}
