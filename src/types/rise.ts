export type WorkflowStage = 'tasks' | 'ongoing' | 'pending' | 'completed';

export type TaskPriority = 'normal' | 'high';

export type LayoutMode = 'auto' | 'manual';

export type ThemeMode = 'light' | 'dark';

export interface RiseTask {
  id: string;
  ownerId: string;
  title: string;
  notes: string;
  stage: WorkflowStage;
  priority: TaskPriority;
  archived: boolean;
  order: number;
  startedAtMs: number;
  pendingAtMs: number;
  completedAtMs: number;
  archivedAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LayoutPreferences {
  layoutMode: LayoutMode;
  windowWidth: number;
  windowHeight: number;
  manualTasksRatio: number;
  manualMiddleRatio: number;
  manualOngoingSubRatio: number;
  theme: ThemeMode;
  showArchived: boolean;
}

export interface LayoutMetrics {
  availableBodyHeight: number;
  tasksHeight: number;
  middleHeight: number;
  completedHeight: number;
  ongoingHeight: number;
  pendingHeight: number;
  tasksRatio: number;
  middleRatio: number;
  completedRatio: number;
  ongoingSubRatio: number;
}

export interface StageCounts {
  tasks: number;
  ongoing: number;
  pending: number;
  completed: number;
}

export interface MeasuredContentHeights {
  tasks: number;
  ongoing: number;
  pending: number;
  completed: number;
}

export const DEFAULT_PREFERENCES: LayoutPreferences = {
  layoutMode: 'auto',
  windowWidth: 448,
  windowHeight: 740,
  manualTasksRatio: 0.34,
  manualMiddleRatio: 0.42,
  manualOngoingSubRatio: 0.5,
  theme: 'light',
  showArchived: false,
};
