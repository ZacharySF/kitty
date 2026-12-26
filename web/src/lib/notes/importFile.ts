import { api, type TaskRecord } from "../api";

/** What the server takes a file's bytes as. */
export function base64(file: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(",")[1]);
    reader.onerror = () => fail(new Error("This file cannot be read."));
    reader.readAsDataURL(file);
  });
}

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
