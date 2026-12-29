import { lessons, lessonKeys, lessonKey, attempt, listText } from './lessons.mjs';

const byId = id => document.getElementById(id);
const zh = document.documentElement.lang.startsWith('zh');
const local = (cn, en) => zh ? cn : en;
const answers = new Map();
const keys = lessonKeys;
let current;
let copyRequest = 0;

function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function pick(key, moveFocus = true) {
  if (location.hash !== '#' + key) history.pushState(null, '', '#' + key);
  show(key, moveFocus);
}

const switches = keys.map((key, index) => {
  const button = el('button', '');
  button.type = 'button';
  button.append(el('span', '0' + (index + 1)), local(...lessons[key].name));
  button.onclick = () => pick(key, false);
  byId('switcher').append(button);
  return button;
});

function show(key, moveFocus) {
  const item = lessons[key];
  const pos = keys.indexOf(key) + 1;
  byId('question').textContent = local(...item.question);
  byId('position').textContent = local('第 ' + pos + ' 题', 'Puzzle ' + pos) + '  /  ' + local(...item.name);
  byId('prompt').textContent = local(...item.prompt);
  byId('language').hash = key;
  byId('duplicateDemo').hidden = key !== 'duplicate';
  byId('choices').replaceChildren(...item.choices.map((choice, index) => {
    const button = el('button', '');
    button.type = 'button';
    button.append(el('span', String.fromCharCode(65 + index)), local(...choice.title));
    button.onclick = () => {
      answers.set(key, index);
      update(key);
      byId('resultArea').scrollIntoView({ block: 'nearest' });
    };
    return button;
  }));
  byId('exercise').hidden = false;
  document.querySelector('.step').hidden = false;
  update(key);
  if (moveFocus) byId('question').focus();
}

function renderPath(path, index) {
  const { item, key } = current;
  const row = el('div', '');
  const changed = path !== item.paths[index];
  const added = item.base && !item.base.includes(path);
  const number = el('span', added ? '+' : String(index + 1).padStart(2, '0'));
  number.setAttribute('aria-hidden', 'true');
  const code = el('code', '');
  if (key === 'bytes') {
    const [folder, file] = path.split('/');
    code.append(folder + '/', el('mark', file));
  } else if (key === 'compare' && path.includes('?')) {
    const [before, after] = path.split('?');
    code.append(before, el('mark', '?'), after);
  } else if (key === 'folder') {
    const [first, last] = path.split('/');
    code.append(el('mark', first), last ? '/' + last : '');
  } else {
    code.textContent = path;
  }
  if (changed || added) row.className = 'changed';
  row.append(number, code);
  if (added) row.append(el('small', local('新增', 'Added')));
  return row;
}

function update(key) {
  current = attempt(key, answers.get(key));
  const { item, choice, paths, report, solved, bytes } = current;
  clearCopy();
  const solvedKeys = new Set([...answers].filter(([id, option]) => attempt(id, option).solved).map(([id]) => id));
  const complete = solvedKeys.size;
  for (const [i, tab] of switches.entries()) {
    const done = solvedKeys.has(keys[i]);
    tab.setAttribute('aria-pressed', String(keys[i] === key));
    tab.classList.toggle('done', done);
    tab.firstElementChild.textContent = done ? '✓' : '0' + (i + 1);
  }
  byId('progress').textContent = local('已解答 ' + complete + ' / ' + keys.length, complete + ' / ' + keys.length + ' solved');
  byId('nextLesson').textContent = complete === keys.length
    ? local('重新练习 ↺', 'Start over ↺')
    : local('下一题 →', 'Next puzzle →');
  byId('nextLesson').onclick = () => {
    if (complete === keys.length) {
      answers.clear();
      return pick(keys[0]);
    }
    const start = keys.indexOf(key);
    const rest = [...keys.slice(start + 1), ...keys.slice(0, start)];
    pick(rest.find(k => !solvedKeys.has(k)) ?? rest[0]);
  };
  for (const [i, button] of [...byId('choices').children].entries()) {
    button.setAttribute('aria-pressed', String(choice === item.choices[i]));
  }
  byId('listTitle').textContent = item.base
    ? local('旧版 ' + item.base.length + ' 条 → 新版 ' + paths.length + ' 条', item.base.length + ' earlier → ' + paths.length + ' now')
    : choice ? local('试改后的路径', 'Preview') : local('原始路径', 'Original paths');
  byId('list').replaceChildren(...paths.map(renderPath));
  byId('reset').disabled = !choice;
  byId('reset').onclick = () => {
    answers.delete(key);
    update(key);
    byId('choices').firstElementChild.focus({ preventScroll: true });
  };
  const delta = report.comparison;
  let state = solved ? local('通过检查', 'All clear') : local('发现一项问题', 'One issue');
  if (delta) state = local('新增 ' + report.findings.length + ' 项，原有 ' + delta.ignored + ' 项',
    report.findings.length + ' new · ' + delta.ignored + ' existing');
  if (bytes !== null) state = bytes + ' / 255 ' + local('字节', 'bytes');
  if (report.findings[0]?.copies) state = local('同一路径出现 ' + report.findings[0].copies + ' 次', report.findings[0].copies + ' copies of one path');
  byId('resultArea').classList.toggle('solved', solved);
  byId('status').textContent = state;
  byId('rule').textContent = report.findings[0]?.rule ?? (delta ? local('仅看新增', 'New only') : '✓');
  byId('why').textContent = choice ? local(...choice.why) : local('选一种做法，看看检查结果怎么变。', 'Pick an option to see what changes.');
  byId('saveList').textContent = (item.base ? local('新版清单', 'New list') : local('下载清单', 'Save list')) + ' ↓';
  byId('saveBase').hidden = !item.base;
}

function clearCopy() {
  copyRequest++;
  byId('copyInfo').textContent = '';
  byId('fallback').hidden = true;
  byId('fallback').value = '';
}
async function copySample(value, source) {
  clearCopy();
  const request = copyRequest;
  try {
    await navigator.clipboard.writeText(value);
    if (request === copyRequest) byId('copyInfo').textContent = local('已复制', 'Copied');
  } catch {
    if (request !== copyRequest) return;
    const box = byId('fallback');
    box.hidden = false;
    box.value = value;
    box.setAttribute('aria-label', source.textContent);
    byId('copyInfo').textContent = local('请在下方手动复制', 'Copy the text below');
    box.focus();
    box.select();
  }
}

function save(paths, suffix) {
  const link = document.createElement('a');
  link.download = 'treeferry-' + current.key + '-' + suffix + '.txt';
  link.href = URL.createObjectURL(new Blob([listText(paths)], { type: 'text/plain;charset=utf-8' }));
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
byId('saveList').onclick = () => save(current.paths, current.item.base ? 'new' : current.choice ? 'preview' : 'original');
byId('saveBase').onclick = () => save(current.item.base, 'old');
byId('copyList').onclick = event => copySample(listText(current.paths), event.currentTarget);
byId('shareLesson').onclick = event => copySample(document.querySelector('link[rel=canonical]').href + '#' + current.key, event.currentTarget);

const openLink = () => show(lessonKey(location.hash.slice(1)), false);
window.addEventListener('hashchange', openLink);
openLink();
