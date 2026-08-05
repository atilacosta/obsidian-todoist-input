import { Notice, Plugin } from 'obsidian';
import { InputSettingsTab, DEFAULT_SETTINGS, type InputSettings } from './settings';
import { TodoistClient } from './todoist';
import { TodoistInputSync, type SyncReport } from './sync';

const INITIAL_SYNC_DELAY_MS = 5_000;
const AUTO_SYNC_CHECK_INTERVAL_MS = 60_000;

export default class TodoistInputPlugin extends Plugin {
	settings!: InputSettings;
	private syncer!: TodoistInputSync;
	private nextAutoSyncAt = 0;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.syncer = new TodoistInputSync(this);

		this.addSettingTab(new InputSettingsTab(this.app, this));
		this.addCommand({
			id: 'sync-project',
			name: 'Sync capture project',
			callback: async () => this.runSync(),
		});

		this.rescheduleAutoSync();
		const initialSync = window.setTimeout(() => {
			void this.runAutomaticSync(true);
		}, INITIAL_SYNC_DELAY_MS);
		this.register(() => window.clearTimeout(initialSync));
		this.registerInterval(window.setInterval(() => void this.runAutomaticSync(), AUTO_SYNC_CHECK_INTERVAL_MS));
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<InputSettings>,
		);
	}

	async saveSettings(): Promise<void> {
		const existing = (await this.loadData()) ?? {};
		await this.saveData({ ...existing, ...this.settings });
	}

	getTodoistClient(): TodoistClient {
		const token = this.app.secretStorage.getSecret(this.settings.todoistTokenSecret);
		if (!token) throw new Error('Choose a Todoist API token in the plugin settings first.');
		return new TodoistClient(token);
	}

	rescheduleAutoSync(): void {
		const interval = this.settings.syncIntervalMinutes;
		this.nextAutoSyncAt = interval > 0 ? Date.now() + interval * 60_000 : 0;
	}

	async runSync(showNotice = true): Promise<SyncReport | undefined> {
		try {
			const report = await this.syncer.sync();
			if (showNotice) new Notice(report.toNotice());
			return report;
		} catch (error) {
			if (showNotice) new Notice(`Todoist Input sync failed: ${errorMessage(error)}`, 10_000);
			return undefined;
		}
	}

	private async runAutomaticSync(force = false): Promise<void> {
		if (!this.canSyncAutomatically() || (!force && Date.now() < this.nextAutoSyncAt)) return;
		this.rescheduleAutoSync();
		await this.runSync(false);
	}

	private canSyncAutomatically(): boolean {
		return this.settings.syncIntervalMinutes > 0 && Boolean(this.settings.projectId && this.settings.todoistTokenSecret);
	}
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
