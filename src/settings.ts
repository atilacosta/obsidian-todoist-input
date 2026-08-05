import { App, Notice, PluginSettingTab, SecretComponent, Setting, normalizePath } from 'obsidian';
import type TodoistInputPlugin from './main';
import type { TodoistProject } from './types';

export interface InputSettings {
	todoistTokenSecret: string;
	projectId: string;
	inboxFolder: string;
	archiveFolder: string;
	syncIntervalMinutes: number;
}

export const DEFAULT_SETTINGS: InputSettings = {
	todoistTokenSecret: '',
	projectId: '',
	inboxFolder: 'Inbox/Todoist',
	archiveFolder: 'Archive/Todoist',
	syncIntervalMinutes: 15,
};

export class InputSettingsTab extends PluginSettingTab {
	private projects: TodoistProject[] = [];

	constructor(
		app: App,
		private readonly plugin: TodoistInputPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('p', {
			text: 'Syncs active tasks from one Todoist capture project into individual Markdown notes. No vault content is sent to Todoist.',
		});

		new Setting(containerEl)
			.setName('Todoist API token')
			.setDesc('Stored by Obsidian Secret Storage; settings retain only the secret name.')
			.addComponent((componentEl) =>
				new SecretComponent(this.app, componentEl)
					.setValue(this.plugin.settings.todoistTokenSecret)
					.onChange(async (value) => {
						this.plugin.settings.todoistTokenSecret = value;
						await this.saveAndReschedule();
					}),
			);

		new Setting(containerEl)
			.setName('Source project')
			.setDesc('The Todoist project used as your mobile capture queue.')
			.addDropdown((dropdown) => {
				dropdown.addOption('', 'Select a Todoist project');
				if (this.plugin.settings.projectId && !this.projects.some((project) => project.id === this.plugin.settings.projectId)) {
					dropdown.addOption(this.plugin.settings.projectId, `${this.plugin.settings.projectId} (saved project)`);
				}
				for (const project of this.projects) dropdown.addOption(project.id, project.name);
				dropdown.setValue(this.plugin.settings.projectId).onChange(async (value) => {
					this.plugin.settings.projectId = value;
					await this.saveAndReschedule();
				});
			});

		new Setting(containerEl)
			.setName('Available Todoist projects')
			.setDesc('Reload after choosing or updating the Todoist API token.')
			.addButton((button) =>
				button.setButtonText('Reload projects').onClick(async () => {
					await this.loadProjects();
					this.display();
				}),
			);

		this.pathSetting('Inbox folder', 'Where active Todoist task notes are created.', 'inboxFolder');
		this.pathSetting('Archive folder', 'Where notes move after Todoist confirms completion.', 'archiveFolder');

		new Setting(containerEl)
			.setName('Automatic sync interval')
			.setDesc('Minutes between refreshes. Set to 0 to disable automatic sync.')
			.addText((text) => {
				text.inputEl.type = 'number';
				text.inputEl.min = '0';
				text.setValue(String(this.plugin.settings.syncIntervalMinutes)).onChange(async (value) => {
					const minutes = Number.parseInt(value, 10);
					if (!Number.isInteger(minutes) || minutes < 0) return;
					this.plugin.settings.syncIntervalMinutes = minutes;
					await this.saveAndReschedule();
				});
			});

		new Setting(containerEl)
			.setName('Sync now')
			.setDesc('Pushes notes marked todoist_done, then imports and refreshes active Todoist tasks.')
			.addButton((button) =>
				button.setButtonText('Sync capture project').onClick(async () => {
					await this.plugin.runSync();
				}),
			);
	}

	private pathSetting(
		name: string,
		description: string,
		key: 'inboxFolder' | 'archiveFolder',
	): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(description)
			.addText((text) =>
				text.setValue(this.plugin.settings[key]).onChange(async (value) => {
					this.plugin.settings[key] = normalizePath(value.trim());
					await this.saveAndReschedule();
				}),
			);
	}

	private async loadProjects(): Promise<void> {
		try {
			this.projects = (await this.plugin.getTodoistClient().getProjects())
				.sort((first, second) => first.name.localeCompare(second.name));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			new Notice(`Could not load Todoist projects: ${message}`, 10_000);
		}
	}

	private async saveAndReschedule(): Promise<void> {
		await this.plugin.saveSettings();
		this.plugin.rescheduleAutoSync();
	}
}
