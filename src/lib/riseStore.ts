import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  idbLoadPreferences,
  idbLoadTasks,
  idbMarkSeeded,
  idbSavePreferences,
  idbSaveTasks,
  loadPreferencesSync,
  loadTasksSync,
} from './localDb';
import {
  DEFAULT_PREFERENCES,
  type LayoutPreferences,
  type RiseTask,
  type TaskPriority,
  type WorkflowStage,
} from '../types/rise';

const STARTER_SEED_TASKS: Omit<RiseTask, 'ownerId'>[] = [
  {
    id: 'seed-task-1',
    title: 'Draft Q4 product roadmap notes',
    notes: 'Outline top three milestones and resource needs before Thursday sync.',
    stage: 'tasks',
    priority: 'high',
    archived: false,
    order: 1000,
    startedAtMs: 0,
    pendingAtMs: 0,
    completedAtMs: 0,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 140,
    updatedAtMs: Date.now() - 1000 * 60 * 140,
  },
  {
    id: 'seed-task-2',
    title: 'Audit onboarding email copy',
    notes: 'Trim subject lines to under 45 characters.',
    stage: 'tasks',
    priority: 'normal',
    archived: false,
    order: 2000,
    startedAtMs: 0,
    pendingAtMs: 0,
    completedAtMs: 0,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 110,
    updatedAtMs: Date.now() - 1000 * 60 * 110,
  },
  {
    id: 'seed-task-3',
    title: 'Prepare design critique deck',
    notes: '',
    stage: 'tasks',
    priority: 'normal',
    archived: false,
    order: 3000,
    startedAtMs: 0,
    pendingAtMs: 0,
    completedAtMs: 0,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 90,
    updatedAtMs: Date.now() - 1000 * 60 * 90,
  },
  {
    id: 'seed-task-4',
    title: 'Finalize adaptive layout spec',
    notes: 'Verify smooth vertical counterweight behavior when lists expand.',
    stage: 'ongoing',
    priority: 'high',
    archived: false,
    order: 1000,
    startedAtMs: Date.now() - 1000 * 60 * 48,
    pendingAtMs: 0,
    completedAtMs: 0,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 180,
    updatedAtMs: Date.now() - 1000 * 60 * 48,
  },
  {
    id: 'seed-task-5',
    title: 'Review pull request #412',
    notes: 'Check edge cases on mobile viewport clamping.',
    stage: 'pending',
    priority: 'normal',
    archived: false,
    order: 1000,
    startedAtMs: Date.now() - 1000 * 60 * 95,
    pendingAtMs: Date.now() - 1000 * 60 * 22,
    completedAtMs: 0,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 210,
    updatedAtMs: Date.now() - 1000 * 60 * 22,
  },
  {
    id: 'seed-task-6',
    title: 'Send weekly studio summary',
    notes: 'Shared with design and engineering leads.',
    stage: 'completed',
    priority: 'normal',
    archived: false,
    order: 1000,
    startedAtMs: Date.now() - 1000 * 60 * 300,
    pendingAtMs: Date.now() - 1000 * 60 * 220,
    completedAtMs: Date.now() - 1000 * 60 * 190,
    archivedAtMs: 0,
    createdAtMs: Date.now() - 1000 * 60 * 360,
    updatedAtMs: Date.now() - 1000 * 60 * 190,
  },
];

function sanitizeTitle(raw: string): string {
  return raw.trim().slice(0, 200);
}

function sanitizeNotes(raw: string): string {
  return raw.slice(0, 800);
}

function sanitizePreferences(prefs: LayoutPreferences): LayoutPreferences {
  const windowWidth = Math.max(340, Math.min(720, Math.round(prefs.windowWidth)));
  const windowHeight = Math.max(520, Math.min(1040, Math.round(prefs.windowHeight)));
  let manualTasksRatio = Math.max(0.15, Math.min(0.75, Number(prefs.manualTasksRatio.toFixed(4))));
  let manualMiddleRatio = Math.max(
    0.15,
    Math.min(0.75, Number(prefs.manualMiddleRatio.toFixed(4)))
  );

  if (manualTasksRatio + manualMiddleRatio > 0.85) {
    const scale = 0.85 / (manualTasksRatio + manualMiddleRatio);
    manualTasksRatio = Math.max(0.15, Number((manualTasksRatio * scale).toFixed(4)));
    manualMiddleRatio = Math.max(0.15, Number((manualMiddleRatio * scale).toFixed(4)));
  }

  const manualOngoingSubRatio = Math.max(
    0.2,
    Math.min(0.8, Number(prefs.manualOngoingSubRatio.toFixed(4)))
  );

  return {
    layoutMode: prefs.layoutMode === 'manual' ? 'manual' : 'auto',
    windowWidth,
    windowHeight,
    manualTasksRatio,
    manualMiddleRatio,
    manualOngoingSubRatio,
    theme: prefs.theme === 'dark' ? 'dark' : 'light',
    showArchived: Boolean(prefs.showArchived),
  };
}

