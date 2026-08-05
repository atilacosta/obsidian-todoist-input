export interface TodoistTask {
	id: string;
	project_id: string;
	content: string;
	description: string;
	priority: number;
	labels: string[];
	added_at: string;
	updated_at: string;
	due?: {
		date: string;
		is_recurring: boolean;
		lang: string;
		string: string;
	} | null;
	deadline?: { date: string } | null;
}

export interface TodoistTaskPage {
	results: TodoistTask[];
	next_cursor?: string | null;
}

export interface TodoistProject {
	id: string;
	name: string;
}

export interface TodoistProjectPage {
	results: TodoistProject[];
	next_cursor?: string | null;
}

export interface TodoistCompletedTaskPage {
	items: TodoistTask[];
	next_cursor?: string | null;
}

export interface TrackedTask {
	path: string;
	projectId: string;
	lastSeenAt: string;
	completedAt?: string;
}

export interface PluginData {
	trackedTasks?: Record<string, TrackedTask>;
	lastCompletionHistoryCheckAt?: string;
}
