# Todoist Input

Turn one Todoist project into a Markdown-based intake queue for Obsidian.

Each active Todoist task becomes one note in your vault. Todoist information lives in a small managed capture block; everything under `## Processing` belongs to you and is never overwritten.

## Workflow

1. Capture tasks in one Todoist project from mobile.
2. Todoist Input syncs shortly after Obsidian starts and then every 15 minutes by default.
3. On Friday, process the individual notes yourself or with an AI.
4. Leave a task open, or set `todoist_done: true` when the original capture is fully dealt with.
5. On the next sync, Todoist Input closes the Todoist task and moves its note to your archive folder—but only after Todoist confirms the completion.

For example:

```md
---
todoist_input: true
todoist_task_id: "6XGgmFVcrG5RRjVr"
todoist_project_id: "6XGgm6PHrGgMpCFX"
todoist_done: false
---

# Research a better note-taking workflow

> [!info] Todoist capture
> Current Todoist title, description, labels, priority, and dates appear here.

## Processing

- [ ] Compare Obsidian Bases and Dataview.
- [ ] Draft a weekly review template.
```

An AI that can edit vault files may write under `## Processing` and change only `todoist_done` to `true`. It must not change the Todoist IDs or the marker-bounded Todoist capture block.

## Setup

In **Settings → Community plugins → Todoist Input**:

1. Create or select a Todoist API token using Obsidian's Secret Storage selector.
2. Select the Todoist project used as your capture queue. Use **Reload projects** after saving the token.
3. Set the inbox and archive folders if the defaults do not suit your vault.
4. Set the automatic sync interval. `15` means every 15 minutes; `0` disables automatic sync.

Todoist API tokens are available from **Todoist → Settings → Integrations → Developer**. The plugin settings store only the selected secret name; Obsidian stores the token separately.

## Sync behaviour

Each sync runs in this order:

1. **Push local completions.** Every imported note marked `todoist_done: true` is closed in Todoist. A failed close leaves the note in place and retries at the next sync.
2. **Pull active tasks.** All active tasks from the selected source project are imported or refreshed. Files are matched by stable Todoist task ID, so title changes do not create duplicates.
3. **Reconcile direct Todoist completions.** Tasks completed in Todoist are detected through Todoist completion history, marked `todoist_done: true`, and archived locally.

If a task leaves the source project without being completed—for example, it is moved elsewhere—the plugin preserves the local note and reports it in the sync summary. It never silently deletes your work.

The plugin intentionally does not create downstream Todoist tasks from AI-derived action items. It handles the original capture note only.

No telemetry is collected. The only network traffic is synchronization with `https://api.todoist.com`; vault contents are never sent to Todoist.

## Development

Requires Node.js 18+ and npm.

```sh
npm install
npm run dev
```

For a release build:

```sh
npm run build
npm run lint
```

Copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/todoist-input/`, reload Obsidian, and enable the plugin. The plugin requires Obsidian 1.11.4 or newer because it uses Secret Storage.