function generateTaskId(): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `task_${Date.now()}_${random}`;
}

function getInitialSyncTasks(): RiseTask[] {
  const sync = loadTasksSync();
  if (sync.tasks) return sync.tasks;
  if (!sync.seeded) {
    const seeded = STARTER_SEED_TASKS.map((t) => ({ ...t, ownerId: 'local' }));
    void idbSaveTasks(seeded);
    return seeded;
  }
  return [];
}

function getInitialSyncPreferences(): LayoutPreferences {
  const sync = loadPreferencesSync();
  if (sync) return sanitizePreferences({ ...DEFAULT_PREFERENCES, ...sync });
  return DEFAULT_PREFERENCES;
}

export interface WorkspaceSession {
  workspaceId: string;
  token: string;
}

export interface UndoEntry {
  label: string;
  restore: () => Promise<void>;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('content-type') && options.body) {
    headers.set('content-type', 'application/json');
  }
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function useRiseStore() {
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [databaseConfigured, setDatabaseConfigured] = useState<boolean>(false);
  const [healthChecked, setHealthChecked] = useState<boolean>(false);
  const [syncing, setSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<RiseTask[]>(() => getInitialSyncTasks());
  const [preferences, setPreferences] = useState<LayoutPreferences>(() =>
    getInitialSyncPreferences()
  );
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [localDraftCount, setLocalDraftCount] = useState(0);

  const prefSaveTimerRef = useRef<number | null>(null);
  const idbPrefSaveTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<WorkspaceSession | null>(null);
  sessionRef.current = session;

  // Probe Netlify Database availability on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch<{ ok: boolean; databaseConfigured: boolean }>('/api/health');
        if (active) {
          setDatabaseConfigured(Boolean(res.databaseConfigured));
        }
      } catch {
        if (active) setDatabaseConfigured(false);
      } finally {
        if (active) setHealthChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Hydrate from IndexedDB on initial mount
  useEffect(() => {
    let active = true;
    void (async () => {
      const [idbTasksRes, idbPrefs] = await Promise.all([
        idbLoadTasks(),
        idbLoadPreferences(),
      ]);
      if (!active || sessionRef.current) return;

      if (idbTasksRes.tasks) {
        setTasks(idbTasksRes.tasks);
      } else if (!idbTasksRes.seeded) {
        const seeded = STARTER_SEED_TASKS.map((t) => ({ ...t, ownerId: 'local' }));
        setTasks(seeded);
        await idbSaveTasks(seeded);
        await idbMarkSeeded();
      }

      if (idbPrefs) {
        setPreferences(sanitizePreferences({ ...DEFAULT_PREFERENCES, ...idbPrefs }));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Sync from Netlify Database when connected
  const refreshCloudWorkspace = useCallback(async (activeSession: WorkspaceSession) => {
    setSyncing(true);
    setAuthError(null);
    try {
      const [tasksRes, prefsRes] = await Promise.all([
        apiFetch<{ tasks: RiseTask[] }>('/api/tasks', {}, activeSession.token),
        apiFetch<{ preferences: LayoutPreferences | null }>(
          '/api/preferences',
          {},
          activeSession.token
        ),
      ]);
      setTasks(tasksRes.tasks);
      if (prefsRes.preferences) {
        setPreferences(sanitizePreferences(prefsRes.preferences));
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sync with Netlify Database.');
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    void refreshCloudWorkspace(session);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && sessionRef.current) {
        void refreshCloudWorkspace(sessionRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [session, refreshCloudWorkspace]);

  // Apply .dark class to <html> cleanly whenever theme changes
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [preferences.theme]);

  const scheduleUndo = useCallback((entry: UndoEntry) => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoEntry(entry);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoEntry(null);
    }, 5500);
  }, []);

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoEntry(null);
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<LayoutPreferences>) => {
      setPreferences((prev) => {
        const next = sanitizePreferences({ ...prev, ...patch });
        if (idbPrefSaveTimerRef.current) {
          window.clearTimeout(idbPrefSaveTimerRef.current);
        }
        idbPrefSaveTimerRef.current = window.setTimeout(() => {
          void idbSavePreferences(next);
        }, 160);

        const activeSession = sessionRef.current;
        if (activeSession) {
          if (prefSaveTimerRef.current) {
            window.clearTimeout(prefSaveTimerRef.current);
          }
          prefSaveTimerRef.current = window.setTimeout(() => {
            void apiFetch(
              '/api/preferences',
              {
                method: 'PUT',
                body: JSON.stringify(next),
              },
              activeSession.token
            ).catch((err) => {
              setAuthError(
                err instanceof Error ? err.message : 'Failed to save preferences to database.'
              );
            });
          }, 550);
        }
        return next;
      });
    },
    []
  );

  const addTask = useCallback(
    async (titleInput: string, priority: TaskPriority = 'normal', notesInput = '') => {
      const title = sanitizeTitle(titleInput);
      if (!title) return;
      const notes = sanitizeNotes(notesInput);
      const now = Date.now();
      const id = generateTaskId();

      const tasksInStage = tasks.filter((t) => t.stage === 'tasks');
      const minOrder = tasksInStage.reduce((acc, t) => Math.min(acc, t.order), 1000);
      const nextOrder = tasksInStage.length > 0 ? minOrder - 100 : 1000;

      const activeSession = sessionRef.current;
      const newTask: RiseTask = {
        id,
        ownerId: activeSession?.workspaceId ?? 'local',
        title,
        notes,
        stage: 'tasks',
        priority,
        archived: false,
        order: nextOrder,
        startedAtMs: 0,
        pendingAtMs: 0,
        completedAtMs: 0,
        archivedAtMs: 0,
        createdAtMs: now,
        updatedAtMs: now,
      };

      setTasks((prev) => {
        const updated = [newTask, ...prev];
        if (!activeSession) void idbSaveTasks(updated);
        return updated;
      });

      if (activeSession) {
        try {
          const res = await apiFetch<{ task: RiseTask }>(
            '/api/tasks',
            {
              method: 'POST',
              body: JSON.stringify(newTask),
            },
            activeSession.token
          );
          setTasks((prev) => prev.map((t) => (t.id === id ? res.task : t)));
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to create task.');
        }
      }
    },
    [tasks]
  );

  const updateTaskContent = useCallback(
    async (taskId: string, patch: { title?: string; notes?: string; priority?: TaskPriority }) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;

      const nextTitle = patch.title !== undefined ? sanitizeTitle(patch.title) : existing.title;
      if (!nextTitle) return;
      const nextNotes = patch.notes !== undefined ? sanitizeNotes(patch.notes) : existing.notes;
      const nextPriority = patch.priority ?? existing.priority;

      if (
        nextTitle === existing.title &&
        nextNotes === existing.notes &&
        nextPriority === existing.priority
      ) {
        return;
      }

      const activeSession = sessionRef.current;
      setTasks((prev) => {
        const updated = prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                title: nextTitle,
                notes: nextNotes,
                priority: nextPriority,
                updatedAtMs: Date.now(),
              }
            : t
        );
        if (!activeSession) void idbSaveTasks(updated);
        return updated;
      });

      if (activeSession) {
        try {
          await apiFetch(
            `/api/tasks/${encodeURIComponent(taskId)}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                title: nextTitle,
                notes: nextNotes,
                priority: nextPriority,
              }),
            },
            activeSession.token
          );
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to update task.');
        }
      }
    },
    [tasks]
  );

  const moveTaskToStage = useCallback(
    async (taskId: string, targetStage: WorkflowStage, skipUndo = false) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing || existing.stage === targetStage) return;

      const now = Date.now();
      const targetItems = tasks.filter((t) => t.stage === targetStage);
      const minOrder = targetItems.reduce((acc, t) => Math.min(acc, t.order), 1000);
      const nextOrder = targetItems.length > 0 ? minOrder - 100 : 1000;

      const nextStartedAtMs =
        targetStage === 'ongoing'
          ? existing.startedAtMs || now
          : targetStage === 'tasks'
            ? existing.startedAtMs
            : existing.startedAtMs || now;

      const nextPendingAtMs =
        targetStage === 'pending' ? existing.pendingAtMs || now : existing.pendingAtMs;

      const nextCompletedAtMs = targetStage === 'completed' ? now : 0;

      const stageUpdate = {
        stage: targetStage,
        order: nextOrder,
        startedAtMs: nextStartedAtMs,
        pendingAtMs: nextPendingAtMs,
        completedAtMs: nextCompletedAtMs,
        archived: false,
        archivedAtMs: 0,
      };

      const applyState = async (payload: typeof stageUpdate) => {
        const activeSession = sessionRef.current;
        setTasks((prev) => {
          const updated = prev.map((t) =>
            t.id === taskId ? { ...t, ...payload, updatedAtMs: Date.now() } : t
          );
          if (!activeSession) void idbSaveTasks(updated);
          return updated;
        });

        if (activeSession) {
          try {
            await apiFetch(
              `/api/tasks/${encodeURIComponent(taskId)}`,
              {
                method: 'PATCH',
                body: JSON.stringify(payload),
              },
              activeSession.token
            );
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Failed to move task.');
          }
        }
      };

      await applyState(stageUpdate);

      if (!skipUndo) {
        const stageLabels: Record<WorkflowStage, string> = {
          tasks: 'Tasks',
          ongoing: 'On Going',
          pending: 'Pending Completion',
          completed: 'Completed',
        };
        scheduleUndo({
          label: `Moved "${existing.title.slice(0, 28)}" to ${stageLabels[targetStage]}`,
          restore: async () => {
            await applyState({
              stage: existing.stage,
              order: existing.order,
              startedAtMs: existing.startedAtMs,
              pendingAtMs: existing.pendingAtMs,
              completedAtMs: existing.completedAtMs,
              archived: existing.archived,
              archivedAtMs: existing.archivedAtMs,
            });
          },
        });
      }
    },
    [scheduleUndo, tasks]
  );

  const toggleArchiveTask = useCallback(
    async (taskId: string, archived: boolean) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing || existing.stage !== 'completed') return;

      const now = Date.now();
      const nextArchivedAtMs = archived ? now : 0;

      const apply = async (nextArchived: boolean, nextAtMs: number) => {
        const activeSession = sessionRef.current;
        setTasks((prev) => {
          const updated = prev.map((t) =>
            t.id === taskId
              ? { ...t, archived: nextArchived, archivedAtMs: nextAtMs, updatedAtMs: Date.now() }
              : t
          );
          if (!activeSession) void idbSaveTasks(updated);
          return updated;
        });

        if (activeSession) {
          try {
            await apiFetch(
              `/api/tasks/${encodeURIComponent(taskId)}`,
              {
                method: 'PATCH',
                body: JSON.stringify({ archived: nextArchived, archivedAtMs: nextAtMs }),
              },
              activeSession.token
            );
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Failed to archive task.');
          }
        }
      };

      await apply(archived, nextArchivedAtMs);

      scheduleUndo({
        label: archived
          ? `Archived "${existing.title.slice(0, 28)}"`
          : `Restored "${existing.title.slice(0, 28)}"`,
        restore: async () => {
          await apply(existing.archived, existing.archivedAtMs);
        },
      });
    },
    [scheduleUndo, tasks]
  );

  const archiveAllCompleted = useCallback(async () => {
    const targets = tasks.filter((t) => t.stage === 'completed' && !t.archived);
    if (targets.length === 0) return;
    const now = Date.now();
    const activeSession = sessionRef.current;

    setTasks((prev) => {
      const updated = prev.map((t) =>
        t.stage === 'completed' && !t.archived
          ? { ...t, archived: true, archivedAtMs: now, updatedAtMs: now }
          : t
      );
      if (!activeSession) void idbSaveTasks(updated);
      return updated;
    });

    if (activeSession) {
      try {
        await apiFetch(
          '/api/tasks/archive-completed',
          { method: 'POST' },
          activeSession.token
        );
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to archive tasks.');
      }
    }
  }, [tasks]);

  const deleteTask = useCallback(
    async (taskId: string) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;

      const activeSession = sessionRef.current;
      setTasks((prev) => {
        const updated = prev.filter((t) => t.id !== taskId);
        if (!activeSession) void idbSaveTasks(updated);
        return updated;
      });

      if (activeSession) {
        try {
          await apiFetch(
            `/api/tasks/${encodeURIComponent(taskId)}`,
            { method: 'DELETE' },
            activeSession.token
          );
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to delete task.');
        }
      }

      scheduleUndo({
        label: `Deleted "${existing.title.slice(0, 28)}"`,
        restore: async () => {
          const currentSession = sessionRef.current;
          setTasks((prev) => {
            const updated = [existing, ...prev];
            if (!currentSession) void idbSaveTasks(updated);
            return updated;
          });
          if (currentSession) {
            await apiFetch(
              '/api/tasks',
              {
                method: 'POST',
                body: JSON.stringify(existing),
              },
              currentSession.token
            );
          }
        },
      });
    },
    [scheduleUndo, tasks]
  );

  const importLocalDraftsToCloud = useCallback(async () => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    try {
      const localRes = await idbLoadTasks();
      const localList = (localRes.tasks || []).filter((t) => !t.id.startsWith('seed-'));
      if (localList.length === 0) return;

      await apiFetch(
        '/api/tasks/import',
        {
          method: 'POST',
          body: JSON.stringify({ tasks: localList.slice(0, 100) }),
        },
        activeSession.token
      );
      setLocalDraftCount(0);
      await refreshCloudWorkspace(activeSession);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to import local tasks.');
    }
  }, [refreshCloudWorkspace]);

  const loadSampleWorkflow = useCallback(async () => {
    const activeSession = sessionRef.current;
    const fresh = STARTER_SEED_TASKS.map((t) => ({
      ...t,
      id: generateTaskId(),
      ownerId: activeSession?.workspaceId ?? 'local',
    }));

    if (!activeSession) {
      setTasks(fresh);
      void idbSaveTasks(fresh);
      return;
    }

    try {
      await apiFetch(
        '/api/tasks/import',
        {
          method: 'POST',
          body: JSON.stringify({ tasks: fresh }),
        },
        activeSession.token
      );
      await refreshCloudWorkspace(activeSession);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to load sample tasks.');
    }
  }, [refreshCloudWorkspace]);

  const connectWorkspace = useCallback(
    async (workspaceId: string, passcode: string, mode: 'create' | 'signin') => {
      setAuthError(null);
      setSyncing(true);
      try {
        const res = await apiFetch<{ token: string; workspaceId: string }>(
          '/api/workspace/connect',
          {
            method: 'POST',
            body: JSON.stringify({ workspaceId, passcode, mode }),
          }
        );
        const localRes = await idbLoadTasks();
        const nonSeed = (localRes.tasks || []).filter((t) => !t.id.startsWith('seed-'));
        setLocalDraftCount(nonSeed.length);
        setSession({ workspaceId: res.workspaceId, token: res.token });
        return true;
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Could not connect workspace.');
        setSyncing(false);
        return false;
      }
    },
    []
  );

  const disconnectWorkspace = useCallback(async () => {
    const activeSession = sessionRef.current;
    setAuthError(null);
    if (activeSession) {
      try {
        await apiFetch(
          '/api/workspace/logout',
          { method: 'POST' },
          activeSession.token
        );
      } catch {
        // ignore network errors on logout
      }
    }
    setSession(null);
    const [localRes, localPrefs] = await Promise.all([
      idbLoadTasks(),
      idbLoadPreferences(),
    ]);
    if (localRes.tasks) setTasks(localRes.tasks);
    if (localPrefs) {
      setPreferences(sanitizePreferences({ ...DEFAULT_PREFERENCES, ...localPrefs }));
    }
  }, []);

  const groupedTasks = useMemo(() => {
    const sortByOrder = (a: RiseTask, b: RiseTask) =>
      a.order - b.order || b.createdAtMs - a.createdAtMs;

    const todo = tasks.filter((t) => t.stage === 'tasks').sort(sortByOrder);
    const ongoing = tasks.filter((t) => t.stage === 'ongoing').sort(sortByOrder);
    const pending = tasks.filter((t) => t.stage === 'pending').sort(sortByOrder);
    const completedAll = tasks
      .filter((t) => t.stage === 'completed')
      .sort((a, b) => (b.completedAtMs || b.updatedAtMs) - (a.completedAtMs || a.updatedAtMs));

    const completedVisible = preferences.showArchived
      ? completedAll.filter((t) => t.archived)
      : completedAll.filter((t) => !t.archived);

    return {
      tasks: todo,
      ongoing,
      pending,
      completed: completedVisible,
      completedActiveCount: completedAll.filter((t) => !t.archived).length,
      completedArchivedCount: completedAll.filter((t) => t.archived).length,
    };
  }, [tasks, preferences.showArchived]);

  return {
    workspaceId: session?.workspaceId ?? null,
    isCloudMode: Boolean(session),
    databaseConfigured,
    healthChecked,
    syncing,
    authError,
    tasks,
    groupedTasks,
    preferences,
    undoEntry,
    localDraftCount,
    updatePreferences,
    addTask,
    updateTaskContent,
    moveTaskToStage,
    toggleArchiveTask,
    archiveAllCompleted,
    deleteTask,
    importLocalDraftsToCloud,
    loadSampleWorkflow,
    connectWorkspace,
    disconnectWorkspace,
    refreshCloud: () => (session ? refreshCloudWorkspace(session) : Promise.resolve()),
    dismissUndo,
  };
}
