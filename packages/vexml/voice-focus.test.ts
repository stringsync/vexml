import { describe, expect, it } from 'bun:test';
import { Affine } from './affine';
import { DefaultScoreParser } from './default-score-parser';
import { EditingSession } from './editing-session';
import { FakePaintProbe } from './fake-paint-probe';
import { Ink } from './ink';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { PaintReplayer } from './paint-replayer';
import { renderedScore } from './render-harness';
import { DEFAULT_VOICE_DIM_OPACITY, VoiceFilter } from './voice-filter';

describe('VoiceFilter', () => {
	const p1v1 = { partId: 'P1', staff: 1, voiceId: '1' };
	const p1v2 = { partId: 'P1', staff: 1, voiceId: '2' };
	const p1s2v5 = { partId: 'P1', staff: 2, voiceId: '5' };
	const p2v1 = { partId: 'P2', staff: 1, voiceId: '1' };

	it('leaves untagged structural ops undimmed under every focus', () => {
		const filter = new VoiceFilter({ partId: 'P1', voiceId: '1' });
		expect(filter.isDimmed(undefined)).toBe(false);
		expect(filter.isFocused(undefined)).toBe(false);
	});

	it('dims only other voices within the focused part, leaving other parts crisp', () => {
		const filter = new VoiceFilter({ partId: 'P1', voiceId: '1' });
		expect(filter.isFocused(p1v1)).toBe(true);
		expect(filter.isDimmed(p1v1)).toBe(false);
		expect(filter.isDimmed(p1v2)).toBe(true);
		expect(filter.isDimmed(p1s2v5)).toBe(true);
		expect(filter.isDimmed(p2v1)).toBe(false);
		expect(filter.isFocused(p2v1)).toBe(false);
	});

	it('matches across all parts when partId is omitted and narrows to one staff when staff is set', () => {
		const allParts = new VoiceFilter({ voiceId: '2' });
		expect(allParts.isDimmed(p1v1)).toBe(true);
		expect(allParts.isDimmed(p1v2)).toBe(false);
		expect(allParts.isDimmed(p2v1)).toBe(true);

		const oneStaff = new VoiceFilter({
			partId: 'P1',
			staff: 1,
			voiceId: '1',
		});
		expect(oneStaff.isDimmed(p1v2)).toBe(true);
		expect(oneStaff.isDimmed(p1s2v5)).toBe(false);
	});

	it('dims inactive voices across multiple paired staves while keeping each staff active voice crisp and unlisted staves untouched', () => {
		const p1s2v6 = { partId: 'P1', staff: 2, voiceId: '6' };
		const p1s3v9 = { partId: 'P1', staff: 3, voiceId: '9' };
		const paired = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 1, voiceId: '2' },
				{ staff: 2, voiceId: '6' },
			],
		});

		expect(paired.active).toBe(true);
		expect(paired.isFocused(p1v2)).toBe(true);
		expect(paired.isDimmed(p1v2)).toBe(false);
		expect(paired.isFocused(p1s2v6)).toBe(true);
		expect(paired.isDimmed(p1s2v6)).toBe(false);

		expect(paired.isFocused(p1v1)).toBe(false);
		expect(paired.isDimmed(p1v1)).toBe(true);
		expect(paired.isFocused(p1s2v5)).toBe(false);
		expect(paired.isDimmed(p1s2v5)).toBe(true);

		expect(paired.isFocused(p1s3v9)).toBe(false);
		expect(paired.isDimmed(p1s3v9)).toBe(false);
		expect(paired.isFocused(p2v1)).toBe(false);
		expect(paired.isDimmed(p2v1)).toBe(false);
		expect(paired.isFocused(undefined)).toBe(false);
		expect(paired.isDimmed(undefined)).toBe(false);
	});

	it('treats an empty voices list as inactive', () => {
		const empty = new VoiceFilter({ partId: 'P1', voices: [] });
		expect(empty.active).toBe(false);
		expect(empty.isFocused(p1v1)).toBe(false);
		expect(empty.isDimmed(p1v1)).toBe(false);
	});

	it('compares multi-staff VoiceFilter instances accurately in equals', () => {
		const a = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 1, voiceId: '2' },
				{ staff: 2, voiceId: '6' },
			],
		});
		const sameOrder = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 1, voiceId: '2' },
				{ staff: 2, voiceId: '6' },
			],
		});
		const swappedOrder = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 2, voiceId: '6' },
				{ staff: 1, voiceId: '2' },
			],
		});
		const differentTabVoice = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 1, voiceId: '2' },
				{ staff: 2, voiceId: '5' },
			],
		});
		const singleStaffOnly = new VoiceFilter({
			partId: 'P1',
			staff: 1,
			voiceId: '2',
		});
		const singleStaffViaList = new VoiceFilter({
			partId: 'P1',
			voices: [{ staff: 1, voiceId: '2' }],
		});
		const differentOpacity = new VoiceFilter({
			partId: 'P1',
			voices: [
				{ staff: 1, voiceId: '2' },
				{ staff: 2, voiceId: '6' },
			],
			opacity: 0.5,
		});

		expect(a.equals(sameOrder)).toBe(true);
		expect(a.equals(swappedOrder)).toBe(true);
		expect(a.equals(differentTabVoice)).toBe(false);
		expect(a.equals(singleStaffOnly)).toBe(false);
		expect(a.equals(differentOpacity)).toBe(false);
		expect(a.equals(VoiceFilter.NONE)).toBe(false);
		expect(singleStaffOnly.equals(singleStaffViaList)).toBe(true);
	});

	it('blends opaque ink colors cleanly against light and dark paper and falls back for translucent colors', () => {
		const filter = new VoiceFilter({ voiceId: '1', opacity: 0.25 });
		expect(filter.dimColor('#000000', '#ffffff')).toBe('rgb(191, 191, 191)');
		expect(filter.dimColor('#ffffff', '#000000')).toBe('rgb(64, 64, 64)');
		expect(filter.dimColor('#000000', null)).toBeNull();
		expect(filter.dimColor('rgba(0, 0, 0, 0.5)', '#ffffff')).toBeNull();
	});
});

