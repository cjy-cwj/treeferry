import { audit, compare, rehearse } from '../src/audit.mjs';

// A lesson is a fixed, public path list. Each attempt starts from that list,
// including when the visitor changes their mind or follows a shared link.
const longFile = n => '图'.repeat(n) + '.txt';
const previous = ['交接/清单.txt', '交接/封面?.txt'];
const rename = (from, name) => paths => rehearse(paths, from, name).paths;

export const lessons = {
  folder: {
    name: ['文件与目录', 'File or folder'],
    question: ['哪种改法能同时保留这两份文件？', 'Which name keeps both files?'],
    prompt: ['cover 是一个没有扩展名的文件。图标却需要同一位置有个 cover 文件夹。试着改文件夹名，让两份文件在不区分大小写的磁盘上也能共存。',
      'The first cover is a file with no extension. The icon needs a folder in the same place. Try a folder name that works even on a case-insensitive drive.'],
    paths: ['cover', 'cover/icon.svg'],
    choices: [
      {
        title: ['把 cover/ 改成 Cover/', 'Rename cover/ to Cover/'],
        apply: rename('cover/', 'Cover'),
        why: ['只改首字母大小写，在不区分大小写的磁盘上，Cover 和 cover 仍指向同一个位置。', 'Changing the first letter to uppercase still leaves both names pointing to the same place on a case-insensitive drive.']
      },
      {
        title: ['把 cover/ 改成 covers/', 'Rename cover/ to covers/'],
        apply: rename('cover/', 'covers'),
        why: ['cover 仍是文件，图标移到了 covers/ 下。整理实际资料时，记得把网页或文档里的图片地址一起更新。', 'The file stays at cover. The icon now has its own folder, covers/. Update any image links when renaming a real folder.']
      }
    ]
  },
  bytes: {
    name: ['文件名长度', 'Name length'],
    question: ['只多了一个字节，该缩短哪里？', 'One byte over. What should you shorten?'],
    prompt: ['这个文件名用了 84 个“图”，再加 .txt。按 UTF-8 算，每个“图”占 3 字节。假设磁盘上每一级名称最多用 255 字节。',
      'The filename contains 84 copies of 图 followed by .txt. Each 图 takes three UTF-8 bytes. Assume a limit of 255 bytes per name.'],
    paths: ['archive/' + longFile(84)],
    choices: [
      {
        title: ['从文件名中去掉一个“图”', 'Remove one 图 from the filename'],
        apply: rename('archive/' + longFile(84), longFile(83)),
        why: ['83 × 3 + 4 = 253，连扩展名也能放下。换用其他文字、扩展名或磁盘时，需要重新计算。', '83 × 3 + 4 = 253 bytes, including the extension. The cutoff depends on the characters, extension and destination filesystem.']
      },
      {
        title: ['把 archive/ 缩短为 a/', 'Shorten archive/ to a/'],
        apply: rename('archive/', 'a'),
        why: ['整条路径短了，最后一级文件名还是 84 × 3 + 4 = 256 字节。这里限制的是每一级名称的长度。', 'The full path is shorter, but the last component still takes 84 × 3 + 4 = 256 bytes. This limit applies to each name separately.']
      }
    ]
  },
  duplicate: {
    name: ['重复条目', 'Duplicates'],
    question: ['两条路径完全相同，怎么保留两份？', 'Same path twice. How can you keep both?'],
    prompt: ['压缩包清单里有两条同名记录。只看路径判断不了内容是否相同，也不知道哪一份更新。先保留原包。',
      'The ZIP lists the same path twice. Names alone cannot tell you if the contents match or which copy is newer. Keep the original archive.'],
    paths: ['说明.txt', '说明.txt'],
    choices: [
      {
        title: ['给这条路径统一加上 -2', 'Add -2 to every matching name'],
        apply: rename('说明.txt', '说明-2.txt'),
        why: ['按路径试改会同时命中两条记录。现在两份都叫“说明-2.txt”，还是分不开。', 'A path-based rename changes both entries. Now both are called 说明-2.txt, so the same collision remains.']
      },
      {
        title: ['核实原件后分目录打包', 'Verify the originals and use separate folders'],
        // This models a repack by the sender, never a disambiguation by index.
        apply: () => ['第一版/说明.txt', '第二版/说明.txt'],
        why: ['发送方核实原件后，可以把两份文件放进不同目录。只有 ZIP 时，也可以在检查器里选中其中一个条目，单独改名再另存。', 'The sender can verify the originals and put them in separate folders. With just the ZIP, try renaming one entry in the checker and saving a new copy.']
      }
    ]
  },
  compare: {
    name: ['新旧对比', 'Two versions'],
    question: ['多了一份文件，新增了几项命名问题？', 'One more file. How many new issues?'],
    prompt: ['旧版有清单和封面。新版保留这两条路径，又加了签收文件。试试哪种检查能单独找出这次引入的问题。',
      'The earlier list has a checklist and a cover. The new list keeps both paths and adds a receipt. Which check isolates newly introduced issues?'],
    base: previous,
    paths: [...previous, '交接/签收.txt'],
    choices: [
      {
        title: ['对比旧版，只看新增问题', 'Compare with the earlier list'],
        delta: true,
        why: ['签收文件的名字没有问题。封面里的半角问号两版都有，已从新增问题中扣除。交接时还要核对文件内容。', 'The new receipt has a valid name. The question mark in the cover filename was already there, so it is excluded from the new findings. Check file contents separately.']
      },
      {
        title: ['单独检查新版所有路径', 'Check the new list on its own'],
        why: ['半角问号不适用于 Windows 文件名。检查整份清单会报告它，但旧版中也有这个问号。再试试对比。', 'The question mark is invalid in a Windows filename. A full check reports it, even though the old list had the same issue. Try the comparison.']
      }
    ]
  }
};

export const lessonKeys = Object.keys(lessons);
export function lessonKey(input) {
  return typeof input === 'string' && Object.hasOwn(lessons, input) ? input : lessonKeys[0];
}

export function attempt(input, index = -1) {
  const key = lessonKey(input);
  const item = lessons[key];
  const choice = Number.isInteger(index) && index >= 0 && index < item.choices.length ? item.choices[index] : null;
  const paths = choice?.apply ? choice.apply(item.paths) : [...item.paths];
  const full = audit(paths);
  const report = choice?.delta ? compare(full, audit(item.base)) : full;
  const bytes = key === 'bytes' ? new TextEncoder().encode(paths[0].split('/').at(-1)).length : null;
  return { key, item, choice, paths, full, report, bytes, solved: !!choice && report.findings.length === 0 };
}

export function listText(paths) {
  return paths.join('\n') + '\n';
}
