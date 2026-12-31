/**
 * 前端呼叫的每個 Tauri 命令都要存在，而且參數名要對得上。
 *
 * 參數名對不上時 TypeScript 與 Rust 各自都編得過，要等使用者按下按鈕才會失敗；
 * Option 參數更糟，會安靜地變成 None。這裡把兩邊的原始碼拿來直接比對。
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..', '..');

const walk = (dir, ext) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, ext);
    return ext.test(entry.name) ? [full] : [];
  });

// Tauri 預設把 Rust 的 snake_case 參數轉成 camelCase 給前端
const toCamel = name => name.replace(/^_+/, '').replace(/_+([a-z0-9])/gi, (_, c) => c.toUpperCase());

const INJECTED = /\b(AppHandle|Window|WebviewWindow|Webview|State)\b/;

function splitParams(source) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of source) {
    if ('<([{'.includes(char)) depth++;
    if ('>)]}'.includes(char)) depth--;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  return [...parts, current].map(p => p.replace(/#\[[^\]]*\]/g, '').trim()).filter(Boolean);
}

function parseCommands(source) {
  const commands = {};
  const header =
    /#\[(?:tauri::)?command[^\]]*\](?:\s*(?:#\[[^\]]*\]|\/\/[^\n]*))*\s*pub\s+(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g;
  let match;
  while ((match = header.exec(source))) {
    let end = header.lastIndex;
    for (let depth = 1; depth > 0; end++) {
      if (source[end] === '(') depth++;
      if (source[end] === ')') depth--;
    }
    const body = source.slice(header.lastIndex, end - 1).replace(/\/\/[^\n]*/g, '');
    commands[match[1]] = splitParams(body)
      .map(param => {
        const colon = param.indexOf(':');
        const type = param.slice(colon + 1).trim();
        return { name: toCamel(param.slice(0, colon).replace(/^mut\s+/, '').trim()), type };
      })
      .filter(p => !INJECTED.test(p.type))
      .map(p => ({ name: p.name, optional: p.type.startsWith('Option<') }));
  }
  return commands;
}

function parseRegistered(source) {
  const start = source.indexOf('generate_handler![');
  const list = source.slice(start, source.indexOf('])', start)).replace(/\/\/.*$/gm, '');
  return new Set(list.slice(list.indexOf('[') + 1).split(',').map(s => s.trim().split('::').pop()).filter(Boolean));
}

function parseCalls(file, source) {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const calls = [];
  const visit = node => {
    if (ts.isCallExpression(node) && node.arguments.length > 0 && ts.isStringLiteralLike(node.arguments[0])) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
      if (/invoke$/i.test(name)) {
        const args = node.arguments[1];
        const literal = args && ts.isObjectLiteralExpression(args);
        const dynamic = !!args && (!literal || args.properties.some(ts.isSpreadAssignment));
        calls.push({
          command: node.arguments[0].text,
          keys: literal ? args.properties.filter(p => p.name).map(p => p.name.text) : [],
          dynamic,
          where: `${path.relative(ROOT, file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return calls;
}

function findMismatches(commands, registered, calls) {
  return calls.flatMap(({ command, keys, dynamic, where }) => {
    const params = commands[command];
    if (!params || !registered.has(command)) return [`${where} 呼叫不存在的命令 ${command}`];
    const unknown = keys.filter(key => !params.some(p => p.name === key));
    const missing = dynamic ? [] : params.filter(p => !p.optional && !keys.includes(p.name)).map(p => p.name);
    return [
      ...unknown.map(key => `${where} ${command} 沒有參數 ${key}`),
      ...missing.map(key => `${where} ${command} 少了參數 ${key}`),
    ];
  });
}

// Tauri 預設把視窗裡的拖放全部攔下來，網頁收不到。無頭瀏覽器與 jsdom 沒有這層攔截，測不出來
it('畫面用到拖放時，視窗不能把拖放攔走', () => {
  const usesDrop = walk(path.join(ROOT, 'src/renderer/src'), /\.tsx$/).some(f => /\bonDrop=/.test(fs.readFileSync(f, 'utf8')));
  const { windows } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')).app;
  expect(usesDrop).toBe(true);
  expect(windows.length).toBeGreaterThan(0);
  expect(windows.map(w => w.dragDropEnabled)).toEqual(windows.map(() => false));
  // 不攔截之後，把檔案拖進視窗會打開那個檔案，整個畫面被換掉
  expect(fs.readFileSync(path.join(ROOT, 'src/renderer/src/main-stable.tsx'), 'utf8')).toMatch(/^ignoreDroppedFiles\(\);$/m);
});

describe('前端與 Rust 的命令契約', () => {
  it('實際程式碼完全對得上', () => {
    const commands = Object.assign(
      {},
      ...walk(path.join(ROOT, 'src-tauri/src'), /\.rs$/).map(f => parseCommands(fs.readFileSync(f, 'utf8')))
    );
    const registered = parseRegistered(fs.readFileSync(path.join(ROOT, 'src-tauri/src/lib.rs'), 'utf8'));
    const calls = walk(path.join(ROOT, 'src/renderer/src'), /\.tsx?$/).flatMap(f =>
      parseCalls(f, fs.readFileSync(f, 'utf8'))
    );

    // 解析器壞掉時清單會變空，下面的比對就會無條件通過
    expect(registered.size).toBeGreaterThan(50);
    expect([...registered].filter(name => !commands[name])).toEqual([]);
    // 註冊了卻沒有畫面在用的命令，只會多出一個對外的入口
    const called = new Set(calls.map(c => c.command));
    expect([...registered].filter(name => !called.has(name))).toEqual([]);

    expect(findMismatches(commands, registered, calls)).toEqual([]);
  });

  it('認得出每一種對不上的情況', () => {
    const commands = parseCommands(`
      #[tauri::command]
      #[allow(non_snake_case)]
      pub async fn rename_it(
          app: tauri::AppHandle,
          image_id: String, // 圖片
          #[allow(non_snake_case)] newName: String,
          opts: Option<HashMap<String, i32>>,
      ) -> Result<(), String> {}
    `);
    const check = code => findMismatches(commands, new Set(['rename_it']), parseCalls('a.ts', code));

    expect(check(`safeInvoke('rename_it', { imageId, newName: x })`)).toEqual([]);
    expect(check(`api.invoke<void>('rename_it', { imageId, newName: x, opts: y })`)).toEqual([]);
    expect(check(`invoke('rename_it', { ...rest })`)).toEqual([]);
    expect(check(`invoke('rename_it', { image_id: a, newName: x })`)).toHaveLength(2);
    expect(check(`invoke('rename_it', { imageId, newName: x, Opts: y })`)).toHaveLength(1);
    expect(check(`invoke('rename_it')`)).toHaveLength(2);
    expect(check(`invoke('gone', {})`)).toHaveLength(1);
  });
});
