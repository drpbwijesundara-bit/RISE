import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  GripVertical,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { RiseTask, TaskPriority, WorkflowStage } from '../types/rise';

interface TaskRowProps {
  task: RiseTask;
  onMoveStage: (taskId: string, stage: WorkflowStage) => void;
  onUpdateContent: (
    taskId: string,
    patch: { title?: string; notes?: string; priority?: TaskPriority }
  ) => void;
  onToggleArchive: (taskId: string, archived: boolean) => void;
  onDelete: (taskId: string) => void;
  onDragStart: (e: React.DragEvent, taskId: string) => void;
}

function formatShortTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isToday) return timeStr;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${timeStr}`;
}

function formatDuration(startMs: number, endMs: number): string {
  if (!startMs || !endMs || endMs <= startMs) return '';
  const mins = Math.round((endMs - startMs) / 60000);
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export const TaskRow: React.FC<TaskRowProps> = React.memo(
  ({ task, onMoveStage, onUpdateContent, onToggleArchive, onDelete, onDragStart }) => {
    const [expanded, setExpanded] = useState(false);
    const [draftTitle, setDraftTitle] = useState(task.title);
    const [draftNotes, setDraftNotes] = useState(task.notes);

    const handleToggleExpand = () => {
      if (!expanded) {
        setDraftTitle(task.title);
        setDraftNotes(task.notes);
      }
      setExpanded((prev) => !prev);
    };

    const handleSaveDetails = () => {
      const trimmed = draftTitle.trim();
      if (trimmed && (trimmed !== task.title || draftNotes !== task.notes)) {
        onUpdateContent(task.id, { title: trimmed, notes: draftNotes });
      }
    };

    const isCompleted = task.stage === 'completed';
    const durationLabel = isCompleted
      ? formatDuration(task.startedAtMs || task.createdAtMs, task.completedAtMs)
      : '';

    return (
      <div
        draggable
        onDragStart={(e) => onDragStart(e, task.id)}
        className={`group rounded-lg border transition-colors duration-150 ${
          expanded
            ? 'bg-[#F8F9FC] dark:bg-[#222D40] border-[#C9C2FF] dark:border-[#494680]'
            : 'bg-transparent border-transparent hover:bg-[#F8F9FC] dark:hover:bg-[#1C2636] hover:border-[#E5E8F0] dark:hover:border-[#2B374A]'
        }`}
      >
        <div className="flex items-start gap-2 px-2 py-2">
          <div
            className="mt-0.5 text-[#788399]/50 dark:text-[#929FB4]/40 group-hover:text-[#788399] dark:group-hover:text-[#929FB4] cursor-grab active:cursor-grabbing shrink-0"
            aria-hidden="true"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </div>

          <button
            type="button"
            onClick={handleToggleExpand}
            className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5145E5] dark:focus-visible:ring-[#8B80FF] rounded"
          >
            <div className="flex items-baseline gap-1.5">
              {task.priority === 'high' && !isCompleted && (
                <Flag
                  className="w-3 h-3 text-[#D99A32] dark:text-[#F0B44A] shrink-0 translate-y-[1px]"
                  aria-label="High priority"
                />
              )}
              <span
                className={`text-[13.5px] leading-snug font-medium break-words ${
                  isCompleted
                    ? 'line-through text-[#788399] dark:text-[#929FB4]'
                    : 'text-[#20283A] dark:text-[#EDF1F8]'
                }`}
              >
                {task.title}
              </span>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#788399] dark:text-[#929FB4] font-mono-tabular">
              {task.priority === 'high' && !isCompleted && (
                <>
                  <span className="text-[#D99A32] dark:text-[#F0B44A] font-sans font-medium">
                    High
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {task.stage === 'tasks' && (
                <span>Added {formatShortTime(task.createdAtMs)}</span>
              )}
              {task.stage === 'ongoing' && (
                <span>Started {formatShortTime(task.startedAtMs || task.updatedAtMs)}</span>
              )}
              {task.stage === 'pending' && (
                <span>Pending {formatShortTime(task.pendingAtMs || task.updatedAtMs)}</span>
              )}
              {isCompleted && (
                <>
                  <span>Done {formatShortTime(task.completedAtMs || task.updatedAtMs)}</span>
                  {durationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{durationLabel}</span>
                    </>
                  )}
                  {task.archived && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">Archived</span>
                    </>
                  )}
                </>
              )}
              {task.notes && !expanded && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans truncate max-w-[155px] text-[#788399] dark:text-[#929FB4]">
                    {task.notes}
                  </span>
                </>
              )}
            </div>
          </button>

          {/* Compact workflow actions colored by RISE workflow psychology */}
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            {task.stage === 'tasks' && (
              <button
                type="button"
                onClick={() => onMoveStage(task.id, 'ongoing')}
                title="Move to On Going"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-[#1D7F77] dark:text-[#38BDB1] bg-[#239B91]/10 dark:bg-[#239B91]/15 hover:bg-[#239B91]/20 dark:hover:bg-[#239B91]/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Start</span>
              </button>
            )}

            {task.stage === 'ongoing' && (
              <>
                <button
                  type="button"
                  onClick={() => onMoveStage(task.id, 'tasks')}
                  title="Return to Tasks"
                  aria-label="Return to Tasks"
                  className="p-1 text-[#788399] dark:text-[#929FB4] hover:text-[#34445F] dark:hover:text-[#EDF1F8] rounded-md hover:bg-[#E5E8F0]/70 dark:hover:bg-[#2B374A] transition-colors cursor-pointer opacity-80 group-hover:opacity-100"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onMoveStage(task.id, 'pending')}
                  title="Move to Pending Completion"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-[#B3781B] dark:text-[#F0B44A] bg-[#D99A32]/12 dark:bg-[#D99A32]/18 hover:bg-[#D99A32]/22 dark:hover:bg-[#D99A32]/28 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowDown className="w-3 h-3" />
                  <span>Pending</span>
                </button>
              </>
            )}

            {task.stage === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={() => onMoveStage(task.id, 'ongoing')}
                  title="Return to On Going"
                  aria-label="Return to On Going"
                  className="p-1 text-[#788399] dark:text-[#929FB4] hover:text-[#239B91] dark:hover:text-[#38BDB1] rounded-md hover:bg-[#E5E8F0]/70 dark:hover:bg-[#2B374A] transition-colors cursor-pointer opacity-80 group-hover:opacity-100"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onMoveStage(task.id, 'completed')}
                  title="Mark Completed"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-[#47755A] dark:text-[#7FB696] bg-[#65977A]/14 dark:bg-[#65977A]/20 hover:bg-[#65977A]/24 dark:hover:bg-[#65977A]/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>Complete</span>
                </button>
              </>
            )}

            {isCompleted && (
              <>
                <button
                  type="button"
                  onClick={() => onMoveStage(task.id, 'tasks')}
                  title="Reopen task back to Tasks"
                  className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded-md text-[#788399] dark:text-[#929FB4] hover:text-[#5145E5] dark:hover:text-[#8B80FF] hover:bg-[#E5E8F0]/80 dark:hover:bg-[#2B374A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reopen</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleArchive(task.id, !task.archived)}
                  title={task.archived ? 'Restore from archive' : 'Archive completed task'}
                  aria-label={task.archived ? 'Restore from archive' : 'Archive completed task'}
                  className="p-1 text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] rounded-md hover:bg-[#E5E8F0]/80 dark:hover:bg-[#2B374A] transition-colors cursor-pointer"
                >
                  {task.archived ? (
                    <ArchiveRestore className="w-3.5 h-3.5" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleToggleExpand}
              aria-label={expanded ? 'Collapse task details' : 'Inspect and edit task'}
              className="p-1 text-[#788399] dark:text-[#929FB4] hover:text-[#20283A] dark:hover:text-[#EDF1F8] rounded-md hover:bg-[#E5E8F0]/80 dark:hover:bg-[#2B374A] transition-colors cursor-pointer"
            >
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Inline Task Inspection & Editing Drawer */}
        {expanded && (
          <div className="px-3 pb-3 pt-1.5 border-t border-[#E5E8F0] dark:border-[#2B374A] space-y-2.5">
            <div>
              <label className="block text-[11px] font-medium text-[#788399] dark:text-[#929FB4] mb-1">
                Task title
              </label>
              <input
                type="text"
                value={draftTitle}
                maxLength={200}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={handleSaveDetails}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSaveDetails();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#171E2B] border border-[#E5E8F0] dark:border-[#2B374A] rounded-md text-[#20283A] dark:text-[#EDF1F8] focus:outline-none focus:ring-2 focus:ring-[#5145E5] dark:focus:ring-[#8B80FF]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#788399] dark:text-[#929FB4] mb-1">
                Notes
              </label>
              <textarea
                value={draftNotes}
                maxLength={800}
                rows={2}
                placeholder="Add context, links, or next detail..."
                onChange={(e) => setDraftNotes(e.target.value)}
                onBlur={handleSaveDetails}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#171E2B] border border-[#E5E8F0] dark:border-[#2B374A] rounded-md text-[#20283A] dark:text-[#EDF1F8] placeholder:text-[#788399] dark:placeholder:text-[#929FB4] focus:outline-none focus:ring-2 focus:ring-[#5145E5] dark:focus:ring-[#8B80FF] resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateContent(task.id, {
                      priority: task.priority === 'high' ? 'normal' : 'high',
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                    task.priority === 'high'
                      ? 'border-[#D99A32]/50 bg-[#D99A32]/12 text-[#B3781B] dark:text-[#F0B44A]'
                      : 'border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:bg-white dark:hover:bg-[#171E2B]'
                  }`}
                >
                  <Flag className="w-3 h-3" />
                  <span>{task.priority === 'high' ? 'High priority' : 'Normal priority'}</span>
                </button>

                {isCompleted && (
                  <button
                    type="button"
                    onClick={() => onMoveStage(task.id, 'ongoing')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-[#E5E8F0] dark:border-[#2B374A] text-[#788399] dark:text-[#929FB4] hover:text-[#239B91] dark:hover:text-[#38BDB1] hover:bg-white dark:hover:bg-[#171E2B] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reopen to On Going</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onDelete(task.id)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-md transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </button>
            </div>

            {isCompleted && (
              <div className="text-[11px] text-[#788399] dark:text-[#929FB4] font-mono-tabular flex flex-wrap gap-x-3 gap-y-0.5 pt-1 border-t border-[#E5E8F0]/70 dark:border-[#2B374A]/70">
                <span>Created {formatShortTime(task.createdAtMs)}</span>
                {task.startedAtMs > 0 && <span>Started {formatShortTime(task.startedAtMs)}</span>}
                {task.pendingAtMs > 0 && <span>Pending {formatShortTime(task.pendingAtMs)}</span>}
                {task.completedAtMs > 0 && (
                  <span>Completed {formatShortTime(task.completedAtMs)}</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

TaskRow.displayName = 'TaskRow';
