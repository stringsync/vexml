import { describe, expect, test } from 'bun:test';
import { FakeHardwarePlaybackTarget } from './fake-hardware-playback-target';
import { FakePlayableNote } from './fake-playable-note';
import { FakePlaybackTarget } from './fake-playback-target';
import { FakePlaybackTimer } from './fake-playback-timer';
import type { Note } from './note';
import type { PedalEvent } from './playback-expression';
import {
	GRACE_DURATION_MS,
	MIN_AFTER_DELAY_MS,
	MIN_GATE_MS,
	PEDAL_BOUNDARY_EPS_MS,
	type PlayableNote,
	type PlaybackTarget,
	SOFT_PEDAL_ATTENUATION,
	VoiceScheduler,
} from './voice-scheduler';

describe('VoiceScheduler constants and structural compatibility', () => {
	test('exports the shared timing and pedal constants', () => {
		expect(GRACE_DURATION_MS).toBe(80);
		expect(MIN_GATE_MS).toBe(15);
		expect(MIN_AFTER_DELAY_MS).toBe(20);
		expect(PEDAL_BOUNDARY_EPS_MS).toBe(0.5);
		expect(SOFT_PEDAL_ATTENUATION).toBe(0.25);
	});

	test('vexml Note satisfies PlayableNote structurally', () => {
		const check = (note: Note): PlayableNote => note;
		expect(typeof check).toBe('function');
	});
});

