import { qrSVG } from '../js/qr.js';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const sharp = createRequire('/opt/npm-tools/node_modules/')('sharp');
const texts = ['A', 'https://example.github.io/classplay/play.html?s=K7M2QX',
  'https://my-school-classplay.netlify.app/play.html?s=ABC234&from=teams',
  'https://' + 'x'.repeat(150) + '.com/play?s=ZZZZZZ', 'https://' + 'y'.repeat(260)];
for (let i = 0; i < texts.length; i++) {
  await sharp(Buffer.from(qrSVG(texts[i]))).resize(600, 600, { kernel: 'nearest' }).png().toFile(`/tmp/qr${i}.png`);
}
writeFileSync('/tmp/qr_texts.json', JSON.stringify(texts));
