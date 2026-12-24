import { api, type TaskRecord } from "../api";

/** Waits for a local import the server runs as a task, and gives its result. */
export async function awaitImport<T>(started: { task: TaskRecord }): Promise<T> {
  let task = started.task;
  while (task.status === "running") {
    await new Promise((resolve) => setTimeout(resolve, 500));
    task = await api<TaskRecord>(`/tasks/${task.id}`);
  }
  if (task.status !== "completed") throw new Error(task.error ?? "Local import failed");
  return task.result as T;
}
