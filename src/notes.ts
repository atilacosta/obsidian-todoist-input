import { TFile, TFolder, normalizePath, type Vault } from 'obsidian';
import type { TodoistTask } from './types';

const MANAGED_BEGIN = '<!-- todoist-input:begin -->';
const MANAGED_END = '<!-- todoist-input:end -->';

export async function ensureFolder(vault: Vault, folderPath: string): Promise<void> {
	const normalized = normalizePath(folderPath);
	if (!normalized) return;
	const folders = normalized.split('/');
	let current = '';
	for (const folder of folders) {
		current = current ? `${current}/${folder}` : folder;
		const existing = vault.getAbstractFileByPath(current);
		if (!existing) await vault.createFolder(current);
		else if (!(existing instanceof TFolder)) throw new Error(`${current} is a file, not a folder.`);
	}
}

export async function writeTaskCapture(vault: Vault, file: TFile, task: TodoistTask): Promise<void> {
	const existing = await vault.read(file);
	const managed = managedBlock(task);
	const next = replaceManagedBlock(existing, managed);
	if (next !== existing) await vault.modify(file, next);
}

export function newTaskNote(task: TodoistTask): string {
	const frontmatter = [
		'---',
		'todoist_input: true',
		`todoist_task_id: ${yamlString(task.id)}`,
		`todoist_project_id: ${yamlString(task.project_id)}`,
		'todoist_done: false',
		'---',
		'',
		`# ${task.content}`,
		'',
		managedBlock(task),
		'',
		'## Processing',
		'',
		'Add your AI output, links, decisions, or next actions here.',
		'',
	];
	return frontmatter.join('\n');
}

export function taskFileName(task: TodoistTask): string {
	const title = task.content
		.replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/[. ]+$/g, '')
		.slice(0, 80) || 'Untitled task';
	return `${title} -- ${task.id}.md`;
}

function replaceManagedBlock(content: string, replacement: string): string {
	const begin = content.indexOf(MANAGED_BEGIN);
	const end = content.indexOf(MANAGED_END);
	if (begin !== -1 && end > begin) {
		return `${content.slice(0, begin)}${replacement}${content.slice(end + MANAGED_END.length)}`;
	}
	return `${content.trimEnd()}\n\n${replacement}\n`;
}

function managedBlock(task: TodoistTask): string {
	const fields = [
		`**Todoist task:** ${task.content}`,
		`**Priority:** P${task.priority}`,
		`**Added:** ${task.added_at}`,
		`**Last updated in Todoist:** ${task.updated_at}`,
		task.due ? `**Due:** ${task.due.string} (${task.due.date})` : '',
		task.deadline ? `**Deadline:** ${task.deadline.date}` : '',
		task.labels.length ? `**Labels:** ${task.labels.map((label) => `#${label}`).join(' ')}` : '',
		'',
		task.description || '_No Todoist description._',
	].filter(Boolean);
	return [MANAGED_BEGIN, '> [!info] Todoist capture', ...fields, MANAGED_END].join('\n');
}

function yamlString(value: string): string {
	return JSON.stringify(value);
}
