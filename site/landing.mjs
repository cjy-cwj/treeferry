import { runDemo, demos } from './demos.mjs';

const byId = key => document.getElementById(key);
const zh = document.documentElement.lang.startsWith('zh');
const local = (cn, en) => zh ? cn : en;
const action = byId('preview'), share = byId('share'), message = byId('shareStatus');
const tabs = document.querySelectorAll('[data-case]');
let active = 'case', done = false, tip;

// Some in-app browsers preview a static JSON response instead of saving it.
// The normal href still works without JS and remains available for sharing.
byId('planDownload').onclick = event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = document.createElement('a');
  link.download = 'treeferry-notes-plan.json';
  link.href = URL.createObjectURL(new Blob([examplePlan], { type: 'application/json' }));
  event.preventDefault();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};

function demoPath(path, part, points) {
  const line = document.createElement('code');
  const offset = path.indexOf(part, path.indexOf('/') + 1);
  const mark = document.createElement('mark');
  mark.textContent = part;
  line.append(path.slice(0, offset), mark, path.slice(offset + part.length));
  if (points) {
    const mini = document.createElement('small');
    mini.textContent = points;
    line.append(mini);
  }
  return line;
}
function show() {
  const { item, paths, report } = runDemo(active, done);
  const clean = report.findings.length === 0;
  byId('openExample').hash = local('zh-', 'en-') + active;
  byId('otherLanguage').hash = active;
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.case === active));
  byId('paths').replaceChildren(...paths.map((path, i) => {
    const changed = clean && item.entries[i] !== path;
    return demoPath(path, changed ? item.name : item.part[i], !changed && item.points?.[i]);
  }));
  document.querySelector('.panel').classList.toggle('resolved', clean);
  byId('result').textContent = clean ? local('冲突已消除', 'No conflict') : local(...item.status);
  byId('target').textContent = item.platform;
  byId('diagnosis').textContent = clean
    ? local('这两条示例路径已通过检查。实际改名时，记得更新引用它们的代码和链接。', 'Both sample paths pass. When you rename real files, update any code and links that refer to them.')
    : local(...item.diagnosis);
  action.textContent = clean ? local('还原示例', 'Reset example') : local('试改为 ', 'Try ') + item.name;
  message.hidden = true;
}
function fromLink() {
  const key = location.hash.slice(1);
  active = Object.hasOwn(demos, key) ? key : 'case';
  done = false;
  show();
}
for (const tab of tabs) tab.onclick = () => {
  active = tab.dataset.case;
  done = false;
  history.replaceState(null, '', '#' + active);
  show();
};
action.disabled = share.disabled = false;
action.onclick = () => { done = !done; show(); };
window.addEventListener('hashchange', fromLink);
fromLink();

async function copyValue(value, btn) {
  try {
    await navigator.clipboard.writeText(value);
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = local('已复制', 'Copied');
    setTimeout(() => { btn.disabled = false; btn.textContent = old; }, 1600);
  } catch {
    const block = btn === share ? message : byId('command');
    block.textContent = value;
    block.hidden = false;
    const range = document.createRange();
    range.selectNodeContents(block);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (btn === share) {
      clearTimeout(tip);
      tip = setTimeout(() => { message.hidden = true; }, 15000);
    }
  }
}
share.onclick = () => copyValue(document.querySelector('link[rel=canonical]').href + '#' + active, share);
byId('copy').onclick = () => copyValue(byId('command').textContent, byId('copy'));
