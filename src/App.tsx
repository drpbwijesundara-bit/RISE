/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { RotateCcw, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RiseStickyWindow } from './components/RiseStickyWindow';
import { useRiseStore } from './lib/riseStore';

function RiseWorkspace() {
  const {
    workspaceId,
    isCloudMode,
    databaseConfigured,
    syncing,
    authError,
    localDraftCount,
    groupedTasks,
    preferences,
    undoEntry,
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
    refreshCloud,
    dismissUndo,
  } = useRiseStore();

  const isDark = preferences.theme === 'dark';

  return (
    <main
      className={`h-screen w-full overflow-hidden flex flex-col items-center justify-center p-2 sm:p-5 transition-colors duration-200 ${
        isDark
          ? 'desktop-canvas-dark text-[#EDF1F8]'
          : 'desktop-canvas-light text-[#20283A]'
      }`}
    >
      <RiseStickyWindow
        workspaceId={workspaceId}
        isCloudMode={isCloudMode}
        databaseConfigured={databaseConfigured}
        syncing={syncing}
        authError={authError}
        localDraftCount={localDraftCount}
        groupedTasks={groupedTasks}
        preferences={preferences}
        onUpdatePreferences={updatePreferences}
        onAddTask={addTask}
        onUpdateTaskContent={updateTaskContent}
        onMoveTaskToStage={moveTaskToStage}
        onToggleArchiveTask={toggleArchiveTask}
        onArchiveAllCompleted={archiveAllCompleted}
        onDeleteTask={deleteTask}
        onImportLocalDrafts={importLocalDraftsToCloud}
        onLoadSampleWorkflow={loadSampleWorkflow}
        onConnectWorkspace={connectWorkspace}
        onDisconnectWorkspace={disconnectWorkspace}
        onRefreshCloud={refreshCloud}
      />

      {undoEntry && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[#20283A] dark:bg-[#222D40] text-[#EDF1F8] border border-[#2B374A] shadow-lg text-xs"
        >
          <span className="truncate max-w-[260px]">{undoEntry.label}</span>
          <button
            type="button"
            onClick={() => {
              void undoEntry.restore().then(dismissUndo);
            }}
            className="inline-flex items-center gap-1 font-medium text-[#8B80FF] hover:text-[#C9C2FF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={dismissUndo}
            aria-label="Dismiss notification"
            className="text-[#929FB4] hover:text-[#EDF1F8] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RiseWorkspace />
    </ErrorBoundary>
  );
}
