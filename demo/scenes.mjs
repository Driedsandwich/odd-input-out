import { performance } from 'node:perf_hooks';

// Wait until a sentence of the narration starts, so each picture arrives with its words.
function cues(a, scene) {
  const start = performance.now();
  return (sentence, offset = 0) => a.wait(Math.max(0, (scene.sentences[sentence].t0 + offset) * 1000 - (performance.now() - start)));
}
const pick = async (a, name) => {
  await a.click('#example-picker > summary');
  await a.wait(300);
  await a.click(a.page.locator('#examples button', { hasText: name }).first());
  await a.wait(700);
};
const key = async (a, name, times = 1) => { for (let i = 0; i < times; i++) await a.page.keyboard.press(name); };
const expectTrial = async (a, text) => {
  const shown = await a.page.locator('#plot-section').innerText();
  if (!shown.includes(text)) throw new Error('Expected the readout to show ' + text);
};

export default {
  async S01(a, scene) {
    const at = cues(a, scene);
    await at(1, 0.2);
    await a.zoom('#finding', 1.75);
    await at(2);
    await a.mark('#before-outcome');
    await at(3);
    await a.unmark();
    await a.mark('#after-outcome');
    await at(4);
    await a.unmark();
    await a.unzoom();
  },
  async S02(a, scene) {
    const at = cues(a, scene);
    await a.scroll('#comparison', 20);
    await a.zoom('.editor >> nth=0', 1.9);
    await at(1, -0.9);
    await a.unzoom();
    await a.zoom('.editor >> nth=1', 1.9);
    await at(3, 1.9);
    await a.unzoom();
  },
  async S03(a, scene) {
    const at = cues(a, scene);
    await a.top();
    await pick(a, 'Service fee');
    await at(2, -0.9);
    await a.scroll('#comparison', 20);
    await a.zoom('#comparison', 1.08);
    await at(3, -0.9);
    await a.unzoom();
    await a.top();
    await a.page.locator('#trial-plot').focus();
    await key(a, 'Home');
    await a.zoom('#plot-section', 1.45);
    for (let i = 0; i < 3; i++) { await key(a, 'ArrowRight'); await a.wait(420); }
    await at(4, 1.9);
    await key(a, 'ArrowRight', 12);
    await expectTrial(a, 'serviceFee(4999)');
    await at(4, 4.1);
    await key(a, 'ArrowRight');
    await expectTrial(a, 'serviceFee(5001)');
    await at(5);
    await key(a, 'ArrowLeft', 2);
    await expectTrial(a, 'serviceFee(5000)');
  },
  async S04(a, scene) {
    const at = cues(a, scene);
    await a.unzoom();
    await pick(a, 'Top scores');
    await a.page.locator('#trial-plot').focus();
    await key(a, 'ArrowDown');
    await key(a, 'ArrowRight', 2);
    await expectTrial(a, 'top([1, -18359255.464747548, 25238290])');
    await at(1, 0.3);
    await a.mark('#reduced-input');
    await at(2, -0.9);
    await a.unmark();
    await a.zoom('#finding', 1.6);
    await at(3);
    await a.mark('#argument-comparison');
    await at(6);
    await a.unmark();
    await a.unzoom();
    await a.scroll('#comparison', 330);
    await at(6, 2.9);
    await a.top();
  },
  async S05(a, scene) {
    const at = cues(a, scene);
    await a.click('#open-export');
    await a.scroll('#export-panel', 40);
    await a.zoom('#export-panel', 1.6);
    await a.page.locator('#vitest').evaluate(node => node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' }));
    await at(1, 0.6);
    await a.terminal(`npm run --silent cli -- examples/before.ts examples/after.ts --json |\n  jq '.findings[0] | {category, before: .before.observation.outcome, after: .after.observation.outcome.value.message}'`, { max: 20, fontSize: 24, type: false, exit: false });
    await a.unzoom();
  },
  async S06(a, scene) {
    const at = cues(a, scene);
    await a.app();
    await a.top();
    await pick(a, 'Active tags');
    await a.scroll('#comparison', 330);
    await at(2, -0.1);
    // Switch in place, so the second pair appears with its sentence.
    await a.page.locator('#examples button', { hasText: 'Normalising' }).first().evaluate(node => node.click());
    await a.page.getByText('normaliseLabel').first().waitFor({ state: 'attached', timeout: 2000 });
  },
  async S07(a) {
    await a.top();
    await pick(a, 'Empty shopping cart');
    await a.scroll('#comparison', 20);
    await a.zoom('#comparison h2', 1.7);
    await a.wait(2300);
    await a.unzoom();
    await a.top();
  },
};
