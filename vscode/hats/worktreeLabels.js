// Folder labels: in a multi-root workspace, call each git root `repo@branch`.
//
// A workspace folder is listed by its directory's name, and a worktree's
// directory is usually named after its branch, so three repositories' worth of
// worktrees read `main`, `main`, `main`. The Explorer has no hook for
// decorating a root, but a workspace folder has a display name, and removing a
// folder and adding it straight back under another name is the documented way
// to change it. So that is all this does: on every folder, repository or
// branch change it works out what each git root should be called and renames
// the ones that differ.
//
// Three things about that call shape the code, all measured on VS Code 1.148:
//
// - A name-only change does not restart the extension host, even for the
//   first folder; only a change of the first folder's URI does.
// - It fires onDidChangeWorkspaceFolders with `added` and `removed` both
//   empty, and a second call before that event is refused. Hence one rename,
//   then wait.
// - Replacing several folders in one call writes a `name` into the workspace
//   file for every one of them. Hence one folder per call.
//
// The names live in the workspace file, so they are there before git has
// loaded and they outlive the window.

const vscode = require('vscode');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { DEFAULT_FORMAT, repoName, nextRename } = require('./labels');

const SECTION = 'hats.worktreeLabels';
/** workspaceState: folder URI -> the label this window last gave it. */
const OWNED = 'hats.worktreeLabels.applied';
/** Coalesces the bursts git's state event comes in. */
const DEBOUNCE_MS = 250;
const CONFIRM_MS = 5000;

let log;
let context;
let git;
let timer;
let running = false;
let again = false;
/** Folder path -> its repository's name; the common directory never moves. */
const names = new Map();
/** Repositories whose state is already being listened to. */
const watched = new WeakSet();

/** Start labelling. Never throws: without git there is simply nothing to do. */
async function register(ctx, channel) {
  context = ctx;
  log = channel;

  context.subscriptions.push(
    vscode.commands.registerCommand('hats.relabelFolders', () => {
      names.clear();
      schedule(0);
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => schedule()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SECTION)) schedule();
    }),
  );

  try {
    const extension = vscode.extensions.getExtension('vscode.git');
    if (!extension) {
      log.appendLine('worktreeLabels: the built-in Git extension is not available');
    } else {
      const exports = extension.isActive ? extension.exports : await extension.activate();
      // Throws when git is disabled or not installed.
      git = exports.getAPI(1);
      git.repositories.forEach(watch);
      context.subscriptions.push(
        git.onDidOpenRepository((repository) => {
          watch(repository);
          schedule();
        }),
        git.onDidCloseRepository(() => schedule()),
      );
    }
  } catch (e) {
    log.appendLine(`worktreeLabels: git is not usable, so folders keep their names: ${e}`);
  }

  schedule(0);
}

/** A checkout shows up as a change to the repository's state. */
function watch(repository) {
  if (watched.has(repository)) return;
  watched.add(repository);
  context.subscriptions.push(repository.state.onDidChange(() => schedule()));
}

function schedule(delay = DEBOUNCE_MS) {
  clearTimeout(timer);
  timer = setTimeout(reconcile, delay);
}

/**
 * Rename folders until none is wrong. Only one of these runs at a time; a
 * trigger that arrives mid-run asks for one more pass instead.
 */
async function reconcile() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      // Bounded so that a rename VS Code accepts but does not keep cannot spin.
      const limit = (vscode.workspace.workspaceFolders?.length ?? 0) + 2;
      for (let i = 0; i < limit; i++) {
        const change = await plan();
        if (!change || !(await rename(change))) break;
      }
    } while (again);
  } catch (e) {
    log.appendLine(`worktreeLabels: ${e}`);
  } finally {
    running = false;
  }
}

