import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ChevronsUpDown,
  Clock,
  CornerRightDown,
  Database,
  GripHorizontal,
  ListTodo,
  LogOut,
  Moon,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import {
  COMPLETED_MIN_HEIGHT,
  CONTAINER_GAP_TOTAL,
  computeLayoutMetrics,
  computeMovedMiddleRatios,
  MIDDLE_CHROME_HEIGHT,
  MIDDLE_MIN_HEIGHT,
  ONGOING_MIN_HEIGHT,
  PENDING_MIN_HEIGHT,
  TASKS_MIN_HEIGHT,
  WINDOW_HEADER_HEIGHT,
} from '../lib/layoutEngine';
import type {
  LayoutMetrics,
  LayoutPreferences,
  MeasuredContentHeights,
  RiseTask,
  StageCounts,
  TaskPriority,
  WorkflowStage,
} from '../types/rise';
import { ScrollableTaskList } from './ScrollableTaskList';

interface RiseStickyWindowProps {
  workspaceId: string | null;
  isCloudMode: boolean;
  databaseConfigured: boolean;
  syncing: boolean;
  authError: string | null;
  localDraftCount: number;
  groupedTasks: {
    tasks: RiseTask[];
    ongoing: RiseTask[];
    pending: RiseTask[];
    completed: RiseTask[];
    completedActiveCount: number;
    completedArchivedCount: number;
  };
  preferences: LayoutPreferences;
  onUpdatePreferences: (patch: Partial<LayoutPreferences>) => void;
  onAddTask: (title: string, priority: TaskPriority, notes?: string) => Promise<void>;
  onUpdateTaskContent: (
    taskId: string,
    patch: { title?: string; notes?: string; priority?: TaskPriority }
  ) => Promise<void>;
  onMoveTaskToStage: (taskId: string, stage: WorkflowStage) => Promise<void>;
  onToggleArchiveTask: (taskId: string, archived: boolean) => Promise<void>;
  onArchiveAllCompleted: () => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onImportLocalDrafts: () => Promise<void>;
  onLoadSampleWorkflow: () => Promise<void>;
  onConnectWorkspace: (
    workspaceId: string,
    passcode: string,
    mode: 'create' | 'signin'
  ) => Promise<boolean>;
  onDisconnectWorkspace: () => Promise<void>;
  onRefreshCloud: () => Promise<void>;
}

const WINDOW_PRESETS = [
  { label: 'Compact', width: 380, height: 640 },
  { label: 'Standard', width: 448, height: 740 },
  { label: 'Expanded', width: 520, height: 840 },
];

type DragKind = 'none' | 'upper' | 'lower' | 'middle-move' | 'middle-sub' | 'window';

