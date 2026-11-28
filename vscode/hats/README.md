# hats for VS Code

Keeps a window's VS Code profile in step with the hat its folder belongs to.

Each hat has a VS Code profile of the same name, created by `hats` with its own
`settings.json` and everything else, extensions included, shared with the
default profile. VS Code remembers which profile a folder was last opened with,
so this extension only has to notice when the two disagree.

## What it does

- Shows the window's hat in the status bar, highlighted when it does not match
  the folder's.
- Offers to switch profile when a folder asks for a different hat.
- Warns whenever a hat is detected (a `.hat` file in the folder, a `hats.hat`
  setting, or an active hat in the environment), pointing at VS Code's profile
  manager for creating and managing the hat's profile.
- Says when a hat has no profile yet, and how to create one.
- Labels the folders of a multi-root workspace `repo@branch`, and keeps the
  label in step with the branch. This one has nothing to do with hats; see
  [Folder labels](#folder-labels).

## Setting up a folder

Put the hat in the folder's `.vscode/settings.json`:

```json
{
  "hats.hat": "acme"
}
```

Opening that folder under another profile offers **Switch Profile...**. Once
picked, VS Code reopens the folder with that profile from then on, and opening
it with `code` from a shell wearing the hat does the same without asking.

## Why it cannot switch on its own

VS Code has no extension API for profiles. The command that switches them takes
no argument and always shows its own picker, so a profile is always chosen by
the person, never by an extension. Creating a profile is hats' job, and can
only be done while VS Code is closed: VS Code keeps its profile list in memory
and rewrites it whenever anything changes.

## Folder labels

A workspace folder is listed under its directory's name. Keep a repository as
a bare clone with a worktree per branch and that name is the branch, so a
workspace holding `acme/main`, `tools/main` and `acme/login` reads `main`,
`main`, `login`, and nothing says which repository is which.

In a multi-root workspace the extension renames each folder that is the root
of a git repository to its repository and branch:

| Folder | Shown as |
| --- | --- |
| `acme/main` | `acme@main` |
| `acme/login`, on `feature/login` | `acme@feature/login` |
| `tools/main`, HEAD detached | `tools@3f9c2ab` |

It happens when the workspace opens, when a folder is added, and when a
folder's branch changes, whether the checkout was made in VS Code or in a
terminal (the second takes a few seconds: it waits on VS Code's own git to
notice). The repository is named after the directory its worktrees share, so
the name is right however the worktree's own folder is called.

| Setting | Default | |
| --- | --- | --- |
| `hats.worktreeLabels.enabled` | `true` | Turn off to put every folder back to its own name. |
| `hats.worktreeLabels.format` | `${repo}@${branch}` | The label. Also takes `${folder}`, the folder's own name. |

**What it leaves alone.** A folder that is not a git root, including a
subdirectory of a repository. A folder whose name you typed yourself, unless it
has the label's own shape (`acme@anything`). A window with a single folder
open, which has no label to change.

Worth knowing:

- The label is the folder's `name` in the `.code-workspace` file, so a
  workspace file kept in git shows a diff when a branch changes. Turning the
  labels off writes the plain name back; it cannot remove the `name` key.
- `${workspaceFolder:name}` in a `launch.json` or `tasks.json` refers to a
  folder by this name, and stops resolving when the name changes. Refer to
  such a folder by a name that does not move, or turn the labels off for that
  workspace.

## Commands

| Command | Does |
| --- | --- |
| `hats: Switch Profile...` | Opens VS Code's profile picker |
| `hats: Set This Profile's Hat...` | Records which hat this profile is for, for a profile made by hand |
| `hats: Re-apply Folder Labels` | Works the folder labels out again, for a repository that was moved or renamed |

## Installing

Each hats release attaches the packaged extension as `hats-<version>.vsix`;
install it with `code --install-extension hats-<version>.vsix`. It goes into
the default profile, which every hat profile shares its extensions with. A
marketplace listing is planned.
