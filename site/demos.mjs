import { audit, rehearse } from '../src/audit.mjs';

// These are the only linkable examples. Never encode a user's file list or file
// name in a link. The interactive preview uses the same audit as the CLI.
export const demos = {
  case: {
    entries: ['docs/guide.md', 'docs/Guide.md'], from: 'docs/Guide.md', name: 'Guide-2.md',
    part: ['g', 'G'], platform: 'Windows · macOS', rule: 'CASE_CLASH',
    status: ['文件名冲突', 'Case collision'],
    diagnosis: ['在不区分大小写的磁盘上，这两个文件会指向同一个位置。', 'Both names point to one location on a case-insensitive drive.']
  },
  device: {
    entries: ['assets/aux/icon.svg', 'assets/aux/font.otf'], from: 'assets/aux/', name: 'auxiliary',
    part: ['aux', 'aux'], platform: 'Windows', rule: 'WIN_DEVICE',
    status: ['目录名被系统保留', 'Reserved folder name'],
    diagnosis: ['Windows 把 AUX 当作设备名。把目录试改为 auxiliary，下面的两条路径都会更新。', 'AUX names a Windows device. Preview a folder rename to update both child paths.']
  },
  time: {
    entries: ['截图 14:30.png', '截图 14-30.png'], from: '截图 14:30.png', name: '截图 14-30-2.png',
    part: [':', '-'], platform: 'Windows', rule: 'WIN_CHAR',
    status: ['时间里的冒号', 'Colon in a timestamp'],
    diagnosis: ['Windows 文件名不能含半角冒号。换成短横线又会重名，加上 -2 就能保留两张图。', 'Windows filenames cannot contain a colon. A dash alone would reuse the second name. Add -2 to keep both screenshots.']
  },
  unicode: {
    entries: ['img/Caf\u00e9.svg', 'img/Cafe\u0301.svg'], from: 'img/Cafe\u0301.svg', name: 'Cafe-alt.svg',
    part: ['\u00e9', 'e\u0301'], platform: 'macOS', rule: 'NORM_CLASH',
    points: ['U+00E9', 'U+0065 + U+0301'],
    status: ['两种写法，同一个名字', 'Unicode collision'],
    diagnosis: ['一个 é 有两种编码方式。在按规范等价性比较文件名的磁盘上，它们会重合。', 'One accent, two spellings. A drive that compares canonical equivalents can treat these as one name.']
  }
};

export function runDemo(key, preview = false) {
  const item = Object.hasOwn(demos, key) ? demos[key] : demos.case;
  const paths = preview ? rehearse(item.entries, item.from, item.name).paths : item.entries;
  return { item, paths, report: audit(paths) };
}
