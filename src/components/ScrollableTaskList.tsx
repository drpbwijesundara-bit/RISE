import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { RiseTask, TaskPriority, WorkflowStage } from '../types/rise';
import { TaskRow } from './TaskRow';

interface ScrollableTaskListProps {
  stage: WorkflowStage;
  tasks: RiseTask[];
  emptyMessage: string;
  onContentHeightChange?: (stage: WorkflowStage, height: number) => void;
  onMoveStage: (taskId: string, stage: WorkflowStage) => void;
  onUpdateContent: (
    taskId: string,
    patch: { title?: string; notes?: string; priority?: TaskPriority }
  ) => void;
  onToggleArchive: (taskId: string, archived: boolean) => void;
  onDelete: (taskId: string) => void;
}

const VIRTUALIZE_THRESHOLD = 45;
const ESTIMATED_ROW_HEIGHT = 50;
const OVERSCAN_COUNT = 6;

export const ScrollableTaskList: React.FC<ScrollableTaskListProps> = ({
  stage,
  tasks,
  emptyMessage,
  onContentHeightChange,
  onMoveStage,
  onUpdateContent,
  onToggleArchive,
  onDelete,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const innerContentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!onContentHeightChange) return;
    const el = innerContentRef.current;
    if (!el) {
      onContentHeightChange(stage, 0);
      return;
    }

    const report = () => {
      onContentHeightChange(stage, Math.round(el.getBoundingClientRect().height));
    };

    report();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(report);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, [stage, tasks.length, onContentHeightChange]);

  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const taskId = e.dataTransfer.getData('text/plain');
    if (taskId) {
      onMoveStage(taskId, stage);
    }
  };

  const shouldVirtualize = tasks.length > VIRTUALIZE_THRESHOLD;

  const { visibleTasks, topPad, bottomPad } = useMemo(() => {
    if (!shouldVirtualize) {
      return { visibleTasks: tasks, topPad: 0, bottomPad: 0 };
    }
    const viewportHeight = containerRef.current?.clientHeight || 320;
    const startIdx = Math.max(0, Math.floor(scrollTop / ESTIMATED_ROW_HEIGHT) - OVERSCAN_COUNT);
    const visibleCount = Math.ceil(viewportHeight / ESTIMATED_ROW_HEIGHT) + OVERSCAN_COUNT * 2;
    const endIdx = Math.min(tasks.length, startIdx + visibleCount);

    return {
      visibleTasks: tasks.slice(startIdx, endIdx),
      topPad: startIdx * ESTIMATED_ROW_HEIGHT,
      bottomPad: Math.max(0, (tasks.length - endIdx) * ESTIMATED_ROW_HEIGHT),
    };
  }, [shouldVirtualize, tasks, scrollTop]);

  return (
    <div
      ref={containerRef}
      onScroll={shouldVirtualize ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex-1 min-h-0 overflow-y-auto overscroll-contain rise-scroll px-2 py-1.5 transition-colors duration-150 ${
        isDragOver
          ? 'bg-[#F0EEFF]/80 dark:bg-[#252746]/70 ring-1 ring-inset ring-[#5145E5]/40 dark:ring-[#8B80FF]/45'
          : ''
      }`}
    >
      {tasks.length === 0 ? (
        <div
          ref={innerContentRef}
          className="h-full min-h-[40px] flex items-center justify-center px-3 py-2 text-center"
        >
          <p className="text-[12px] leading-snug text-[#788399] dark:text-[#929FB4]">
            {emptyMessage}
          </p>
        </div>
      ) : (
        <div ref={innerContentRef} className="space-y-0.5">
          {topPad > 0 && <div style={{ height: topPad }} aria-hidden="true" />}
          {visibleTasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              onMoveStage={onMoveStage}
              onUpdateContent={onUpdateContent}
              onToggleArchive={onToggleArchive}
              onDelete={onDelete}
              onDragStart={handleDragStart}
            />
          ))}
          {bottomPad > 0 && <div style={{ height: bottomPad }} aria-hidden="true" />}
        </div>
      )}
    </div>
  );
};
