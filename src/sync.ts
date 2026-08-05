import { TFile, normalizePath } from 'obsidian';
import type TodoistInputPlugin from './main';
import { ensureFolder, newTaskNote, taskFileName, writeTaskCapture } from './notes';
import type { TodoistClient } from './todoist';
import type { PluginData, TodoistTask, TrackedTask } from './types';

const COMPLETION_HISTORY_OVERLAP_MS = 2 * 60 * 1000;
const MAX_COMPLETION_HISTORY_WINDOW_MS = 89 * 24 * 60 * 60 * 1000;

export class SyncReport {
	imported = 0;
	refreshed = 0;
	closedLocally = 0;
	completedRemotely = 0;
	completionFailures = 0;
	missingFromProject = 0;

	toNotice(): string {
		const parts = [
			`${this.imported} imported`,
			`${this.refreshed} refreshed`,
			`${this.closedLocally} archived after local completion`,
			`${this.completedRemotely} archived after Todoist completion`,
		];
		if (this.completionFailures) parts.push(`${this.completionFailures} completion retry pending`);
		if (this.missingFromProject) parts.push(`${this.missingFromProject} no longer in source project`);
		return `Todoist Input: ${parts.join(', ')}.`;
	}
}

export class TodoistInputSync {
	private running: Promise<SyncReport> | undefined;
	private trackedTasks: Record<string, TrackedTask> = {};
	private lastCompletionHistoryCheckAt: string | undefined;

	constructor(private readonly plugin: TodoistInputPlugin) {}

	async sync(): Promise<SyncReport> {
		if (!this.running) {
			this.running = this.performSync().finally(() => {
				this.running = undefined;
			});
		}
		return this.running;
	}

	private async performSync(): Promise<SyncReport> {
		this.validateSettings();
		await this.loadState();
		const client = this.plugin.getTodoistClient();
		const report = new SyncReport();

		await this.pushLocalCompletions(client, report);

		const activeTasks = await client.getProjectTasks(this.plugin.settings.projectId);
		const activeIds = new Set(activeTasks.map((task) => task.id));
		await this.importAndRefresh(activeTasks, report);

		const checkedAt = new Date().toISOString();
		const completedTasks = await client.getCompletedProjectTasks(
			this.plugin.settings.projectId,
			this.completionHistoryStart(checkedAt),
			checkedAt,
		);
		const completedIds = new Set(completedTasks.map((task) => task.id));
		await this.archiveExternallyCompletedTasks(completedIds, report);
		this.reportTasksMissingFromProject(activeIds, completedIds, report);

		this.lastCompletionHistoryCheckAt = checkedAt;
		await this.persistState();
		return report;
	}

	private async pushLocalCompletions(
		client: TodoistClient,
		report: SyncReport,
	): Promise<void> {
		for (const [taskId, tracked] of Object.entries(this.trackedTasks)) {
			if (!this.belongsToConfiguredProject(tracked) || tracked.completedAt) continue;
			const file = this.fileForTrackedTask(tracked);
			if (!file || !this.isMarkedDone(file)) continue;
			try {
				await client.closeTask(taskId);
				await this.archiveTask(taskId, file, new Date().toISOString());
				report.closedLocally++;
			} catch {
				report.completionFailures++;
			}
		}
	}

