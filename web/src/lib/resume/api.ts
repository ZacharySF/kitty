import { api } from "../api";

type Query = Record<string, string | number>;

/** Ask a question; nothing changes. */
export function ask<T>(name: string, query: Query = {}): Promise<T> {
  const given = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])).toString();
  return api<T>(`/resume${name && `/${name}`}${given && `?${given}`}`);
}
/** Tell the server to do something. */
export const tell = <T>(name: string, body: object = {}): Promise<T> => api<T>(`/resume/${name}`, body);
export const pdfPath = (id: string): string => `/resume/pdf?id=${encodeURIComponent(id)}`;