describe('PaintList voice scoping', () => {
	it('attaches voice tags inside a scope, suspends on null, and restores on rewind', () => {
		const list = new PaintList();
		const ctx = new PaintContext(list, new FakePaintProbe(), null);
		const v1 = { partId: 'P1', staff: 1, voiceId: '1' };

		ctx.fillRect(0, 0, 10, 1); // structural
		list.pushVoice(v1);
		ctx.fillRect(10, 0, 5, 5); // voice 1
		const mark = list.mark();
		list.pushVoice(null);
		ctx.fillRect(20, 0, 2, 10); // mid-measure clef/barline inside voice
		list.popVoice();
		ctx.fillRect(30, 0, 5, 5); // back to voice 1

		expect(list.ops.map((op) => op.voice)).toEqual([
			undefined,
			v1,
			undefined,
			v1,
		]);

		list.rewind(mark);
		ctx.fillRect(40, 0, 5, 5);
		list.popVoice();
		ctx.fillRect(50, 0, 5, 5);

		expect(list.ops.map((op) => op.voice)).toEqual([
			undefined,
			v1,
			v1,
			undefined,
		]);
	});
});

describe('PaintReplayer voice dimming', () => {
	function spyContext() {
		const calls: Array<{
			kind: string;
			x: number;
			fillStyle: unknown;
			globalAlpha: unknown;
		}> = [];
		const ctx = {
			fillStyle: '#000000' as unknown,
			strokeStyle: '#000000' as unknown,
			globalAlpha: 1 as unknown,
			save() {},
			restore() {},
			beginPath() {},
			setTransform() {},
			setLineDash() {},
			fillRect(x: number) {
				calls.push({
					kind: 'fillRect',
					x,
					fillStyle: ctx.fillStyle,
					globalAlpha: ctx.globalAlpha,
				});
			},
			clearRect(x: number) {
				calls.push({
					kind: 'clearRect',
					x,
					fillStyle: ctx.fillStyle,
					globalAlpha: ctx.globalAlpha,
				});
			},
		};
		return {
			ctx: ctx as unknown as CanvasRenderingContext2D,
			calls,
		};
	}

	it('replays structural and dimmed ops first, then active voice ops on top, with blended ink', () => {
		const list = new PaintList();
		const paint = new PaintContext(list, new FakePaintProbe(), null);
		const v1 = { partId: 'P1', staff: 1, voiceId: '1' };
		const v2 = { partId: 'P1', staff: 1, voiceId: '2' };

		paint.setProp('fillStyle', Ink.NOTATION);
		paint.setProp('strokeStyle', Ink.NOTATION);
		paint.fillRect(1, 0, 50, 1); // staff line (untagged)
		list.pushVoice(v1);
		paint.fillRect(2, 0, 5, 5); // voice 1 (active)
		list.popVoice();
		list.pushVoice(v2);
		paint.clearRect(3, 0, 5, 5); // tab knockout (never dimmed)
		paint.fillRect(4, 0, 5, 5); // voice 2 (dimmed, shares PaintState with v1!)
		list.popVoice();

		const { ctx, calls } = spyContext();
		const replayer = new PaintReplayer(
			ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: Ink.DEFAULT,
				voiceFilter: new VoiceFilter({
					partId: 'P1',
					voiceId: '1',
					opacity: 0.25,
				}),
				paperColor: '#ffffff',
			},
		);
		replayer.replayAll(list.ops);
		replayer.finish();

		// Order: staff line (1), v2 clearRect (3), v2 dimmed fillRect (4), then active v1 fillRect (2) on top.
		expect(calls.map((c) => c.x)).toEqual([1, 3, 4, 2]);
		expect(calls[0]?.fillStyle).toBe('#000000');
		expect(calls[2]?.fillStyle).toBe('rgb(191, 191, 191)');
		expect(calls[2]?.globalAlpha).toBe(1);
		expect(calls[3]?.fillStyle).toBe('#000000');
		expect(calls[3]?.globalAlpha).toBe(1);
	});

	it('falls back to globalAlpha dimming when no opaque paper color is provided', () => {
		const list = new PaintList();
		const paint = new PaintContext(list, new FakePaintProbe(), null);
		paint.setProp('fillStyle', Ink.NOTATION);
		list.pushVoice({ partId: 'P1', staff: 1, voiceId: '2' });
		paint.fillRect(10, 0, 5, 5);
		list.popVoice();
		list.pushVoice({ partId: 'P1', staff: 1, voiceId: '1' });
		paint.fillRect(20, 0, 5, 5);
		list.popVoice();

		const { ctx, calls } = spyContext();
		const replayer = new PaintReplayer(
			ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: Ink.DEFAULT,
				voiceFilter: new VoiceFilter({ partId: 'P1', voiceId: '1' }),
			},
		);
		replayer.replayAll(list.ops);
		replayer.finish();

		expect(calls[0]?.x).toBe(10);
		expect(calls[0]?.globalAlpha).toBe(DEFAULT_VOICE_DIM_OPACITY);
		expect(calls[1]?.x).toBe(20);
		expect(calls[1]?.globalAlpha).toBe(1);
	});

	it('dims Voice 1 across both paired notation and TAB staves and paints active paired voices on top', () => {
		const list = new PaintList();
		const paint = new PaintContext(list, new FakePaintProbe(), null);
		const s1v1 = { partId: 'P1', staff: 1, voiceId: '1' };
		const s1v2 = { partId: 'P1', staff: 1, voiceId: '2' };
		const s2v5 = { partId: 'P1', staff: 2, voiceId: '5' };
		const s2v6 = { partId: 'P1', staff: 2, voiceId: '6' };

		paint.setProp('fillStyle', Ink.NOTATION);
		paint.setProp('strokeStyle', Ink.NOTATION);
		paint.fillRect(1, 0, 50, 1);
		list.pushVoice(s1v2);
		paint.fillRect(2, 0, 5, 5);
		list.popVoice();
		list.pushVoice(s1v1);
		paint.fillRect(3, 0, 5, 5);
		list.popVoice();
		list.pushVoice(s2v6);
		paint.fillRect(4, 0, 5, 5);
		list.popVoice();
		list.pushVoice(s2v5);
		paint.fillRect(5, 0, 5, 5);
		list.popVoice();

		const { ctx, calls } = spyContext();
		const replayer = new PaintReplayer(
			ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: Ink.DEFAULT,
				voiceFilter: new VoiceFilter({
					partId: 'P1',
					voices: [
						{ staff: 1, voiceId: '2' },
						{ staff: 2, voiceId: '6' },
					],
					opacity: 0.25,
				}),
				paperColor: '#ffffff',
			},
		);
		replayer.replayAll(list.ops);
		replayer.finish();

		// Structural (1), dimmed s1v1 (3), dimmed s2v5 (5), then active s1v2 (2) and s2v6 (4) on top.
		expect(calls.map((c) => c.x)).toEqual([1, 3, 5, 2, 4]);
		expect(calls[0]?.fillStyle).toBe('#000000');
		expect(calls[1]?.fillStyle).toBe('rgb(191, 191, 191)');
		expect(calls[2]?.fillStyle).toBe('rgb(191, 191, 191)');
		expect(calls[3]?.fillStyle).toBe('#000000');
		expect(calls[4]?.fillStyle).toBe('#000000');

		// When Voice 2 has no notes yet on either staff, Voice 1 on both staff 1 and staff 2 still dims together.
		const voice1Only = new PaintList();
		const paintOnly = new PaintContext(voice1Only, new FakePaintProbe(), null);
		paintOnly.setProp('fillStyle', Ink.NOTATION);
		paintOnly.setProp('strokeStyle', Ink.NOTATION);
		voice1Only.pushVoice(s1v1);
		paintOnly.fillRect(10, 0, 5, 5);
		voice1Only.popVoice();
		voice1Only.pushVoice(s2v5);
		paintOnly.fillRect(20, 0, 5, 5);
		voice1Only.popVoice();

		const emptyV2 = spyContext();
		const emptyV2Replayer = new PaintReplayer(
			emptyV2.ctx,
			Affine.IDENTITY,
			{ scale: 1, device: null },
			{
				ink: Ink.DEFAULT,
				voiceFilter: new VoiceFilter({
					partId: 'P1',
					voices: [
						{ staff: 1, voiceId: '2' },
						{ staff: 2, voiceId: '6' },
					],
					opacity: 0.25,
				}),
				paperColor: '#ffffff',
			},
		);
		emptyV2Replayer.replayAll(voice1Only.ops);
		emptyV2Replayer.finish();

		expect(emptyV2.calls.map((c) => c.x)).toEqual([10, 20]);
		expect(emptyV2.calls[0]?.fillStyle).toBe('rgb(191, 191, 191)');
		expect(emptyV2.calls[1]?.fillStyle).toBe('rgb(191, 191, 191)');
	});
});

