// 準備タスクの API（backend の PrepTaskController と同じ形）。#54
// どの操作も、返事は「その活動のタスク全部」。画面は丸ごと入れ替える。
import { request } from './client';

export type PrepTask = {
  id: number;
  activityId: number;
  content: string;
  done: boolean;
  version: number;
};

export function listTasks(activityId: number): Promise<PrepTask[]> {
  return request<PrepTask[]>('GET', `/api/activities/${activityId}/tasks`);
}

export function addTask(activityId: number, content: string): Promise<PrepTask[]> {
  return request<PrepTask[]>('POST', `/api/activities/${activityId}/tasks`, { content });
}

export function editTask(id: number, version: number, content: string): Promise<PrepTask[]> {
  return request<PrepTask[]>('PUT', `/api/tasks/${id}`, { content, version });
}

export function changeTaskDone(id: number, version: number, done: boolean): Promise<PrepTask[]> {
  return request<PrepTask[]>('PUT', `/api/tasks/${id}/done`, { done, version });
}

export function deleteTask(id: number, version: number): Promise<PrepTask[]> {
  return request<PrepTask[]>('DELETE', `/api/tasks/${id}?version=${version}`);
}