	private async importAndRefresh(tasks: TodoistTask[], report: SyncReport): Promise<void> {
		await ensureFolder(this.plugin.app.vault, this.plugin.settings.inboxFolder);
		for (const task of tasks) {
			const trackedFile = this.fileForTrackedTask(this.trackedTasks[task.id]);
			if (trackedFile) {
				await this.ensureTaskFrontmatter(trackedFile, task);
				await writeTaskCapture(this.plugin.app.vault, trackedFile, task);
				report.refreshed++;
				this.trackTask(task, trackedFile.path);
				continue;
			}

			const path = this.taskPath(task);
			const existing = this.plugin.app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				if (!this.isTodoistInputFile(existing)) {
					throw new Error(`Refusing to overwrite existing file: ${path}`);
				}
				await this.ensureTaskFrontmatter(existing, task);
				await writeTaskCapture(this.plugin.app.vault, existing, task);
				this.trackTask(task, existing.path);
				report.refreshed++;
				continue;
			}

			const created = await this.plugin.app.vault.create(path, newTaskNote(task));
			this.trackTask(task, created.path);
			report.imported++;
		}
	}

	private async archiveExternallyCompletedTasks(completedIds: Set<string>, report: SyncReport): Promise<void> {
		for (const taskId of completedIds) {
			const tracked = this.trackedTasks[taskId];
			if (!tracked || !this.belongsToConfiguredProject(tracked) || tracked.completedAt) continue;
			const file = this.fileForTrackedTask(tracked);
			if (!file) continue;
			await this.markDone(file);
			await this.archiveTask(taskId, file, new Date().toISOString());
			report.completedRemotely++;
		}
	}

	private reportTasksMissingFromProject(
		activeIds: Set<string>,
		completedIds: Set<string>,
		report: SyncReport,
	): void {
		for (const [taskId, tracked] of Object.entries(this.trackedTasks)) {
			if (!this.belongsToConfiguredProject(tracked) || tracked.completedAt) continue;
			if (activeIds.has(taskId) || completedIds.has(taskId)) continue;
			if (this.fileForTrackedTask(tracked)) report.missingFromProject++;
		}
	}

	private async archiveTask(taskId: string, file: TFile, completedAt: string): Promise<void> {
		await ensureFolder(this.plugin.app.vault, this.plugin.settings.archiveFolder);
		const target = normalizePath(`${this.plugin.settings.archiveFolder}/${file.name}`);
		const existing = this.plugin.app.vault.getAbstractFileByPath(target);
		if (!existing) {
			await this.plugin.app.fileManager.renameFile(file, target);
		} else if (!(existing instanceof TFile) || existing !== file) {
			throw new Error(`Refusing to overwrite archive destination: ${target}`);
		}
		const previous = this.trackedTasks[taskId];
		this.trackedTasks[taskId] = {
			path: target,
			projectId: previous?.projectId ?? this.plugin.settings.projectId,
			lastSeenAt: completedAt,
			completedAt,
		};
	}

	private async markDone(file: TFile): Promise<void> {
		if (this.isMarkedDone(file)) return;
		await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
			frontmatter.todoist_done = true;
		});
	}

	private async ensureTaskFrontmatter(file: TFile, task: TodoistTask): Promise<void> {
		const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
		const needsMigration =
			frontmatter?.todoist_input !== true ||
			frontmatter.todoist_task_id !== task.id ||
			frontmatter.todoist_project_id !== task.project_id ||
			typeof frontmatter.todoist_done !== 'boolean' ||
			frontmatter.processing_status !== undefined ||
			frontmatter.todoist_sync_state !== undefined;
		if (!needsMigration) return;

		await this.plugin.app.fileManager.processFrontMatter(file, (properties) => {
			const wasDone = properties.todoist_done === true || properties.processing_status === 'done';
			properties.todoist_input = true;
			properties.todoist_task_id = task.id;
			properties.todoist_project_id = task.project_id;
			properties.todoist_done = wasDone;
			delete properties.processing_status;
			delete properties.todoist_sync_state;
			delete properties.todoist_completed_at;
		});
	}

	private isMarkedDone(file: TFile): boolean {
		return this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.todoist_done === true;
	}

	private isTodoistInputFile(file: TFile): boolean {
		return this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.todoist_input === true;
	}

	private fileForTrackedTask(tracked: TrackedTask | undefined): TFile | undefined {
		if (!tracked) return undefined;
		const file = this.plugin.app.vault.getAbstractFileByPath(tracked.path);
		return file instanceof TFile ? file : undefined;
	}

	private trackTask(task: TodoistTask, path: string): void {
		const previous = this.trackedTasks[task.id];
		this.trackedTasks[task.id] = {
			path,
			projectId: task.project_id,
			lastSeenAt: task.updated_at,
			completedAt: previous?.completedAt,
		};
	}

	private taskPath(task: TodoistTask): string {
		return normalizePath(`${normalizePath(this.plugin.settings.inboxFolder)}/${taskFileName(task)}`);
	}

	private belongsToConfiguredProject(tracked: TrackedTask): boolean {
		return !tracked.projectId || tracked.projectId === this.plugin.settings.projectId;
	}

	private completionHistoryStart(checkedAt: string): string {
		const earliest = Date.parse(checkedAt) - MAX_COMPLETION_HISTORY_WINDOW_MS;
		const prior = this.lastCompletionHistoryCheckAt ? Date.parse(this.lastCompletionHistoryCheckAt) : earliest;
		const start = Number.isNaN(prior) ? earliest : Math.max(earliest, prior - COMPLETION_HISTORY_OVERLAP_MS);
		return new Date(start).toISOString();
	}

	private validateSettings(): void {
		if (!this.plugin.settings.projectId) throw new Error('Choose a Todoist source project in the plugin settings.');
		if (!this.plugin.settings.inboxFolder) throw new Error('Set an inbox folder in the plugin settings.');
		if (!this.plugin.settings.archiveFolder) throw new Error('Set an archive folder in the plugin settings.');
	}

	private async loadState(): Promise<void> {
		if (Object.keys(this.trackedTasks).length || this.lastCompletionHistoryCheckAt) return;
		const data = ((await this.plugin.loadData()) ?? {}) as PluginData;
		this.trackedTasks = data.trackedTasks ?? {};
		this.lastCompletionHistoryCheckAt = data.lastCompletionHistoryCheckAt;
	}

	private async persistState(): Promise<void> {
		const data = ((await this.plugin.loadData()) ?? {}) as PluginData;
		data.trackedTasks = this.trackedTasks;
		data.lastCompletionHistoryCheckAt = this.lastCompletionHistoryCheckAt;
		await this.plugin.saveData({ ...data, ...this.plugin.settings });
	}
}
