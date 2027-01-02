// Prints the body's proportions and its bind pose as JSON, for build.py.
import { CHARACTERS, reachRadius, serveContactHeight } from '../../src/characters.js';
import { deriveBodyMetrics } from '../../src/entities/player/metrics.js';
import { bindPose, BONES } from '../../src/entities/player/body-model.js';

const { REA } = CHARACTERS[4].stats; // the one character on court, see ONLY_CHARACTER_INDEX
const m = deriveBodyMetrics(reachRadius(REA), serveContactHeight(REA));
console.log(JSON.stringify({ metrics: m, bind: bindPose(m), bones: BONES }));