describe('VoiceScheduler software-damper and speed-scaled playback', () => {
	test('forwards expression fields and scales durationMs by playback rate (clamped at 0.1)', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const pitchCurve = [
			{ offset: 0, semitones: 0 },
			{ offset: 0.25, semitones: 2 },
		];
		const vibrato = { depthSemitones: 0.25, rateHz: 5.5, delay: 0.15 };
		const note = new FakePlayableNote('G/4', 'P1', {
			velocity: 0.85,
			gate: 1,
			attack: 'hammer-on',
			pitchCurve,
			pitchStepped: false,
			vibrato,
			letRing: false,
			techniques: ['hammer-on', 'bend', 'vibrato'],
		});

		scheduler.attack(note, { spanMs: 1000, rate: 0.5 });

		expect(target.sounding).toEqual([
			{
				part: 'P1',
				pitch: 'G/4',
				expression: {
					velocity: 0.85,
					durationMs: 2000,
					attack: 'hammer-on',
					pitchCurve,
					pitchStepped: false,
					vibrato,
					letRing: false,
					techniques: ['hammer-on', 'bend', 'vibrato'],
				},
			},
		]);

		const slowNote = new FakePlayableNote('A/4', 'P1', { gate: 1 });
		scheduler.attack(slowNote, { spanMs: 100, rate: 0.01 });
		expect(target.sounding[1]?.expression.durationMs).toBe(1000);
	});

	test('releases short-gate notes early and holds full-gate or tied-forward notes', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const staccato = new FakePlayableNote('C/4', 'P1', {
			gate: 0.5,
			techniques: ['staccato'],
		});
		const tenuto = new FakePlayableNote('E/4', 'P1', {
			gate: 1,
			techniques: ['tenuto'],
		});
		const tied = new FakePlayableNote('G/4', 'P1', { gate: 0.9 });

		scheduler.attack(staccato, { spanMs: 400 });
		scheduler.attack(tenuto, { spanMs: 400 });
		scheduler.attack(tied, { spanMs: 400, tiedForward: true });
		expect(target.soundingPitches()).toEqual(['C/4', 'E/4', 'G/4']);

		expect(timer.pendingDelays()).toEqual([200]);

		timer.fireAll();
		expect(target.soundingPitches()).toEqual(['E/4', 'G/4']);

		scheduler.release(tenuto);
		expect(target.soundingPitches()).toEqual(['G/4']);
	});

	test('staggers arpeggios with rate scaling, clamps onset delay, and cancels pending attacks on release', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const low = new FakePlayableNote('C/4', 'P1', { onsetDelayMs: 0, gate: 1 });
		const mid = new FakePlayableNote('E/4', 'P1', {
			onsetDelayMs: 25,
			gate: 1,
		});
		const high = new FakePlayableNote('G/4', 'P1', {
			onsetDelayMs: 500,
			gate: 1,
		});

		scheduler.attack(low, { spanMs: 200, rate: 0.5 });
		scheduler.attack(mid, { spanMs: 200, rate: 0.5 });
		// Real span is 400ms; raw onset delay 500/0.5 = 1000ms clamps to 400 - MIN_AFTER_DELAY_MS = 380ms.
		scheduler.attack(high, { spanMs: 200, rate: 0.5 });

		expect(target.soundingPitches()).toEqual(['C/4']);
		expect(timer.pendingDelays()).toEqual([50, 380]);

		scheduler.release(high);
		timer.fireAll();
		expect(target.soundingPitches()).toEqual(['C/4', 'E/4']);
	});

	test('plucks grace notes with rate-scaled duration before attacking the main note', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const grace = new FakePlayableNote('F#/4', 'P1', { velocity: 0.45 });
		const main = new FakePlayableNote('G/4', 'P1', { velocity: 0.85 }, [grace]);

		scheduler.attack(main, { spanMs: 400, rate: 0.5 });
		expect(timer.pendingDelays()).toEqual([0, 160]);
		expect(target.soundingPitches()).toEqual([]);

		timer.fireAt(0);
		expect(target.plucked).toHaveLength(1);
		expect(target.plucked[0]?.pitch).toBe('F#/4');
		expect(target.plucked[0]?.durationMs).toBe(160);
		expect(target.plucked[0]?.expression.velocity).toBe(0.45);
		expect(target.soundingPitches()).toEqual([]);

		timer.fireAt(0);
		expect(target.soundingPitches()).toEqual(['G/4']);
		expect(target.sounding[0]?.expression.velocity).toBe(0.85);
	});

	test('keeps a rolled note its place in the roll after its grace notes, within its span', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const rolled = () =>
			new FakePlayableNote('G/4', 'P1', { onsetDelayMs: 50, gate: 1 }, [
				new FakePlayableNote('F#/4'),
			]);

		scheduler.attack(rolled(), { spanMs: 400 });
		expect(timer.pendingDelays()).toEqual([0, GRACE_DURATION_MS + 50]);
		timer.fireAll();
		expect(target.soundingPitches()).toEqual(['G/4']);

		scheduler.attack(rolled(), { spanMs: 120 });
		expect(timer.pendingDelays()).toEqual([0, 120 - MIN_AFTER_DELAY_MS]);
	});

	test('holds a fermata note through the whole span the timeline gives it', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const held = new FakePlayableNote('C/4', 'P1', {
			gate: 1,
			techniques: ['fermata'],
		});

		scheduler.attack(held, { spanMs: 3500 });
		expect(timer.pendingDelays()).toEqual([]);
		expect(target.sounding[0]?.expression.durationMs).toBe(3500);
	});

	test('keeps letRing notes sounding past release until restrike or releaseAll', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const ring1 = new FakePlayableNote('E/4', 'P1', { letRing: true, gate: 1 });
		const ring2 = new FakePlayableNote('E/4', 'P1', { letRing: true, gate: 1 });

		scheduler.attack(ring1, { spanMs: 400 });
		scheduler.release(ring1);
		expect(target.soundingPitches()).toEqual(['E/4']);

		scheduler.attack(ring2, { spanMs: 400 });
		expect(target.soundingPitches()).toEqual(['E/4']);
		expect(target.playCount).toBe(2);

		scheduler.releaseAll();
		expect(target.soundingPitches()).toEqual([]);
		expect(target.stopAllCount).toBe(1);
	});

	test('holds released notes under software damper and releases on restrike, lift, retake, or backward seek', () => {
		const pedals: PedalEvent[] = [
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'damper', depth: 1 },
			{ partId: 'P1', timeMs: 1000, beat: 2, pedal: 'damper', depth: 0 },
			{ partId: 'P1', timeMs: 1000, beat: 2, pedal: 'damper', depth: 1 },
			{ partId: 'P1', timeMs: 2000, beat: 4, pedal: 'damper', depth: 0 },
		];
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer, {
			pedalEvents: pedals,
		});
		const c4First = new FakePlayableNote('C/4', 'P1', { gate: 0.5 });
		const c4Second = new FakePlayableNote('C/4', 'P1', { gate: 1 });
		const e4OtherPart = new FakePlayableNote('E/4', 'P2', { gate: 1 });
		const g4AfterRetake = new FakePlayableNote('G/4', 'P1', { gate: 1 });

		scheduler.syncPedalsAt(0);
		scheduler.attack(c4First, { spanMs: 400 });
		scheduler.attack(e4OtherPart, { spanMs: 400 });

		// Gate cutoff on P1 is caught by software damper.
		timer.fireAll();
		expect(target.soundingPitches()).toEqual(['C/4', 'E/4']);

		// P2 has no damper down, so releasing E/4 stops it immediately.
		scheduler.release(e4OtherPart);
		expect(target.soundingPitches()).toEqual(['C/4']);

		// Re-striking C/4 replaces the held C/4 tail cleanly.
		scheduler.attack(c4Second, { spanMs: 600 });
		expect(target.soundingPitches()).toEqual(['C/4']);
		expect(target.playCount).toBe(3);

		// Frame lands at 1006ms for the step starting at 1000ms (retake UP before DOWN).
		scheduler.advancePedalsBeforeRelease(1006, 1000);
		scheduler.release(c4Second);
		scheduler.advancePedalsAfterRelease(1006);
		scheduler.attack(g4AfterRetake, { spanMs: 500 });
		expect(target.soundingPitches()).toEqual(['G/4']);

		// Released under fresh damper, then lifted at 2000ms.
		scheduler.release(g4AfterRetake);
		expect(target.soundingPitches()).toEqual(['G/4']);
		scheduler.advancePedalsBeforeRelease(2004, 2004);
		scheduler.advancePedalsAfterRelease(2004);
		expect(target.soundingPitches()).toEqual([]);

		// Loop backward clears any held voices.
		const heldBeforeLoop = new FakePlayableNote('D/4', 'P1', { gate: 1 });
		scheduler.syncPedalsAt(0);
		scheduler.attack(heldBeforeLoop, { spanMs: 500 });
		scheduler.advancePedalsBeforeRelease(500, 500);
		scheduler.release(heldBeforeLoop);
		scheduler.advancePedalsAfterRelease(500);
		expect(target.soundingPitches()).toEqual(['D/4']);

		scheduler.advancePedalsBeforeRelease(0, 0);
		scheduler.advancePedalsAfterRelease(0);
		expect(target.soundingPitches()).toEqual([]);
	});

	test('attenuates velocity proportionally to half-soft pedal depth and captures sostenuto', () => {
		const pedals: PedalEvent[] = [
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'soft', depth: 0.5 },
			{ partId: 'P1', timeMs: 200, beat: 0.5, pedal: 'sostenuto', depth: 1 },
			{ partId: 'P1', timeMs: 1000, beat: 2, pedal: 'sostenuto', depth: 0 },
		];
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer, {
			pedalEvents: pedals,
		});
		const bass = new FakePlayableNote('C/3', 'P1', { velocity: 0.8, gate: 1 });
		const melody = new FakePlayableNote('E/4', 'P1', {
			velocity: 0.8,
			gate: 1,
		});

		scheduler.syncPedalsAt(0);
		scheduler.attack(bass, { spanMs: 500 });
		// 0.8 * (1 - 0.25 * 0.5) = 0.7
		expect(target.sounding[0]?.expression.velocity).toBeCloseTo(0.7, 6);

		scheduler.advancePedalsBeforeRelease(200, 200);
		scheduler.advancePedalsAfterRelease(200);

		scheduler.attack(melody, { spanMs: 300 });
		scheduler.release(bass);
		scheduler.release(melody);
		expect(target.soundingPitches()).toEqual(['C/3']);

		scheduler.advancePedalsBeforeRelease(1000, 1000);
		scheduler.advancePedalsAfterRelease(1000);
		expect(target.soundingPitches()).toEqual([]);
	});

	test('transfers tied-out voices onto continuations via sustain', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const first = new FakePlayableNote('D/4', 'P1', { gate: 0.9 });
		const second = new FakePlayableNote('D/4', 'P1', { gate: 0.9 });

		scheduler.attack(first, { spanMs: 500, tiedForward: true });
		scheduler.sustain([second], [second]);
		expect(target.soundingPitches()).toEqual(['D/4']);
		expect(target.modulations).toEqual([]);

		scheduler.release(second);
		expect(target.soundingPitches()).toEqual([]);
	});

	test('modulates sustaining voices across tied bend, hold, release, and return to flat without re-striking', () => {
		const target = new FakePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer);
		const bendUp = new FakePlayableNote('G/4', 'P1', {
			gate: 0.9,
			pitchCurve: [
				{ offset: 0, semitones: 0 },
				{ offset: 0.25, semitones: 2 },
				{ offset: 1, semitones: 2 },
			],
			techniques: ['bend'],
		});
		const bendHold = new FakePlayableNote('G/4', 'P1', {
			gate: 0.9,
			pitchCurve: [
				{ offset: 0, semitones: 2 },
				{ offset: 1, semitones: 2 },
			],
			techniques: ['bend'],
		});
		const bendRelease = new FakePlayableNote('G/4', 'P1', {
			gate: 0.9,
			pitchCurve: [
				{ offset: 0, semitones: 2 },
				{ offset: 0.15, semitones: 2 },
				{ offset: 0.65, semitones: 0 },
				{ offset: 1, semitones: 0 },
			],
			techniques: ['bend-release'],
		});
		const flatTail = new FakePlayableNote('G/4', 'P1', { gate: 0.9 });

		scheduler.attack(bendUp, { spanMs: 500, rate: 0.5, tiedForward: true });
		scheduler.sustain([bendHold], [bendHold], { spanMs: 500, rate: 0.5 });
		scheduler.sustain([bendRelease], [bendRelease], {
			spanMs: new Map([[bendRelease, 600]]),
			rate: 0.5,
		});
		scheduler.sustain([flatTail], [flatTail], { spanMs: 400, rate: 0.5 });

		expect(target.playCount).toBe(1);
		expect(target.modulations).toHaveLength(3);
		expect(target.modulations[0]?.expression.durationMs).toBe(1000);
		expect(target.modulations[0]?.expression.pitchCurve).toEqual([
			{ offset: 0, semitones: 2 },
			{ offset: 1, semitones: 2 },
		]);
		expect(target.modulations[1]?.expression.durationMs).toBe(1200);
		expect(target.modulations[1]?.expression.pitchCurve.at(-1)).toEqual({
			offset: 1,
			semitones: 0,
		});
		expect(target.modulations[1]?.expression.techniques).toContain(
			'bend-release',
		);
		// Returning from a modulated voice to an unmodulated tail notifies the synth once to center pitch.
		expect(target.modulations[2]?.expression.pitchCurve).toEqual([]);
		expect(target.modulations[2]?.expression.durationMs).toBe(800);

		scheduler.release(flatTail);
		expect(target.soundingPitches()).toEqual([]);
	});
});