export const RiseStickyWindow: React.FC<RiseStickyWindowProps> = ({
  workspaceId,
  isCloudMode,
  databaseConfigured,
  syncing,
  authError,
  localDraftCount,
  groupedTasks,
  preferences,
  onUpdatePreferences,
  onAddTask,
  onUpdateTaskContent,
  onMoveTaskToStage,
  onToggleArchiveTask,
  onArchiveAllCompleted,
  onDeleteTask,
  onImportLocalDrafts,
  onLoadSampleWorkflow,
  onConnectWorkspace,
  onDisconnectWorkspace,
  onRefreshCloud,
}) => {
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('normal');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<'signin' | 'create'>('signin');
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [activeDrag, setActiveDrag] = useState<DragKind>('none');

  const [measuredHeights, setMeasuredHeights] = useState<MeasuredContentHeights>({
    tasks: 0,
    ongoing: 0,
    pending: 0,
    completed: 0,
  });

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 860,
  }));

  const settingsRef = useRef<HTMLDivElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const prevLayoutRef = useRef<{ metrics: LayoutMetrics; counts: StageCounts } | null>(null);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const handleContentHeightChange = useCallback((stage: WorkflowStage, height: number) => {
    setMeasuredHeights((prev) => {
      if (Math.abs(prev[stage] - height) <= 2) return prev;
      return { ...prev, [stage]: height };
    });
  }, []);

  const effectiveWidth = Math.min(preferences.windowWidth, Math.max(320, viewport.width - 24));
  const effectiveHeight = Math.min(preferences.windowHeight, Math.max(500, viewport.height - 28));

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groupedTasks;
    const match = (t: RiseTask) =>
      t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q);
    return {
      ...groupedTasks,
      tasks: groupedTasks.tasks.filter(match),
      ongoing: groupedTasks.ongoing.filter(match),
      pending: groupedTasks.pending.filter(match),
      completed: groupedTasks.completed.filter(match),
    };
  }, [groupedTasks, searchQuery]);

  const BODY_PADDING_Y = 12;
  const searchBarHeight = searchOpen ? 40 : 0;

  const currentCounts: StageCounts = useMemo(
    () => ({
      tasks: groupedTasks.tasks.length,
      ongoing: groupedTasks.ongoing.length,
      pending: groupedTasks.pending.length,
      completed: groupedTasks.completed.length,
    }),
    [
      groupedTasks.tasks.length,
      groupedTasks.ongoing.length,
      groupedTasks.pending.length,
      groupedTasks.completed.length,
    ]
  );

  const metrics = useMemo(() => {
    const next = computeLayoutMetrics(
      effectiveHeight - BODY_PADDING_Y - searchBarHeight,
      currentCounts,
      preferences,
      measuredHeights,
      prevLayoutRef.current
    );
    prevLayoutRef.current = { metrics: next, counts: currentCounts };
    return next;
  }, [effectiveHeight, searchBarHeight, currentCounts, preferences, measuredHeights]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;
    setNewTaskTitle('');
    await onAddTask(trimmed, newTaskPriority);
    setNewTaskPriority('normal');
  };

  // Physical Drag Handler: Move entire Active Workflow middle slot vertically
  const startMoveActiveWorkflow = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    if (target.setPointerCapture) {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
    }

    setActiveDrag('middle-move');
    const startY = e.clientY;
    const startTasksH = metrics.tasksHeight;
    const startMiddleH = metrics.middleHeight;
    const startCompletedH = metrics.completedHeight;
    const bodyH = metrics.availableBodyHeight;
    const startSubRatio = metrics.ongoingSubRatio;

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      const moved = computeMovedMiddleRatios(
        dy,
        startTasksH,
        startMiddleH,
        startCompletedH,
        bodyH
      );
      onUpdatePreferences({
        layoutMode: 'manual',
        manualTasksRatio: moved.manualTasksRatio,
        manualMiddleRatio: moved.manualMiddleRatio,
        manualOngoingSubRatio: startSubRatio,
      });
    };

    const onUp = () => {
      setActiveDrag('none');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag Handler: Upper Divider (Tasks <-> Active Workflow)
  const startDragUpperDivider = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setActiveDrag('upper');
    const startY = e.clientY;
    const startTasksH = metrics.tasksHeight;
    const startMiddleH = metrics.middleHeight;
    const bodyH = metrics.availableBodyHeight;
    const startSubRatio = metrics.ongoingSubRatio;

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      const minTasks = Math.max(TASKS_MIN_HEIGHT, Math.round(bodyH * 0.15));
      const minMiddle = Math.max(MIDDLE_MIN_HEIGHT, Math.round(bodyH * 0.15));
      const maxTasks = bodyH - minMiddle - metrics.completedHeight;
      const nextTasksH = Math.max(minTasks, Math.min(maxTasks, startTasksH + dy));
      const actualDelta = nextTasksH - startTasksH;
      const nextMiddleH = Math.max(minMiddle, startMiddleH - actualDelta);

      onUpdatePreferences({
        layoutMode: 'manual',
        manualTasksRatio: nextTasksH / bodyH,
        manualMiddleRatio: nextMiddleH / bodyH,
        manualOngoingSubRatio: startSubRatio,
      });
    };

    const onUp = () => {
      setActiveDrag('none');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag Handler: Lower Divider (Active Workflow <-> Completed)
  const startDragLowerDivider = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setActiveDrag('lower');
    const startY = e.clientY;
    const startMiddleH = metrics.middleHeight;
    const startCompletedH = metrics.completedHeight;
    const bodyH = metrics.availableBodyHeight;
    const startSubRatio = metrics.ongoingSubRatio;

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      const minMiddle = Math.max(MIDDLE_MIN_HEIGHT, Math.round(bodyH * 0.15));
      const minCompleted = Math.max(COMPLETED_MIN_HEIGHT, Math.round(bodyH * 0.15));
      const maxMiddle = bodyH - metrics.tasksHeight - minCompleted;
      const nextMiddleH = Math.max(minMiddle, Math.min(maxMiddle, startMiddleH + dy));
      const actualDelta = nextMiddleH - startMiddleH;
      const nextCompletedH = Math.max(minCompleted, startCompletedH - actualDelta);
      const safeMiddleH = bodyH - metrics.tasksHeight - nextCompletedH;

      onUpdatePreferences({
        layoutMode: 'manual',
        manualTasksRatio: metrics.tasksHeight / bodyH,
        manualMiddleRatio: Math.max(minMiddle, safeMiddleH) / bodyH,
        manualOngoingSubRatio: startSubRatio,
      });
    };

    const onUp = () => {
      setActiveDrag('none');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag Handler: Internal Middle Sub-Divider (On Going <-> Pending Completion)
  const startDragMiddleSubDivider = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setActiveDrag('middle-sub');
    const startY = e.clientY;
    const startOngoingH = metrics.ongoingHeight;
    const middleInner = Math.max(
      ONGOING_MIN_HEIGHT + PENDING_MIN_HEIGHT,
      metrics.middleHeight - MIDDLE_CHROME_HEIGHT
    );

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      const nextOngoingH = Math.max(
        ONGOING_MIN_HEIGHT,
        Math.min(middleInner - PENDING_MIN_HEIGHT, startOngoingH + dy)
      );
      onUpdatePreferences({
        layoutMode: 'manual',
        manualTasksRatio: metrics.tasksRatio,
        manualMiddleRatio: metrics.middleRatio,
        manualOngoingSubRatio: nextOngoingH / middleInner,
      });
    };

    const onUp = () => {
      setActiveDrag('none');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Drag Handler: Bottom-Right Floating Window Resize Corner
  const startWindowResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setActiveDrag('window');
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = effectiveWidth;
    const startH = effectiveHeight;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * 2;
      const dy = (ev.clientY - startY) * 2;
      const nextW = Math.max(340, Math.min(720, Math.min(viewport.width - 24, startW + dx)));
      const nextH = Math.max(520, Math.min(1040, Math.min(viewport.height - 28, startH + dy)));
      onUpdatePreferences({
        windowWidth: Math.round(nextW),
        windowHeight: Math.round(nextH),
      });
    };

    const onUp = () => {
      setActiveDrag('none');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const activeInFlightCount = groupedTasks.ongoing.length + groupedTasks.pending.length;
  const totalOpenCount = groupedTasks.tasks.length + activeInFlightCount;
  const isDragging = activeDrag !== 'none';
  const transitionStyle = isDragging
    ? 'none'
    : 'height 340ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <section
      aria-label="RISE — Intelligent Focus Workspace"
      style={{
        width: `${effectiveWidth}px`,
        height: `${effectiveHeight}px`,
      }}
      className={`relative flex flex-col rounded-2xl bg-[#FFFFFF]/95 dark:bg-[#171E2B]/95 backdrop-blur-md border border-[#E5E8F0] dark:border-[#2B374A] shadow-[0_22px_56px_-16px_rgba(32,40,58,0.16),0_4px_14px_-4px_rgba(32,40,58,0.06)] dark:shadow-[0_26px_64px_-16px_rgba(0,0,0,0.72)] ${
        isDragging ? 'select-none' : ''
      }`}
    >
      {/* =================================================================== */}
      {/* COMPACT MAIN TOOLBAR                                                */}
      {/* =================================================================== */}
      <header
        style={{ height: `${WINDOW_HEADER_HEIGHT}px` }}
        className="shrink-0 flex items-center justify-between gap-2 px-3.5 sm:px-4 border-b border-[#E5E8F0] dark:border-[#2B374A] rounded-t-2xl bg-[#FFFFFF] dark:bg-[#171E2B]"
      >
        <div className="flex items-baseline gap-2 min-w-0">
          <h1 className="font-display text-[17px] font-bold tracking-tight text-[#20283A] dark:text-[#EDF1F8] whitespace-nowrap shrink-0">
            RISE
          </h1>
          <span
            title={`${totalOpenCount} open · ${groupedTasks.completedActiveCount} completed`}
            className="text-[11px] sm:text-[11.5px] text-[#788399] dark:text-[#929FB4] font-mono-tabular whitespace-nowrap shrink-0"
          >
            {effectiveWidth < 405
              ? `${totalOpenCount} / ${groupedTasks.completedActiveCount}`
              : `${totalOpenCount} open · ${groupedTasks.completedActiveCount} done`}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Auto / Manual Layout Mode Switch */}
          <div
            role="group"
            aria-label="Layout sizing mode"
            className="flex items-center p-0.5 rounded-lg bg-[#F4F5F9] dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A]"
          >
            <button
              type="button"
              onClick={() => onUpdatePreferences({ layoutMode: 'auto' })}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                preferences.layoutMode === 'auto'
                  ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#5145E5] dark:text-[#8B80FF] shadow-xs'
                  : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8]'
              }`}
            >
              Auto
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdatePreferences({
                  layoutMode: 'manual',
                  manualTasksRatio: metrics.tasksRatio,
                  manualMiddleRatio: metrics.middleRatio,
                  manualOngoingSubRatio: metrics.ongoingSubRatio,
                })
              }
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                preferences.layoutMode === 'manual'
                  ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#5145E5] dark:text-[#8B80FF] shadow-xs'
                  : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8]'
              }`}
            >
              Manual
            </button>
          </div>

          {/* Search Toggle */}
          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => {
                if (prev) setSearchQuery('');
                return !prev;
              });
            }}
            aria-label="Filter tasks"
            title="Search tasks"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
              searchOpen || searchQuery
                ? 'bg-[#F0EEFF] dark:bg-[#252746] text-[#5145E5] dark:text-[#8B80FF]'
                : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] hover:bg-[#F4F5F9] dark:hover:bg-[#1C2636]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Settings Popover */}
          <div className="relative shrink-0" ref={settingsRef}>
            <button
              type="button"
              onClick={() => {
                setSettingsOpen((prev) => !prev);
                setAccountOpen(false);
              }}
              aria-label="Window and layout preferences"
              title="Settings"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                settingsOpen
                  ? 'bg-[#F0EEFF] dark:bg-[#252746] text-[#5145E5] dark:text-[#8B80FF]'
                  : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] hover:bg-[#F4F5F9] dark:hover:bg-[#1C2636]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-[#FFFFFF] dark:bg-[#222D40] border border-[#E5E8F0] dark:border-[#2B374A] shadow-xl p-3.5 z-40 space-y-3.5 text-left">
                <div>
                  <div className="text-[11px] font-medium text-[#788399] dark:text-[#929FB4] mb-1.5">
                    Window size
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {WINDOW_PRESETS.map((preset) => {
                      const isActive =
                        Math.abs(preferences.windowWidth - preset.width) < 16 &&
                        Math.abs(preferences.windowHeight - preset.height) < 20;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            onUpdatePreferences({
                              windowWidth: preset.width,
                              windowHeight: preset.height,
                            })
                          }
                          className={`px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'border-[#C9C2FF] dark:border-[#8B80FF]/50 bg-[#F0EEFF] dark:bg-[#252746] text-[#5145E5] dark:text-[#8B80FF]'
                              : 'border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] hover:bg-[#F8F9FC] dark:hover:bg-[#1C2636]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#788399] dark:text-[#929FB4] font-mono-tabular">
                    {effectiveWidth} × {effectiveHeight} px · Drag corner
                  </p>
                </div>

                <div className="pt-2.5 border-t border-[#E5E8F0] dark:border-[#2B374A] flex items-center justify-between">
                  <span className="text-xs font-medium text-[#20283A] dark:text-[#EDF1F8]">
                    Appearance
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({
                        theme: preferences.theme === 'dark' ? 'light' : 'dark',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-[#E5E8F0] dark:border-[#2B374A] text-[#20283A] dark:text-[#EDF1F8] hover:bg-[#F8F9FC] dark:hover:bg-[#1C2636] transition-colors cursor-pointer"
                  >
                    {preferences.theme === 'dark' ? (
                      <>
                        <Sun className="w-3.5 h-3.5 text-[#D99A32]" />
                        <span>Light</span>
                      </>
                    ) : (
                      <>
                        <Moon className="w-3.5 h-3.5 text-[#5145E5]" />
                        <span>Dark</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="pt-2.5 border-t border-[#E5E8F0] dark:border-[#2B374A] flex flex-col gap-1.5">
                  {preferences.layoutMode === 'manual' && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdatePreferences({ layoutMode: 'auto' });
                        setSettingsOpen(false);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F0EEFF] dark:bg-[#252746] text-[#5145E5] dark:text-[#8B80FF] hover:bg-[#E4E0FF] dark:hover:bg-[#2E3156] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Return to Auto Layout</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void onLoadSampleWorkflow();
                      setSettingsOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] hover:bg-[#F8F9FC] dark:hover:bg-[#1C2636] transition-colors cursor-pointer text-center"
                  >
                    Load Sample Workflow Tasks
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Netlify Database Synchronization Trigger */}
          <div className="relative shrink-0" ref={accountRef}>
            {isCloudMode && workspaceId ? (
              <button
                type="button"
                onClick={() => {
                  setAccountOpen((prev) => !prev);
                  setSettingsOpen(false);
                }}
                title={`Netlify Database · ${workspaceId}`}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#F0EEFF] dark:bg-[#252746] border border-[#C9C2FF] dark:border-[#494680] text-[#5145E5] dark:text-[#8B80FF] text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{syncing ? 'Syncing' : 'Synced'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAccountOpen((prev) => !prev);
                  setSettingsOpen(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#5145E5] hover:bg-[#4338CA] dark:bg-[#7568F5] dark:hover:bg-[#8B80FF] text-white text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Database className="w-3 h-3" />
                <span>Sync</span>
              </button>
            )}

            {accountOpen && (
              <div className="absolute right-0 top-full mt-2 w-72 rounded-xl bg-[#FFFFFF] dark:bg-[#222D40] border border-[#E5E8F0] dark:border-[#2B374A] shadow-xl p-3.5 z-40 space-y-3 text-left">
                {isCloudMode && workspaceId ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#20283A] dark:text-[#EDF1F8] truncate">
                          {workspaceId}
                        </div>
                        <div className="text-[11px] text-[#239B91] dark:text-[#38BDB1]">
                          Connected to Netlify Database
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onRefreshCloud()}
                        disabled={syncing}
                        title="Refresh from Netlify Database"
                        aria-label="Refresh from Netlify Database"
                        className="p-1.5 rounded-md border border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:text-[#5145E5] dark:hover:text-[#8B80FF] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                    {localDraftCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void onImportLocalDrafts();
                          setAccountOpen(false);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#F0EEFF] dark:bg-[#252746] text-[#5145E5] dark:text-[#8B80FF] hover:bg-[#E4E0FF] dark:hover:bg-[#2E3156] transition-colors cursor-pointer"
                      >
                        Import {localDraftCount} local {localDraftCount === 1 ? 'task' : 'tasks'}
                      </button>
                    )}
                    {authError && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">{authError}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void onDisconnectWorkspace();
                        setAccountOpen(false);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#E5E8F0] dark:border-[#2B374A] text-[#20283A] dark:text-[#EDF1F8] hover:bg-[#F8F9FC] dark:hover:bg-[#1C2636] transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-xs font-semibold text-[#20283A] dark:text-[#EDF1F8]">
                        Netlify Database Sync
                      </div>
                      <p className="mt-1 text-[11px] text-[#788399] dark:text-[#929FB4] leading-relaxed">
                        {databaseConfigured
                          ? 'Sync tasks and layout preferences across devices with a passcode-protected workspace.'
                          : 'Running locally with IndexedDB. Provision Netlify DB (`npx netlify db init`) or set NETLIFY_DATABASE_URL to enable cloud sync.'}
                      </p>
                    </div>

                    {databaseConfigured && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const ok = await onConnectWorkspace(
                            workspaceInput,
                            passcodeInput,
                            workspaceMode
                          );
                          if (ok) {
                            setPasscodeInput('');
                            setAccountOpen(false);
                          }
                        }}
                        className="space-y-2"
                      >
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#F4F5F9] dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A]">
                          <button
                            type="button"
                            onClick={() => setWorkspaceMode('signin')}
                            className={`py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              workspaceMode === 'signin'
                                ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#5145E5] dark:text-[#8B80FF] shadow-xs'
                                : 'text-[#788399] dark:text-[#929FB4]'
                            }`}
                          >
                            Sign in
                          </button>
                          <button
                            type="button"
                            onClick={() => setWorkspaceMode('create')}
                            className={`py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              workspaceMode === 'create'
                                ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#5145E5] dark:text-[#8B80FF] shadow-xs'
                                : 'text-[#788399] dark:text-[#929FB4]'
                            }`}
                          >
                            New workspace
                          </button>
                        </div>

                        <input
                          type="text"
                          value={workspaceInput}
                          onChange={(e) => setWorkspaceInput(e.target.value)}
                          placeholder="Workspace ID (e.g. studio-focus)"
                          minLength={3}
                          maxLength={64}
                          required
                          className="w-full px-2.5 py-1.5 text-xs bg-[#F8F9FC] dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A] rounded-md text-[#20283A] dark:text-[#EDF1F8] placeholder:text-[#788399] dark:placeholder:text-[#929FB4] focus:outline-none focus:ring-2 focus:ring-[#5145E5]/60"
                        />

                        <input
                          type="password"
                          value={passcodeInput}
                          onChange={(e) => setPasscodeInput(e.target.value)}
                          placeholder="Passcode (min 6 characters)"
                          minLength={6}
                          maxLength={128}
                          required
                          className="w-full px-2.5 py-1.5 text-xs bg-[#F8F9FC] dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A] rounded-md text-[#20283A] dark:text-[#EDF1F8] placeholder:text-[#788399] dark:placeholder:text-[#929FB4] focus:outline-none focus:ring-2 focus:ring-[#5145E5]/60"
                        />

                        {authError && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400">
                            {authError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={syncing}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#5145E5] hover:bg-[#4338CA] dark:bg-[#7568F5] dark:hover:bg-[#8B80FF] disabled:opacity-50 text-white transition-colors cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>
                            {syncing
                              ? 'Connecting...'
                              : workspaceMode === 'create'
                                ? 'Create & Sync'
                                : 'Connect & Sync'}
                          </span>
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Expandable Search Strip */}
      {searchOpen && (
        <div className="shrink-0 h-[40px] px-3.5 flex items-center gap-2 border-b border-[#E5E8F0] dark:border-[#2B374A] bg-[#F8F9FC] dark:bg-[#1C2636]">
          <Search className="w-3.5 h-3.5 text-[#788399] dark:text-[#929FB4] shrink-0" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter Tasks, On Going, Pending & Completed..."
            className="flex-1 min-w-0 bg-transparent text-xs text-[#20283A] dark:text-[#EDF1F8] placeholder:text-[#788399] dark:placeholder:text-[#929FB4] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
              className="p-1 text-[#788399] hover:text-[#20283A] dark:text-[#929FB4] dark:hover:text-[#EDF1F8] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* THREE-PART VERTICAL WORKFLOW STACK                                  */}
      {/* =================================================================== */}
      <div className="flex-1 min-h-0 flex flex-col px-3 pt-1.5 pb-2.5 overflow-hidden bg-[#F4F5F9]/60 dark:bg-[#10141E]/55 rounded-b-2xl">
        {/* ----------------------------------------------------------------- */}
        {/* PRIMARY CONTAINER 1 — TASKS (Top)                                 */}
        {/* ----------------------------------------------------------------- */}
        <section
          aria-label="Tasks — Things To Do"
          style={{
            height: `${metrics.tasksHeight}px`,
            transition: transitionStyle,
          }}
          className="rise-motion-height shrink-0 flex flex-col rounded-xl bg-[#FFFFFF] dark:bg-[#171E2B] border border-[#E5E8F0] dark:border-[#2B374A] shadow-[0_1px_2px_rgba(32,40,58,0.03)] overflow-hidden"
        >
          {/* Pinned Tasks Header + Quick Entry */}
          <div className="shrink-0 px-3 pt-2.5 pb-2 border-b border-[#E5E8F0] dark:border-[#2B374A] space-y-2">
            <div className="flex items-center justify-between gap-2 h-[20px]">
              <div className="flex items-center gap-2 min-w-0">
                <ListTodo className="w-3.5 h-3.5 text-[#34445F] dark:text-[#9FB1CF] shrink-0" />
                <h2 className="font-display text-[13px] font-semibold text-[#20283A] dark:text-[#EDF1F8] whitespace-nowrap">
                  Tasks
                </h2>
                <span className="text-[11px] text-[#788399] dark:text-[#929FB4] whitespace-nowrap truncate">
                  Things to do
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#34445F] dark:text-[#9FB1CF] shrink-0">
                {groupedTasks.tasks.length}
              </span>
            </div>

            <form onSubmit={handleCreateTask} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTaskTitle}
                maxLength={200}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add a task..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-[12.5px] bg-[#F8F9FC] dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A] rounded-lg text-[#20283A] dark:text-[#EDF1F8] placeholder:text-[#788399] dark:placeholder:text-[#929FB4] focus:outline-none focus:ring-2 focus:ring-[#5145E5]/60 dark:focus:ring-[#8B80FF]/60"
              />
              <button
                type="button"
                onClick={() =>
                  setNewTaskPriority((p) => (p === 'high' ? 'normal' : 'high'))
                }
                title={
                  newTaskPriority === 'high'
                    ? 'High priority selected (click for normal)'
                    : 'Set high priority'
                }
                className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  newTaskPriority === 'high'
                    ? 'border-[#D99A32]/50 bg-[#D99A32]/12 text-[#B3781B] dark:text-[#F0B44A]'
                    : 'border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8]'
                }`}
              >
                {newTaskPriority === 'high' ? 'High' : 'Normal'}
              </button>
              <button
                type="submit"
                disabled={!newTaskTitle.trim()}
                aria-label="Add task"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[12px] font-medium rounded-lg bg-[#5145E5] hover:bg-[#4338CA] dark:bg-[#7568F5] dark:hover:bg-[#8B80FF] disabled:opacity-40 disabled:pointer-events-none text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          <ScrollableTaskList
            stage="tasks"
            tasks={filteredGroups.tasks}
            emptyMessage={
              searchQuery
                ? 'No matching tasks in this section.'
                : 'Add a task above to start your queue, or reopen a completed item.'
            }
            onContentHeightChange={handleContentHeightChange}
            onMoveStage={onMoveTaskToStage}
            onUpdateContent={onUpdateTaskContent}
            onToggleArchive={onToggleArchiveTask}
            onDelete={onDeleteTask}
          />
        </section>

        {/* Interactive Upper Slot Divider (Tasks <-> Active Workflow) */}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize Tasks and Active Workflow boundary"
          onPointerDown={startDragUpperDivider}
          onDoubleClick={() => onUpdatePreferences({ layoutMode: 'auto' })}
          title="Drag to resize Tasks · Double-click for Auto"
          style={{ height: `${CONTAINER_GAP_TOTAL / 2}px`, touchAction: 'none' }}
          className="shrink-0 flex items-center justify-center cursor-row-resize group"
        >
          <div
            className={`flex items-center justify-center rounded-full px-3 py-0.5 transition-all duration-150 ${
              activeDrag === 'upper'
                ? 'bg-[#F0EEFF] dark:bg-[#252746]'
                : 'group-hover:bg-[#F0EEFF]/80 dark:group-hover:bg-[#252746]/80'
            }`}
          >
            <span
              className={`h-[3px] rounded-full transition-all duration-150 ${
                activeDrag === 'upper'
                  ? 'w-14 bg-[#5145E5] dark:bg-[#8B80FF]'
                  : 'w-9 bg-[#CBD2E1] dark:bg-[#2B374A] group-hover:w-12 group-hover:bg-[#5145E5] dark:group-hover:bg-[#8B80FF]'
              }`}
            />
          </div>
        </div>

        {/* ----------------------------------------------------------------- */}
        {/* PRIMARY CONTAINER 2 — ACTIVE WORKFLOW (Physically Movable Slot)   */}
        {/* Unified middle vessel grouping:                                   */}
        {/*   A. On Going (Calm Teal)                                         */}
        {/*   B. Pending Completion (Warm Amber)                              */}
        {/* ----------------------------------------------------------------- */}
        <section
          aria-label="Active Workflow — Movable Middle Container"
          style={{
            height: `${metrics.middleHeight}px`,
            transition: transitionStyle,
          }}
          className={`rise-motion-height shrink-0 flex flex-col rounded-xl bg-[#FFFFFF] dark:bg-[#1C2636] border transition-shadow duration-150 overflow-hidden ${
            activeDrag === 'middle-move'
              ? 'border-[#5145E5] dark:border-[#8B80FF] shadow-[0_12px_32px_-8px_rgba(81,69,229,0.28)] dark:shadow-[0_14px_34px_-8px_rgba(139,128,255,0.25)]'
              : 'border-[#C9C2FF] dark:border-[#3E3C75] shadow-[0_6px_20px_-8px_rgba(81,69,229,0.14)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.5)]'
          }`}
        >
          {/* Physical Vertical Move Handle Strip for the Active Workflow Container */}
          <div
            role="slider"
            aria-label="Move Active Workflow container vertically"
            aria-valuemin={15}
            aria-valuemax={75}
            aria-valuenow={Math.round(metrics.tasksRatio * 100)}
            tabIndex={0}
            onPointerDown={startMoveActiveWorkflow}
            onDoubleClick={() => onUpdatePreferences({ layoutMode: 'auto' })}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const step = e.key === 'ArrowUp' ? -18 : 18;
                const moved = computeMovedMiddleRatios(
                  step,
                  metrics.tasksHeight,
                  metrics.middleHeight,
                  metrics.completedHeight,
                  metrics.availableBodyHeight
                );
                onUpdatePreferences({
                  layoutMode: 'manual',
                  manualTasksRatio: moved.manualTasksRatio,
                  manualMiddleRatio: moved.manualMiddleRatio,
                  manualOngoingSubRatio: metrics.ongoingSubRatio,
                });
              }
            }}
            title="Drag up or down to move Active Workflow · Double-click for Auto"
            style={{ touchAction: 'none' }}
            className={`group/move shrink-0 h-[30px] px-3 flex items-center justify-between border-b border-[#C9C2FF]/70 dark:border-[#3E3C75] transition-colors select-none ${
              activeDrag === 'middle-move'
                ? 'bg-[#E6E2FF] dark:bg-[#2E3059] cursor-grabbing'
                : 'bg-[#F0EEFF] dark:bg-[#252746] hover:bg-[#E7E3FF] dark:hover:bg-[#2B2D52] cursor-grab'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripHorizontal className="w-3.5 h-3.5 text-[#5145E5] dark:text-[#8B80FF] shrink-0" />
              <span className="font-display text-[11.5px] font-semibold text-[#5145E5] dark:text-[#8B80FF] whitespace-nowrap">
                Active Workflow
              </span>
              <span className="hidden sm:inline text-[10.5px] text-[#7568F5]/80 dark:text-[#8B80FF]/70 opacity-0 group-hover/move:opacity-100 transition-opacity whitespace-nowrap">
                Drag to move
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-mono-tabular text-[11px] font-medium text-[#5145E5] dark:text-[#8B80FF] whitespace-nowrap">
                {activeInFlightCount} in flight
              </span>
              <ChevronsUpDown className="w-3 h-3 text-[#5145E5]/70 dark:text-[#8B80FF]/70 group-hover/move:text-[#5145E5] dark:group-hover/move:text-[#8B80FF] transition-colors" />
            </div>
          </div>

          {/* INTERNAL SECTION A — ON GOING (Calm Teal) */}
          <div
            style={{
              height: `${metrics.ongoingHeight}px`,
              transition: transitionStyle,
            }}
            className="rise-motion-height shrink-0 flex flex-col min-h-0"
          >
            <div className="shrink-0 h-[34px] px-3 flex items-center justify-between border-b border-[#E5E8F0] dark:border-[#2B374A] bg-[#FFFFFF] dark:bg-[#1C2636]">
              <div className="flex items-center gap-2 min-w-0">
                <Play className="w-3.5 h-3.5 text-[#239B91] dark:text-[#38BDB1] shrink-0" />
                <h3 className="font-display text-[12.5px] font-semibold text-[#20283A] dark:text-[#EDF1F8] whitespace-nowrap">
                  On Going
                </h3>
                <span className="text-[11px] text-[#788399] dark:text-[#929FB4] whitespace-nowrap">
                  In progress
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#239B91] dark:text-[#38BDB1] shrink-0">
                {groupedTasks.ongoing.length}
              </span>
            </div>

            <ScrollableTaskList
              stage="ongoing"
              tasks={filteredGroups.ongoing}
              emptyMessage={
                searchQuery
                  ? 'No matching On Going tasks.'
                  : 'Start a task from Tasks to focus on it here.'
              }
              onContentHeightChange={handleContentHeightChange}
              onMoveStage={onMoveTaskToStage}
              onUpdateContent={onUpdateTaskContent}
              onToggleArchive={onToggleArchiveTask}
              onDelete={onDeleteTask}
            />
          </div>

          {/* Internal Sub-Divider inside Unified Active Workflow Container */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize On Going and Pending Completion"
            onPointerDown={startDragMiddleSubDivider}
            onDoubleClick={() => onUpdatePreferences({ layoutMode: 'auto' })}
            title="Drag to rebalance On Going & Pending Completion"
            style={{ touchAction: 'none' }}
            className={`shrink-0 h-[10px] flex items-center justify-center border-y border-[#E5E8F0] dark:border-[#2B374A] cursor-row-resize group transition-colors ${
              activeDrag === 'middle-sub'
                ? 'bg-[#F0EEFF] dark:bg-[#252746]'
                : 'bg-[#F8F9FC] dark:bg-[#171E2B] hover:bg-[#F0EEFF]/70 dark:hover:bg-[#252746]/70'
            }`}
          >
            <span
              className={`h-[2px] rounded-full transition-all duration-150 ${
                activeDrag === 'middle-sub'
                  ? 'w-14 bg-[#5145E5] dark:bg-[#8B80FF]'
                  : 'w-9 bg-[#CBD2E1] dark:bg-[#2B374A] group-hover:w-12 group-hover:bg-[#5145E5] dark:group-hover:bg-[#8B80FF]'
              }`}
            />
          </div>

          {/* INTERNAL SECTION B — PENDING COMPLETION (Warm Amber) */}
          <div
            style={{
              height: `${metrics.pendingHeight}px`,
              transition: transitionStyle,
            }}
            className="rise-motion-height shrink-0 flex flex-col min-h-0 bg-[#F8F9FC]/60 dark:bg-[#171E2B]/40"
          >
            <div className="shrink-0 h-[34px] px-3 flex items-center justify-between border-b border-[#E5E8F0] dark:border-[#2B374A] bg-[#F8F9FC] dark:bg-[#1C2636]">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-3.5 h-3.5 text-[#D99A32] dark:text-[#F0B44A] shrink-0" />
                <h3 className="font-display text-[12.5px] font-semibold text-[#20283A] dark:text-[#EDF1F8] whitespace-nowrap">
                  Pending Completion
                </h3>
                <span className="text-[11px] text-[#788399] dark:text-[#929FB4] whitespace-nowrap">
                  Awaiting finish
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#D99A32] dark:text-[#F0B44A] shrink-0">
                {groupedTasks.pending.length}
              </span>
            </div>

            <ScrollableTaskList
              stage="pending"
              tasks={filteredGroups.pending}
              emptyMessage={
                searchQuery
                  ? 'No matching pending tasks.'
                  : 'Move tasks awaiting final review or sign-off here.'
              }
              onContentHeightChange={handleContentHeightChange}
              onMoveStage={onMoveTaskToStage}
              onUpdateContent={onUpdateTaskContent}
              onToggleArchive={onToggleArchiveTask}
              onDelete={onDeleteTask}
            />
          </div>
        </section>

        {/* Interactive Lower Slot Divider (Active Workflow <-> Completed) */}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize Active Workflow and Completed boundary"
          onPointerDown={startDragLowerDivider}
          onDoubleClick={() => onUpdatePreferences({ layoutMode: 'auto' })}
          title="Drag to resize Completed · Double-click for Auto"
          style={{ height: `${CONTAINER_GAP_TOTAL / 2}px`, touchAction: 'none' }}
          className="shrink-0 flex items-center justify-center cursor-row-resize group"
        >
          <div
            className={`flex items-center justify-center rounded-full px-3 py-0.5 transition-all duration-150 ${
              activeDrag === 'lower'
                ? 'bg-[#F0EEFF] dark:bg-[#252746]'
                : 'group-hover:bg-[#F0EEFF]/80 dark:group-hover:bg-[#252746]/80'
            }`}
          >
            <span
              className={`h-[3px] rounded-full transition-all duration-150 ${
                activeDrag === 'lower'
                  ? 'w-14 bg-[#5145E5] dark:bg-[#8B80FF]'
                  : 'w-9 bg-[#CBD2E1] dark:bg-[#2B374A] group-hover:w-12 group-hover:bg-[#5145E5] dark:group-hover:bg-[#8B80FF]'
              }`}
            />
          </div>
        </div>

        {/* ----------------------------------------------------------------- */}
        {/* PRIMARY CONTAINER 3 — COMPLETED (Bottom, Sage Green)              */}
        {/* ----------------------------------------------------------------- */}
        <section
          aria-label="Completed Tasks"
          style={{
            height: `${metrics.completedHeight}px`,
            transition: transitionStyle,
          }}
          className="rise-motion-height shrink-0 flex flex-col rounded-xl bg-[#F8F9FC] dark:bg-[#171E2B] border border-[#E5E8F0] dark:border-[#2B374A] overflow-hidden"
        >
          <div className="shrink-0 h-[40px] px-3 flex items-center justify-between gap-2 border-b border-[#E5E8F0] dark:border-[#2B374A] bg-[#F8F9FC] dark:bg-[#171E2B]">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#65977A] dark:text-[#7FB696] shrink-0" />
              <h2 className="font-display text-[13px] font-semibold text-[#20283A] dark:text-[#EDF1F8] whitespace-nowrap">
                Completed
              </h2>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#65977A] dark:text-[#7FB696] whitespace-nowrap">
                {preferences.showArchived
                  ? groupedTasks.completedArchivedCount
                  : groupedTasks.completedActiveCount}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!preferences.showArchived && groupedTasks.completedActiveCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onArchiveAllCompleted()}
                  title="Archive all completed tasks"
                  aria-label="Archive all completed tasks"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] hover:bg-[#E5E8F0]/70 dark:hover:bg-[#2B374A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Archive className="w-3 h-3" />
                  {effectiveWidth >= 400 && <span>Archive all</span>}
                </button>
              )}

              <div className="flex items-center p-0.5 rounded-md bg-[#E5E8F0]/80 dark:bg-[#10141E] border border-[#E5E8F0] dark:border-[#2B374A]">
                <button
                  type="button"
                  onClick={() => onUpdatePreferences({ showArchived: false })}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !preferences.showArchived
                      ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#20283A] dark:text-[#EDF1F8] shadow-xs'
                      : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8]'
                  }`}
                >
                  Recent
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePreferences({ showArchived: true })}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    preferences.showArchived
                      ? 'bg-[#FFFFFF] dark:bg-[#222D40] text-[#20283A] dark:text-[#EDF1F8] shadow-xs'
                      : 'text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8]'
                  }`}
                >
                  Archived
                </button>
              </div>
            </div>
          </div>

          <ScrollableTaskList
            stage="completed"
            tasks={filteredGroups.completed}
            emptyMessage={
              preferences.showArchived
                ? 'No archived tasks yet.'
                : searchQuery
                  ? 'No matching completed tasks.'
                  : 'Completed tasks appear here for review, archiving, or reopening.'
            }
            onContentHeightChange={handleContentHeightChange}
            onMoveStage={onMoveTaskToStage}
            onUpdateContent={onUpdateTaskContent}
            onToggleArchive={onToggleArchiveTask}
            onDelete={onDeleteTask}
          />
        </section>
      </div>

      {/* Bottom-Right Floating Window Resize Handle */}
      <button
        type="button"
        onPointerDown={startWindowResize}
        aria-label="Resize floating RISE window"
        title="Drag to resize window"
        style={{ touchAction: 'none' }}
        className="hidden sm:flex absolute bottom-1.5 right-1.5 w-5 h-5 items-center justify-center text-[#788399]/60 hover:text-[#5145E5] dark:hover:text-[#8B80FF] cursor-nwse-resize rounded transition-colors"
      >
        <CornerRightDown className="w-3.5 h-3.5" />
      </button>
    </section>
  );
};
