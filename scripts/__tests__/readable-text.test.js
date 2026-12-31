const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../../src/renderer/src');

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return walk(full);
  return /\.tsx$/.test(entry.name) ? [full] : [];
});

const found = pattern => walk(SRC).flatMap(file =>
  [...fs.readFileSync(file, 'utf8').matchAll(pattern)].map(([match]) => `${path.relative(SRC, file)}: ${match}`));

// 整批換顏色時，標題和數字曾經被換成 20% 的透明度，深色底上看不見
it('文字顏色不能淡到看不清楚', () => {
  expect(found(/\btext-(?:text-(?:primary|secondary)|warm-gold|white)\/(?:[0-6]?\d)\b(?!\/)/g)).toEqual([]);
});

it('透明度不能寫兩次，寫兩次整個顏色都不會生效', () => {
  expect(found(/\b(?:bg|text|border|ring)-[a-z-]+\/\d+\/\d+/g)).toEqual([]);
});