describe('VoiceScheduler hardware-pedal forwarding and swappable/null target', () => {
	test('forwards continuous half-pedal depths and skips software damper hold when setPedal exists', () => {
		const pedals: PedalEvent[] = [
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'damper', depth: 0.5 },
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'soft', depth: 0.75 },
			{ partId: 'P1', timeMs: 500, beat: 1, pedal: 'damper', depth: 1 },
			{ partId: 'P1', timeMs: 1000, beat: 2, pedal: 'damper', depth: 0 },
		];
		const target = new FakeHardwarePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer, {
			pedalEvents: pedals,
		});
		const c4 = new FakePlayableNote('C/4', 'P1', { gate: 1 });

		scheduler.syncPedalsAt(0);
		expect(target.pedalCalls).toEqual([
			{ part: 'P1', pedal: 'damper', depth: 0.5 },
			{ part: 'P1', pedal: 'soft', depth: 0.75 },
		]);

		scheduler.attack(c4, { spanMs: 400 });
		expect(target.soundingPitches()).toEqual(['C/4']);

		// Releasing while hardware damper is down disposes the voice immediately (CC64 holds sustain).
		scheduler.release(c4);
		expect(target.soundingPitches()).toEqual([]);

		scheduler.advancePedalsBeforeRelease(500, 500);
		scheduler.advancePedalsAfterRelease(500);
		scheduler.advancePedalsBeforeRelease(1000, 1000);
		scheduler.advancePedalsAfterRelease(1000);

		expect(target.pedalCalls).toEqual([
			{ part: 'P1', pedal: 'damper', depth: 0.5 },
			{ part: 'P1', pedal: 'soft', depth: 0.75 },
			{ part: 'P1', pedal: 'damper', depth: 1 },
			{ part: 'P1', pedal: 'damper', depth: 0 },
		]);
	});

	test('resets active hardware pedals to 0 on backward seek', () => {
		const pedals: PedalEvent[] = [
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'damper', depth: 0.8 },
		];
		const target = new FakeHardwarePlaybackTarget();
		const timer = new FakePlaybackTimer();
		const scheduler = new VoiceScheduler(target, timer, {
			pedalEvents: pedals,
		});

		scheduler.syncPedalsAt(0);
		scheduler.advancePedalsBeforeRelease(500, 500);
		scheduler.advancePedalsAfterRelease(500);
		target.pedalCalls.length = 0;

		// Loop back to 0ms: old pedal resets to 0 before re-applying the 0ms depress.
		scheduler.advancePedalsBeforeRelease(0, 0);
		scheduler.advancePedalsAfterRelease(0);
		expect(target.pedalCalls).toEqual([
			{ part: 'P1', pedal: 'damper', depth: 0 },
			{ part: 'P1', pedal: 'damper', depth: 0.8 },
		]);
	});

	test('handles null and swappable PlaybackTargetSource safely', () => {
		let activeTarget: PlaybackTarget | null = null;
		const timer = new FakePlaybackTimer();
		const pedals: PedalEvent[] = [
			{ partId: 'P1', timeMs: 0, beat: 0, pedal: 'damper', depth: 1 },
		];
		const scheduler = new VoiceScheduler(
			{ current: () => activeTarget },
			timer,
			{ pedalEvents: pedals },
		);

		// Null target: sync, attack, release, releaseAll do not throw.
		const silentNote = new FakePlayableNote('C/4', 'P1', { gate: 1 });
		scheduler.syncPedalsAt(0);
		scheduler.attack(silentNote, { spanMs: 400 });
		scheduler.release(silentNote);
		scheduler.releaseAll();

		// Swap in a hardware target: attacks and pedals route to it.
		const hw = new FakeHardwarePlaybackTarget();
		activeTarget = hw;
		scheduler.syncPedalsAt(0);
		expect(hw.pedalCalls).toEqual([{ part: 'P1', pedal: 'damper', depth: 1 }]);

		const hwNote = new FakePlayableNote('E/4', 'P1', { gate: 1 });
		scheduler.attack(hwNote, { spanMs: 400 });
		expect(hw.soundingPitches()).toEqual(['E/4']);

		// Target goes null before release: voice started on hardware target still disposes cleanly.
		activeTarget = null;
		scheduler.release(hwNote);
		expect(hw.soundingPitches()).toEqual([]);

		// Swap in a software target: new attacks use software damper holds.
		const sw = new FakePlaybackTarget();
		activeTarget = sw;
		const swNote = new FakePlayableNote('G/4', 'P1', { gate: 1 });
		scheduler.attack(swNote, { spanMs: 400 });
		scheduler.release(swNote);
		expect(sw.soundingPitches()).toEqual(['G/4']);

		scheduler.releaseAll();
		expect(sw.soundingPitches()).toEqual([]);
		expect(sw.stopAllCount).toBe(1);
	});
});
