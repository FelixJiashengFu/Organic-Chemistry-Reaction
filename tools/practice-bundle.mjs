// Shared by the standalone exercise page and the full application.
import fs from 'node:fs';

export function practiceScript() {
  const read = name => fs.readFileSync(new URL('../practice/' + name, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
  const model = read('model.js').replace(/^export function /gm, 'function ');
  if (/^(import|export)\b/m.test(model)) throw new Error('Unsupported training module syntax');
  return `(function () {
'use strict';
${model}
window.OCGPracticeModel = {createDeck, createQuestion, checkMove};
})();\n${read('trainer.js')}`;
}