describe('Paint-time voice tagging across full engraving', () => {
	it('tags voice-owned notation ops and leaves shared structural ink untagged', async () => {
		const document = await new DefaultScoreParser().parse(MULTI_VOICE_XML);
		const { stage } = await renderedScore(document);
		const ops = stage.engravings.at(-1)?.ops ?? [];
		expect(ops.length).toBeGreaterThan(0);

		const opsOfKind = (kind: string) =>
			ops.filter((op) => op.element?.kind === kind);

		// Structural furniture (staves, clefs including mid-measure clef, key/time signatures,
		// barlines, system connectors) must never carry a voice tag.
		const requiredStructuralKinds = [
			'stave',
			'clef',
			'staveconnector',
		] as const;
		expect(
			requiredStructuralKinds.map((kind) => opsOfKind(kind).length > 0),
		).toEqual([true, true, true]);
		const allStructuralKinds = [
			...requiredStructuralKinds,
			'stavebarline',
			'keysignature',
			'timesignature',
		];
		expect(
			allStructuralKinds.flatMap((kind) =>
				opsOfKind(kind).filter((op) => op.voice !== undefined),
			),
		).toEqual([]);

		// Voice-owned noteheads, rests, stems, beams, ties, slurs, lyrics, and hairpins carry voice tags.
		const voicesOf = (kind: string) =>
			new Set(
				opsOfKind(kind)
					.filter((op) => op.voice)
					.map((op) => `${op.voice?.partId}:${op.voice?.voiceId}`),
			);

		expect(voicesOf('notehead')).toEqual(new Set(['P1:1', 'P1:2', 'P2:1']));
		expect(voicesOf('rest')).toEqual(new Set(['P1:2']));
		expect(voicesOf('stem')).toEqual(new Set(['P1:1', 'P1:2']));
		expect(voicesOf('beam')).toEqual(new Set(['P1:1']));
		expect(voicesOf('tie')).toEqual(new Set(['P1:1']));
		expect(voicesOf('slur')).toEqual(new Set(['P1:1', 'P1:2']));
		expect(voicesOf('lyric')).toEqual(new Set(['P1:1']));
		expect(voicesOf('hairpin')).toEqual(new Set(['P1:1']));
		// Every notehead/rest/stem/beam/tie/slur/lyric/hairpin op must be tagged (zero leaks).
		const voiceOwnedKinds = [
			'notehead',
			'rest',
			'stem',
			'beam',
			'tie',
			'slur',
			'lyric',
			'hairpin',
		];
		expect(voiceOwnedKinds.map((kind) => opsOfKind(kind).length > 0)).toEqual(
			voiceOwnedKinds.map(() => true),
		);
		expect(
			voiceOwnedKinds.flatMap((kind) =>
				opsOfKind(kind).filter((op) => op.voice === undefined),
			),
		).toEqual([]);

		// Voice-scoped text/dynamics carry their voice tag while unscoped dynamics stay untagged.
		const textOps = ops.filter(
			(op) => op.call.kind === 'fillText' || op.call.kind === 'strokeText',
		);
		const dolce = textOps.find(
			(op) => op.call.kind === 'fillText' && op.call.text === 'dolce',
		);
		expect(dolce?.voice).toEqual({ partId: 'P1', staff: 1, voiceId: '1' });

		const untaggedDynamics = ops.filter(
			(op) =>
				op.element?.kind === 'words' &&
				op.voice === undefined &&
				op.call.kind === 'fillText',
		);
		expect(untaggedDynamics.length).toBeGreaterThan(0);

		const voiceDynamics = ops.filter(
			(op) =>
				op.element?.kind === 'words' &&
				op.voice !== undefined &&
				op.call.kind === 'fillText',
		);
		expect(
			new Set(
				voiceDynamics.map((op) => `${op.voice?.partId}:${op.voice?.voiceId}`),
			),
		).toEqual(new Set(['P1:1', 'P1:2']));
	});

	it('syncs Score.setVoiceFocus with EditingController only when dimInactiveVoices is enabled, without re-engraving', async () => {
		const document = await new DefaultScoreParser().parse(MULTI_VOICE_XML);
		const { score, stage } = await renderedScore(document);
		const session = new EditingSession(document);
		const initialEngravings = stage.engravings.length;

		// Default controller leaves voice focus untouched (opt-in).
		const manualFocus = { partId: 'P1', voiceId: '2' };
		score.setVoiceFocus(manualFocus);
		expect(score.getVoiceFocus()).toEqual(manualFocus);
		const passive = score.createEditingController(session);
		expect(score.getVoiceFocus()).toEqual(manualFocus);
		passive.dispose();
		expect(score.getVoiceFocus()).toEqual(manualFocus);

		// Opt-in controller follows session active voice and clears on disable/dispose.
		const active = score.createEditingController(session, {
			dimInactiveVoices: true,
		});
		const p1 = document.score.parts[0];
		expect(p1).toBeDefined();
		expect(score.getVoiceFocus()).toEqual({ partId: 'P1', voiceId: '1' });

		if (p1) {
			session.setActiveVoice({ part: p1, voice: '2' });
		}
		expect(score.getVoiceFocus()).toEqual({ partId: 'P1', voiceId: '2' });

		active.setEnabled(false);
		expect(score.getVoiceFocus()).toBeNull();
		active.setEnabled(true);
		expect(score.getVoiceFocus()).toEqual({ partId: 'P1', voiceId: '2' });

		active.setDimInactiveVoices(false);
		expect(score.getVoiceFocus()).toBeNull();
		active.setDimInactiveVoices(true);
		expect(score.getVoiceFocus()).toEqual({ partId: 'P1', voiceId: '2' });

		active.dispose();
		expect(score.getVoiceFocus()).toBeNull();
		// Zero re-engraving across all focus switches.
		expect(stage.engravings.length).toBe(initialEngravings);
		session.dispose();
		score.dispose();
	});
});

