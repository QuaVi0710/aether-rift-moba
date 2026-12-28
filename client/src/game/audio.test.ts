import test from 'node:test';
import assert from 'node:assert/strict';
import { sfx, sfxForArchetype } from './audio.ts';

test('sfxForArchetype maps skill archetypes to distinct procedural SFX cues', () => {
  assert.equal(sfxForArchetype('DASH_BLINK'), 'cast_dash');
  assert.equal(sfxForArchetype('SKILLSHOT_AOE'), 'cast_aoe');
  assert.equal(sfxForArchetype('CONE_SWEEP'), 'cast_aoe');
  assert.equal(sfxForArchetype('SUMMON_ZONE'), 'cast_zone');
  assert.equal(sfxForArchetype('SELF_BUFF'), 'shield');
  assert.equal(sfxForArchetype('SKILLSHOT_LINEAR'), 'cast_bolt');
});

test('SoundEngine handles headless/SSR calls and volume clamping without throwing', () => {
  sfx.setVolume(2.5);
  sfx.setVolume(-0.4);
  sfx.setMuted(true);
  sfx.play('kill');
  sfx.setMuted(false);
  sfx.play('level_up');
  assert.ok(true);
});
