import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './firebase';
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

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export interface UndoEntry {
  label: string;
  restore: () => Promise<void>;
}

export function useRiseStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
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
  const cloudUidRef = useRef<string | null>(null);

  // Hydrate from IndexedDB on initial mount for authoritative local-first persistence
  useEffect(() => {
    let active = true;
    void (async () => {
      const [idbTasksRes, idbPrefs] = await Promise.all([
        idbLoadTasks(),
        idbLoadPreferences(),
      ]);
      if (!active || cloudUidRef.current) return;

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

  // Boot connection check & auth listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError(null);
      cloudUidRef.current = nextUser && nextUser.emailVerified ? nextUser.uid : null;

      if (!nextUser) {
        const [localRes, localPrefs] = await Promise.all([
          idbLoadTasks(),
          idbLoadPreferences(),
        ]);
        if (localRes.tasks) setTasks(localRes.tasks);
        if (localPrefs) {
          setPreferences(sanitizePreferences({ ...DEFAULT_PREFERENCES, ...localPrefs }));
        }
      } else {
        const localRes = await idbLoadTasks();
        const nonSeed = (localRes.tasks || []).filter((t) => !t.id.startsWith('seed-'));
        setLocalDraftCount(nonSeed.length);
      }
    });
    return unsub;
  }, []);

  const cloudUid = user && user.emailVerified ? user.uid : null;

  useEffect(() => {
    if (!authReady || !cloudUid) return;

    setSyncing(true);
    const tasksPath = `users/${cloudUid}/tasks`;
    const tasksQuery = query(
      collection(db, tasksPath),
      where('ownerId', '==', cloudUid),
      limit(200)
    );

    const unsubTasks = onSnapshot(
      tasksQuery,
      (snapshot) => {
        const loaded: RiseTask[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? cloudUid),
            title: String(data.title ?? ''),
            notes: String(data.notes ?? ''),
            stage: (data.stage as WorkflowStage) ?? 'tasks',
            priority: (data.priority as TaskPriority) ?? 'normal',
            archived: Boolean(data.archived),
            order: typeof data.order === 'number' ? data.order : 0,
            startedAtMs: typeof data.startedAtMs === 'number' ? data.startedAtMs : 0,
            pendingAtMs: typeof data.pendingAtMs === 'number' ? data.pendingAtMs : 0,
            completedAtMs: typeof data.completedAtMs === 'number' ? data.completedAtMs : 0,
            archivedAtMs: typeof data.archivedAtMs === 'number' ? data.archivedAtMs : 0,
            createdAtMs: toMs(data.createdAt),
            updatedAtMs: toMs(data.updatedAt),
          };
        });
        setTasks(loaded);
        setSyncing(false);
      },
      (error) => {
        setSyncing(false);
        handleFirestoreError(error, OperationType.LIST, tasksPath);
      }
    );

    const prefPath = `users/${cloudUid}/preferences/layout`;
    const unsubPrefs = onSnapshot(
      doc(db, 'users', cloudUid, 'preferences', 'layout'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setPreferences((prev) =>
            sanitizePreferences({
              ...prev,
              layoutMode: data.layoutMode === 'manual' ? 'manual' : 'auto',
              windowWidth:
                typeof data.windowWidth === 'number' ? data.windowWidth : prev.windowWidth,
              windowHeight:
                typeof data.windowHeight === 'number' ? data.windowHeight : prev.windowHeight,
              manualTasksRatio:
                typeof data.manualTasksRatio === 'number'
                  ? data.manualTasksRatio
                  : prev.manualTasksRatio,
              manualMiddleRatio:
                typeof data.manualMiddleRatio === 'number'
                  ? data.manualMiddleRatio
                  : prev.manualMiddleRatio,
              manualOngoingSubRatio:
                typeof data.manualOngoingSubRatio === 'number'
                  ? data.manualOngoingSubRatio
                  : prev.manualOngoingSubRatio,
              theme: data.theme === 'dark' ? 'dark' : 'light',
              showArchived: Boolean(data.showArchived),
            })
          );
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, prefPath);
      }
    );

    return () => {
      unsubTasks();
      unsubPrefs();
    };
  }, [authReady, cloudUid]);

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

        if (cloudUid) {
          if (prefSaveTimerRef.current) {
            window.clearTimeout(prefSaveTimerRef.current);
          }
          prefSaveTimerRef.current = window.setTimeout(async () => {
            const prefPath = `users/${cloudUid}/preferences/layout`;
            try {
              await setDoc(doc(db, 'users', cloudUid, 'preferences', 'layout'), {
                ownerId: cloudUid,
                ...next,
                updatedAt: serverTimestamp(),
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.WRITE, prefPath);
            }
          }, 700);
        }
        return next;
      });
    },
    [cloudUid]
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

      const newTask: RiseTask = {
        id,
        ownerId: cloudUid ?? 'local',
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

      if (!cloudUid) {
        setTasks((prev) => {
          const updated = [newTask, ...prev];
          void idbSaveTasks(updated);
          return updated;
        });
        return;
      }

      const path = `users/${cloudUid}/tasks/${id}`;
      try {
        await setDoc(doc(db, 'users', cloudUid, 'tasks', id), {
          ownerId: cloudUid,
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [cloudUid, tasks]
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

      if (!cloudUid) {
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
          void idbSaveTasks(updated);
          return updated;
        });
        return;
      }

      const path = `users/${cloudUid}/tasks/${taskId}`;
      try {
        await updateDoc(doc(db, 'users', cloudUid, 'tasks', taskId), {
          title: nextTitle,
          notes: nextNotes,
          priority: nextPriority,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [cloudUid, tasks]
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
        targetStage === 'pending'
          ? existing.pendingAtMs || now
          : existing.pendingAtMs;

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

      const applyLocalOrCloud = async (payload: typeof stageUpdate) => {
        if (!cloudUid) {
          setTasks((prev) => {
            const updated = prev.map((t) =>
              t.id === taskId ? { ...t, ...payload, updatedAtMs: Date.now() } : t
            );
            void idbSaveTasks(updated);
            return updated;
          });
          return;
        }
        const path = `users/${cloudUid}/tasks/${taskId}`;
        try {
          await updateDoc(doc(db, 'users', cloudUid, 'tasks', taskId), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
        }
      };

      await applyLocalOrCloud(stageUpdate);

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
            await applyLocalOrCloud({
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
    [cloudUid, scheduleUndo, tasks]
  );

  const toggleArchiveTask = useCallback(
    async (taskId: string, archived: boolean) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing || existing.stage !== 'completed') return;

      const now = Date.now();
      const nextArchivedAtMs = archived ? now : 0;

      const apply = async (nextArchived: boolean, nextAtMs: number) => {
        if (!cloudUid) {
          setTasks((prev) => {
            const updated = prev.map((t) =>
              t.id === taskId
                ? { ...t, archived: nextArchived, archivedAtMs: nextAtMs, updatedAtMs: Date.now() }
                : t
            );
            void idbSaveTasks(updated);
            return updated;
          });
          return;
        }
        const path = `users/${cloudUid}/tasks/${taskId}`;
        try {
          await updateDoc(doc(db, 'users', cloudUid, 'tasks', taskId), {
            archived: nextArchived,
            archivedAtMs: nextAtMs,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, path);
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
    [cloudUid, scheduleUndo, tasks]
  );

  const archiveAllCompleted = useCallback(async () => {
    const targets = tasks.filter((t) => t.stage === 'completed' && !t.archived);
    if (targets.length === 0) return;
    const now = Date.now();

    if (!cloudUid) {
      setTasks((prev) => {
        const updated = prev.map((t) =>
          t.stage === 'completed' && !t.archived
            ? { ...t, archived: true, archivedAtMs: now, updatedAtMs: now }
            : t
        );
        void idbSaveTasks(updated);
        return updated;
      });
      return;
    }

    const batch = writeBatch(db);
    targets.forEach((t) => {
      batch.update(doc(db, 'users', cloudUid, 'tasks', t.id), {
        archived: true,
        archivedAtMs: now,
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${cloudUid}/tasks`);
    }
  }, [cloudUid, tasks]);

  const deleteTask = useCallback(
    async (taskId: string) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) return;

      if (!cloudUid) {
        setTasks((prev) => {
          const updated = prev.filter((t) => t.id !== taskId);
          void idbSaveTasks(updated);
          return updated;
        });
        scheduleUndo({
          label: `Deleted "${existing.title.slice(0, 28)}"`,
          restore: async () => {
            setTasks((prev) => {
              const updated = [existing, ...prev];
              void idbSaveTasks(updated);
              return updated;
            });
          },
        });
        return;
      }

      const path = `users/${cloudUid}/tasks/${taskId}`;
      try {
        await deleteDoc(doc(db, 'users', cloudUid, 'tasks', taskId));
        scheduleUndo({
          label: `Deleted "${existing.title.slice(0, 28)}"`,
          restore: async () => {
            await setDoc(doc(db, 'users', cloudUid, 'tasks', existing.id), {
              ownerId: cloudUid,
              title: existing.title,
              notes: existing.notes,
              stage: existing.stage,
              priority: existing.priority,
              archived: existing.archived,
              order: existing.order,
              startedAtMs: existing.startedAtMs,
              pendingAtMs: existing.pendingAtMs,
              completedAtMs: existing.completedAtMs,
              archivedAtMs: existing.archivedAtMs,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          },
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [cloudUid, scheduleUndo, tasks]
  );

  const importLocalDraftsToCloud = useCallback(async () => {
    if (!cloudUid) return;
    try {
      const localRes = await idbLoadTasks();
      const localList = (localRes.tasks || []).filter((t) => !t.id.startsWith('seed-'));
      if (localList.length === 0) return;

      const batch = writeBatch(db);
      localList.slice(0, 50).forEach((t) => {
        const cleanId = t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || generateTaskId();
        batch.set(doc(db, 'users', cloudUid, 'tasks', cleanId), {
          ownerId: cloudUid,
          title: sanitizeTitle(t.title) || 'Untitled task',
          notes: sanitizeNotes(t.notes || ''),
          stage: t.stage,
          priority: t.priority === 'high' ? 'high' : 'normal',
          archived: t.stage === 'completed' ? Boolean(t.archived) : false,
          order: typeof t.order === 'number' ? t.order : 1000,
          startedAtMs: Math.max(0, t.startedAtMs || 0),
          pendingAtMs: Math.max(0, t.pendingAtMs || 0),
          completedAtMs: Math.max(0, t.completedAtMs || 0),
          archivedAtMs: t.stage === 'completed' ? Math.max(0, t.archivedAtMs || 0) : 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setLocalDraftCount(0);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${cloudUid}/tasks`);
    }
  }, [cloudUid]);

  const loadSampleWorkflow = useCallback(async () => {
    if (!cloudUid) {
      const fresh = STARTER_SEED_TASKS.map((t) => ({
        ...t,
        id: generateTaskId(),
        ownerId: 'local',
      }));
      setTasks(fresh);
      void idbSaveTasks(fresh);
      return;
    }
    const batch = writeBatch(db);
    STARTER_SEED_TASKS.forEach((t) => {
      const id = generateTaskId();
      batch.set(doc(db, 'users', cloudUid, 'tasks', id), {
        ownerId: cloudUid,
        title: t.title,
        notes: t.notes,
        stage: t.stage,
        priority: t.priority,
        archived: t.archived,
        order: t.order,
        startedAtMs: t.startedAtMs,
        pendingAtMs: t.pendingAtMs,
        completedAtMs: t.completedAtMs,
        archivedAtMs: t.archivedAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${cloudUid}/tasks`);
    }
  }, [cloudUid]);

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOutUser();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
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
    user,
    authReady,
    isCloudMode: Boolean(cloudUid),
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
    handleSignIn,
    handleSignOut,
    dismissUndo,
  };
}