const MULTI_VOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
    <score-part id="P2"><part-name>Violin</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="below">
        <direction-type><dynamics><mf/></dynamics></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><dynamics><f/></dynamics></direction-type>
        <voice>1</voice>
        <staff>1</staff>
      </direction>
      <direction placement="above">
        <direction-type><words>dolce</words></direction-type>
        <voice>1</voice>
        <staff>1</staff>
      </direction>
      <direction placement="above">
        <direction-type><wedge type="crescendo"/></direction-type>
        <voice>1</voice>
        <staff>1</staff>
      </direction>
      <note>
        <pitch><step>C</step><alter>1</alter><octave>6</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <accidental>sharp</accidental>
        <beam number="1">begin</beam>
        <notations>
          <slur type="start" number="1"/>
          <articulations><staccato/></articulations>
        </notations>
        <lyric number="1"><syllabic>begin</syllabic><text>hel</text></lyric>
      </note>
      <note>
        <pitch><step>B</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>eighth</type>
        <beam number="1">end</beam>
        <notations>
          <slur type="stop" number="1"/>
          <tied type="start"/>
        </notations>
        <lyric number="1"><syllabic>end</syllabic><text>lo</text><extend type="start"/></lyric>
      </note>
      <note>
        <pitch><step>B</step><octave>5</octave></pitch>
        <duration>4</duration>
        <voice>1</voice>
        <type>half</type>
        <notations><tied type="stop"/></notations>
        <lyric number="1"><extend type="stop"/></lyric>
      </note>
      <barline location="middle"><bar-style>dashed</bar-style></barline>
      <attributes>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type><wedge type="stop"/></direction-type>
        <voice>1</voice>
        <staff>1</staff>
      </direction>
      <note>
        <pitch><step>A</step><octave>5</octave></pitch>
        <duration>2</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
      <backup><duration>8</duration></backup>
      <direction placement="below">
        <direction-type><dynamics><p/></dynamics></direction-type>
        <voice>2</voice>
        <staff>1</staff>
      </direction>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>3</duration>
        <voice>2</voice>
        <type>quarter</type>
        <dot/>
        <notations>
          <fermata/>
          <slur type="start" number="2"/>
        </notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration>
        <voice>2</voice>
        <type>eighth</type>
        <notations><slur type="stop" number="2"/></notations>
      </note>
      <note>
        <rest/>
        <duration>4</duration>
        <voice>2</voice>
        <type>half</type>
      </note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>8</duration>
        <voice>1</voice>
        <type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>`;