/** The next rename to make, from the folders and repositories as they stand. */
async function plan() {
  const folders = vscode.workspace.workspaceFolders ?? [];
  // A single-folder window has no root label to change, and asking to rename
  // its folder would turn the window into an untitled workspace.
  if (!vscode.workspace.workspaceFile || !folders.length) return undefined;

  const settings = vscode.workspace.getConfiguration(SECTION);
  const seen = [];
  for (const folder of folders) {
    const plain = path.basename(folder.uri.fsPath);
    seen.push({
      key: folder.uri.toString(),
      name: folder.name,
      plain,
      info: await describe(folder, plain),
    });
  }
  return nextRename(seen, {
    enabled: settings.get('enabled', true),
    format: settings.get('format') || DEFAULT_FORMAT,
    owned: context.workspaceState.get(OWNED, {}),
  });
}

/**
 * `{ repo, branch, folder }` for a folder that is the root of a repository git
 * has open, and nothing for any other: a plain directory, a subdirectory of a
 * repository (whose name is already the useful one), or a repository git has
 * not reached yet, which is picked up when it opens.
 */
async function describe(folder, plain) {
  const repository = git?.getRepository(folder.uri);
  if (!repository || !samePath(repository.rootUri.fsPath, folder.uri.fsPath)) return undefined;

  const head = repository.state.HEAD;
  // A detached HEAD has no name; the commit says more than nothing would.
  const branch = head?.name || head?.commit?.slice(0, 7);
  const repo = await repositoryName(folder.uri.fsPath);
  return branch && repo ? { repo, branch, folder: plain } : undefined;
}

function samePath(a, b) {
  if (a === b) return true;
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

/** The repository a directory belongs to, named after its common directory. */
function repositoryName(dir) {
  if (!names.has(dir)) {
    names.set(
      dir,
      new Promise((resolve) => {
        // Relative to `dir` on older gits, absolute on newer: resolve() takes both.
        execFile(
          git.git.path,
          ['-C', dir, 'rev-parse', '--git-common-dir'],
          { timeout: 5000 },
          (err, stdout) => {
            if (err) {
              log.appendLine(`worktreeLabels: git rev-parse failed in ${dir}: ${err.message}`);
              names.delete(dir);
              resolve(undefined);
            } else {
              resolve(repoName(path.resolve(dir, stdout.trim())));
            }
          },
        );
      }),
    );
  }
  return names.get(dir);
}

/**
 * Rename one folder and wait for VS Code to confirm it. Resolves to whether
 * it took, so the caller stops rather than queueing a call that is refused.
 */
async function rename({ index, name }) {
  const folder = vscode.workspace.workspaceFolders[index];
  const key = folder.uri.toString();
  const plain = path.basename(folder.uri.fsPath);
  // VS Code renames this same object in place, so keep the old name for the log.
  const was = folder.name;

  const confirmed = new Promise((resolve) => {
    const listener = vscode.workspace.onDidChangeWorkspaceFolders(() => finish(true));
    const timeout = setTimeout(() => finish(false), CONFIRM_MS);
    function finish(value) {
      clearTimeout(timeout);
      listener.dispose();
      resolve(value);
    }
  });

  if (!vscode.workspace.updateWorkspaceFolders(index, 1, { uri: folder.uri, name })) {
    log.appendLine(`worktreeLabels: VS Code refused to rename ${was} to ${name}`);
    return false;
  }
  if (!(await confirmed)) {
    log.appendLine(`worktreeLabels: renaming ${was} to ${name} was never confirmed`);
    return false;
  }

  const owned = { ...context.workspaceState.get(OWNED, {}) };
  if (name === plain) delete owned[key];
  else owned[key] = name;
  // Folders that have left the workspace have nothing left to restore.
  const present = new Set((vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.toString()));
  for (const stale of Object.keys(owned)) {
    if (!present.has(stale)) delete owned[stale];
  }
  await context.workspaceState.update(OWNED, owned);

  log.appendLine(`worktreeLabels: ${was} -> ${name}`);
  return vscode.workspace.workspaceFolders?.[index]?.name === name;
}

module.exports = { register };
