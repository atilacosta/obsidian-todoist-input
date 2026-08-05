import { requestUrl } from 'obsidian';
import type {
	TodoistCompletedTaskPage,
	TodoistProject,
	TodoistProjectPage,
	TodoistTask,
	TodoistTaskPage,
} from './types';

const API_URL = 'https://api.todoist.com/api/v1';

export class TodoistClient {
	constructor(private readonly token: string) {}

	async getProjectTasks(projectId: string): Promise<TodoistTask[]> {
		return this.getPaginatedResults<TodoistTask, TodoistTaskPage>('/tasks', { project_id: projectId });
	}

	async getProjects(): Promise<TodoistProject[]> {
		return this.getPaginatedResults<TodoistProject, TodoistProjectPage>('/projects');
	}

	async getCompletedProjectTasks(
		projectId: string,
		since: string,
		until: string,
	): Promise<TodoistTask[]> {
		const tasks: TodoistTask[] = [];
		let cursor: string | undefined;
		do {
			const query = new URLSearchParams({ project_id: projectId, since, until, limit: '200' });
			if (cursor) query.set('cursor', cursor);
			const response = await requestUrl({
				url: `${API_URL}/tasks/completed/by_completion_date?${query.toString()}`,
				headers: this.headers(),
			});
			const page = response.json as TodoistCompletedTaskPage;
			tasks.push(...page.items);
			cursor = page.next_cursor ?? undefined;
		} while (cursor);
		return tasks;
	}

	async closeTask(taskId: string): Promise<void> {
		await requestUrl({
			url: `${API_URL}/tasks/${encodeURIComponent(taskId)}/close`,
			method: 'POST',
			headers: this.headers(),
		});
	}

	private headers(): Record<string, string> {
		return { Authorization: `Bearer ${this.token}` };
	}

	private async getPaginatedResults<T, TPage extends { results: T[]; next_cursor?: string | null }>(
		endpoint: string,
		parameters: Record<string, string> = {},
	): Promise<T[]> {
		const results: T[] = [];
		let cursor: string | undefined;
		do {
			const query = new URLSearchParams({ ...parameters, limit: '200' });
			if (cursor) query.set('cursor', cursor);
			const response = await requestUrl({
				url: `${API_URL}${endpoint}?${query.toString()}`,
				headers: this.headers(),
			});
			const page = response.json as TPage;
			results.push(...page.results);
			cursor = page.next_cursor ?? undefined;
		} while (cursor);
		return results;
	}
}
