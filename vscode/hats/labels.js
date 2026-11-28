// Folder labels, the part that does not need VS Code: what a workspace folder
// should be called, and which one to rename next. Kept apart from
// worktreeLabels.js so it can be tested with plain node.

const path = require('path');

const DEFAULT_FORMAT = '${repo}@${branch}';
const TOKEN = /(\$\{(?:repo|branch|folder)\})/;

/**
 * The repository's name, from git's common directory: the one directory every
 * worktree of a repository shares. A worktree's own folder is usually named
 * after its branch, so the name has to come from here.
 *
 *   /src/acme/.git   -> acme   (an ordinary clone, or a bare repo kept in .git)
 *   /src/acme/.bare  -> acme   (the other bare-container convention)
 *   /src/acme.git    -> acme   (a bare repo on its own)
 */
function repoName(commonDir) {
  const dir = String(commonDir || '').replace(/[\\/]+$/, '');
  if (!dir) return undefined;
  const base = path.basename(dir);
  const name = base.startsWith('.') ? path.basename(path.dirname(dir)) : base.replace(/\.git$/, '');
  return name || undefined;
}

/** Fill `${repo}`, `${branch}` and `${folder}` in. Anything else is literal. */
function formatLabel(format, info) {
  const label = String(format || DEFAULT_FORMAT)
    .split(TOKEN)
    .map((part) => (TOKEN.test(part) ? info[part.slice(2, -1)] ?? '' : part))
    .join('')
    .trim();
  return label || undefined;
}

/**
 * Whether `name` is this format filled in for the same repository on some
 * branch. That is how a label written by another window, or before the
 * window's own record of it was lost, is still recognised as ours to update.
 */
function wasFormatted(name, format, info) {
  const quote = (s) => String(s ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = String(format || DEFAULT_FORMAT)
    .trim()
    .split(TOKEN)
    .map((part) => {
      if (part === '${branch}') return '.+';
      return quote(TOKEN.test(part) ? info[part.slice(2, -1)] : part);
    })
    .join('');
  return new RegExp(`^${pattern}$`).test(name);
}

/**
 * The next folder to rename, as `{ index, name }`, or `undefined` when every
 * folder already reads as it should.
 *
 * One folder at a time on purpose: replacing a span of folders makes VS Code
 * write a `name` into the workspace file for every folder in the span, wanted
 * or not, where a single-folder call touches that folder's entry alone.
 *
 * `folders` is the workspace's folders in order, each `{ key, name, plain,
 * info }`: `plain` is the directory's own name, and `info` is `{ repo, branch,
 * folder }` for a git root and absent for anything else. `owned` maps a key to
 * the label last applied to it.
 *
 * A folder is only ever renamed when its name is one of ours: the plain name,
 * the label last applied, or this format filled in for another branch. A name
 * somebody typed is left alone. With labels turned off, ours go back to plain.
 */
function nextRename(folders, { enabled = true, format = DEFAULT_FORMAT, owned = {} } = {}) {
  for (let index = 0; index < folders.length; index++) {
    const { key, name, plain, info } = folders[index];
    const labelled = name === owned[key] || (!!info && wasFormatted(name, format, info));

    if (!enabled) {
      if (name !== plain && labelled) return { index, name: plain };
      continue;
    }

    if (!info) continue;
    const label = formatLabel(format, info);
    if (!label || name === label) continue;
    if (name === plain || labelled) return { index, name: label };
  }
  return undefined;
}

module.exports = { DEFAULT_FORMAT, repoName, formatLabel, wasFormatted, nextRename };
