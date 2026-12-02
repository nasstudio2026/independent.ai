import React, { useState } from 'react';
import { CalendarClock, Play, Plus, Trash2 } from 'lucide-react';
import { apiFetch, readJsonSafe } from '../lib/api';
import type { ScheduledTask, UserProfile } from '../types';

interface ScheduledTasksViewProps {
  tasks: ScheduledTask[];
  token: string;
  onTaskCreated: (task: ScheduledTask) => void;
  onTaskUpdated: (task: ScheduledTask, user: UserProfile) => void;
  onTaskDeleted: (taskId: string) => void;
}

export function ScheduledTasksView({
  tasks,
  token,
  onTaskCreated,
  onTaskUpdated,
  onTaskDeleted,
}: ScheduledTasksViewProps) {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [cadence, setCadence] = useState('Daily');
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || creating) return;
    setError(null);
    setCreating(true);
    try {
      const res = await apiFetch(
        '/api/tasks',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title || 'Scheduled Prompt', prompt, cadence }),
        },
        token
      );
      const data = await readJsonSafe<{ task: ScheduledTask; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not create task.');
      onTaskCreated(data.task);
      setTitle('');
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRun(taskId: string) {
    setError(null);
    setRunningId(taskId);
    try {
      const res = await apiFetch(`/api/tasks/${taskId}/run`, { method: 'POST' }, token);
      const data = await readJsonSafe<{
        task: ScheduledTask;
        user: UserProfile;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not run task.');
      onTaskUpdated(data.task, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run task.');
    } finally {
      setRunningId(null);
    }
  }

  async function handleDelete(taskId: string) {
    try {
      await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' }, token);
      onTaskDeleted(taskId);
    } catch {
      // Ignore delete error
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#141414]">Scheduled tasks</h1>
        <p className="mt-1 text-sm text-[#6B7280]">
          Save recurring prompts and run them anytime with one click.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="p-5 bg-[#FAFAFA] border border-black/10 rounded-2xl space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Task name (e.g. Morning Briefing)"
            className="sm:col-span-2 px-3.5 py-2 text-sm bg-white border border-black/12 rounded-xl focus:outline-none focus:border-[#EA580C]"
          />
          <select
            value={cadence}
            onChange={(e) => setCadence(e.target.value)}
            className="px-3.5 py-2 text-sm bg-white border border-black/12 rounded-xl focus:outline-none focus:border-[#EA580C]"
          >
            <option value="Daily">Daily</option>
            <option value="Weekly">Weekly</option>
            <option value="Weekdays">Weekdays</option>
          </select>
        </div>

        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="What should Independent. run for this task?"
          className="w-full px-3.5 py-2 text-sm bg-white border border-black/12 rounded-xl focus:outline-none focus:border-[#EA580C] resize-none"
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating || !prompt.trim()}
            className="px-4 py-2 rounded-xl bg-[#141414] hover:bg-[#262626] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Saving...' : 'Create Task'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {error}
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="py-14 text-center border border-dashed border-black/12 rounded-2xl space-y-2">
          <CalendarClock className="w-8 h-8 text-[#9CA3AF] mx-auto" />
          <div className="text-sm font-medium text-[#141414]">No scheduled tasks yet</div>
          <p className="text-xs text-[#6B7280]">
            Create a recurring prompt above to automate summaries, ideas, or check-ins.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => (
            <div
              key={task.id}
              className="p-5 bg-white border border-black/10 rounded-2xl space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#141414]">{task.title}</div>
                  <div className="text-xs text-[#6B7280] mt-0.5">
                    {task.cadence} · Next run: {new Date(task.nextRunAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRun(task.id)}
                    disabled={runningId === task.id}
                    className="px-3 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>{runningId === task.id ? 'Running...' : 'Run now'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(task.id)}
                    aria-label={`Delete task ${task.title}`}
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-red-600 hover:bg-black/5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-[#374151]">{task.prompt}</p>

              {task.lastOutput && (
                <div className="p-3.5 bg-[#FAFAFA] border border-black/8 rounded-xl text-xs text-[#141414] whitespace-pre-wrap leading-relaxed">
                  {task.lastOutput}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
