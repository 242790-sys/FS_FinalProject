// Builds every diagram: node report/diagrams/src/build.js [filter]
// Writes <name>.svg and <name>.png into report/diagrams/. Rasterises with sharp from backend/node_modules.
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require(path.resolve(__dirname, '../../../backend/node_modules/sharp'));

const OUT = path.resolve(__dirname, '..');
const TARGET_W = 2400; // px

async function main() {
  const filter = process.argv[2] || '';
  const files = fs.readdirSync(__dirname).filter((f) => /^d\d\d-.*\.js$/.test(f) && f.includes(filter)).sort();
  for (const f of files) {
    delete require.cache[require.resolve('./lib')];
    const mod = require(path.join(__dirname, f));
    const { name, svg, W } = mod();
    fs.writeFileSync(path.join(OUT, name + '.svg'), svg, 'utf8');
    const scale = Math.min(2, TARGET_W / W);
    const info = await sharp(Buffer.from(svg), { density: 72 * scale })
      .flatten({ background: '#ffffff' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(OUT, name + '.png'));
    console.log(`${name}.png ${info.width}x${info.height}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
