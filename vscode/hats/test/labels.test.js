// Run with: node --test vscode/hats/test/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { repoName, formatLabel, wasFormatted, nextRename } = require('../labels');

const FORMAT = '${repo}@${branch}';

/** A workspace folder as nextRename sees it. */
function folder(plain, name, branch, repo = 'acme') {
  return {
    key: `file:///src/${repo}/${plain}`,
    name: name ?? plain,
    plain,
    info: branch ? { repo, branch, folder: plain } : undefined,
  };
}

test('repoName reads the repository from the common directory', () => {
  assert.equal(repoName('/src/acme/.git'), 'acme');
  assert.equal(repoName('/src/acme/.git/'), 'acme');
  assert.equal(repoName('/src/acme/.bare'), 'acme');
  assert.equal(repoName('/src/acme.git'), 'acme');
  assert.equal(repoName('/src/acme'), 'acme');
  assert.equal(repoName(''), undefined);
  assert.equal(repoName(undefined), undefined);
});

test('formatLabel fills the three tokens and leaves the rest alone', () => {
  const info = { repo: 'acme', branch: 'feature/login', folder: 'login' };
  assert.equal(formatLabel(FORMAT, info), 'acme@feature/login');
  assert.equal(formatLabel('${folder} [${branch}] ${other}', info), 'login [feature/login] ${other}');
  assert.equal(formatLabel('', info), 'acme@feature/login');
  assert.equal(formatLabel('  ', info), undefined);
});

test('wasFormatted recognises the same repository on another branch', () => {
  const info = { repo: 'acme', branch: 'main', folder: 'main' };
  assert.equal(wasFormatted('acme@feature/login', FORMAT, info), true);
  assert.equal(wasFormatted('acme@main', FORMAT, info), true);
  assert.equal(wasFormatted('other@main', FORMAT, info), false);
  assert.equal(wasFormatted('notes', FORMAT, info), false);
  // The repository's name is matched literally, not as a pattern.
  assert.equal(wasFormatted('aXme@main', FORMAT, { ...info, repo: 'a.me' }), false);
});

test('nothing to do when every label is already right', () => {
  const folders = [folder('main', 'acme@main', 'main'), folder('docs')];
  assert.equal(nextRename(folders, { format: FORMAT }), undefined);
});

test('a plain git root gets its label, the first folder included', () => {
  const folders = [folder('main', undefined, 'main'), folder('feature', undefined, 'feature')];
  assert.deepEqual(nextRename(folders, { format: FORMAT }), { index: 0, name: 'acme@main' });
});

test('one folder at a time, in order', () => {
  const folders = [folder('main', 'acme@main', 'main'), folder('feature', undefined, 'feature')];
  assert.deepEqual(nextRename(folders, { format: FORMAT }), { index: 1, name: 'acme@feature' });
});

test('a folder that is not a git root is left alone', () => {
  assert.equal(nextRename([folder('docs'), folder('notes', 'My notes')], { format: FORMAT }), undefined);
});

test('a label follows the branch', () => {
  const folders = [folder('wt', 'acme@old', 'new')];
  assert.deepEqual(nextRename(folders, { format: FORMAT }), { index: 0, name: 'acme@new' });
});

test('a name typed by hand is never overwritten', () => {
  const folders = [folder('main', 'The main one', 'main')];
  assert.equal(nextRename(folders, { format: FORMAT }), undefined);
});

test('a changed format replaces the label applied under the old one', () => {
  const folders = [folder('main', 'acme@main', 'main')];
  const owned = { [folders[0].key]: 'acme@main' };
  assert.deepEqual(nextRename(folders, { format: '${repo} (${branch})', owned }), {
    index: 0,
    name: 'acme (main)',
  });
  // Without the record there is nothing to say the old label was ours.
  assert.equal(nextRename(folders, { format: '${repo} (${branch})' }), undefined);
});

test('turning labels off puts ours back and leaves the rest', () => {
  const folders = [
    folder('main', 'acme@main', 'main'),
    folder('feature', 'Typed by hand', 'feature'),
    folder('docs'),
  ];
  assert.deepEqual(nextRename(folders, { enabled: false, format: FORMAT }), { index: 0, name: 'main' });

  folders[0].name = 'main';
  assert.equal(nextRename(folders, { enabled: false, format: FORMAT }), undefined);
});

test('turning labels off restores from the record when git has not loaded', () => {
  const folders = [{ key: 'file:///src/acme/main', name: 'acme@main', plain: 'main' }];
  const owned = { 'file:///src/acme/main': 'acme@main' };
  assert.deepEqual(nextRename(folders, { enabled: false, owned }), { index: 0, name: 'main' });
});

test('a detached HEAD is labelled with whatever stands in for the branch', () => {
  const folders = [folder('wt', undefined, 'da813a6')];
  assert.deepEqual(nextRename(folders, { format: FORMAT }), { index: 0, name: 'acme@da813a6' });
});
