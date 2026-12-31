import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { renderedScore } from './render-harness';

describe('tuplet timing alignment', () => {
	it('aligns TAB notes after a tuplet containing rests without drawing a TAB tuplet', async () => {
		const xml = grandStaffXml(
			[
				`<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="start"/></notations></note>
				<note><rest/><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
				<note><rest/><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="stop"/></notations></note>
				<note><pitch><step>B</step><octave>4</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
				<backup><duration>192</duration></backup>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff><notations><tuplet type="start"/><technical><string>1</string><fret>3</fret></technical></notations></note>
				<note><rest/><duration>16</duration><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff></note>
				<note><rest/><duration>16</duration><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff><notations><tuplet type="stop"/></notations></note>
				<note><pitch><step>B</step><octave>4</octave></pitch><duration>48</duration><voice>5</voice><type>quarter</type><staff>2</staff><notations><technical><string>1</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>96</duration><voice>5</voice><type>half</type><staff>2</staff><notations><technical><string>1</string><fret>0</fret></technical></notations></note>`,
			],
			{ tab: true },
		);
		const { staff1, staff2, ops } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(5);
		expect(staff2).toHaveLength(3);
		expect(Math.abs((staff1[0] ?? 0) - (staff2[0] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[3] ?? 0) - (staff2[1] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[4] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		const tupletLabels = ops.filter(
			(op) => op.call.kind === 'fillText' && op.call.text === '\uE883',
		);
		expect(tupletLabels).toHaveLength(1);
	});

	it('aligns TAB notes after a tuplet containing a tied held note', async () => {
		const xml = grandStaffXml(
			[
				`<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><tie type="start"/><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="start"/><tied type="start"/></notations></note>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><tie type="stop"/><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tied type="stop"/></notations></note>
				<note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="stop"/></notations></note>
				<note><pitch><step>B</step><octave>4</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
				<backup><duration>192</duration></backup>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><tie type="start"/><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff><notations><tuplet type="start"/><tied type="start"/><technical><string>1</string><fret>3</fret></technical></notations></note>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><tie type="stop"/><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff><notations><tied type="stop"/><technical><string>1</string><fret>3</fret></technical></notations></note>
				<note><pitch><step>A</step><octave>4</octave></pitch><duration>16</duration><voice>5</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff><notations><tuplet type="stop"/><technical><string>1</string><fret>5</fret></technical></notations></note>
				<note><pitch><step>B</step><octave>4</octave></pitch><duration>48</duration><voice>5</voice><type>quarter</type><staff>2</staff><notations><technical><string>1</string><fret>7</fret></technical></notations></note>
				<note><pitch><step>E</step><octave>4</octave></pitch><duration>96</duration><voice>5</voice><type>half</type><staff>2</staff><notations><technical><string>1</string><fret>0</fret></technical></notations></note>`,
			],
			{ tab: true },
		);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(5);
		expect(staff2).toHaveLength(4);
		expect(Math.abs((staff1[2] ?? 0) - (staff2[1] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[3] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[4] ?? 0) - (staff2[3] ?? 0))).toBeLessThan(3);
	});

	it('takes ticks from time-modification when tuplet-normal uses another note value', async () => {
		const quintuplet = (normalNum: number, normalType: string) => `
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">begin</beam><beam number="2">begin</beam><notations><tuplet type="start"><tuplet-actual><tuplet-number>5</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>${normalNum}</tuplet-number><tuplet-type>${normalType}</tuplet-type></tuplet-normal></tuplet></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>9</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>9</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">end</beam><beam number="2">end</beam><notations><tuplet type="stop"/></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;
		const xml = grandStaffXml([
			`${quintuplet(2, 'eighth')}${quintuplet(1, 'quarter')}${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(12);
		expect(staff2).toHaveLength(8);
		expect(Math.abs((staff1[5] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[6] ?? 0) - (staff2[4] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[11] ?? 0) - (staff2[6] ?? 0))).toBeLessThan(3);
	});

	it('scales partial-bar time-modification notes that have no tuplet marker', async () => {
		const triplet = `
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">begin</beam></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">end</beam></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;
		const xml = grandStaffXml([`${triplet}${triplet}${PLAIN_EIGHTHS_STAFF2}`]);
		const { staff1, staff2, ops } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(8);
		expect(staff2).toHaveLength(8);
		expect(Math.abs((staff1[3] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[4] ?? 0) - (staff2[4] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[7] ?? 0) - (staff2[6] ?? 0))).toBeLessThan(3);
		const tupletLabels = ops.filter(
			(op) => op.call.kind === 'fillText' && op.call.text === '\uE883',
		);
		expect(tupletLabels).toHaveLength(0);
	});

	it('prints tuplet-actual and tuplet-normal numbers for display while timing from time-modification', async () => {
		const quintuplet = (
			normalNum: number,
			normalType: string,
			showType: 'none' | 'both',
		) => `
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">begin</beam><beam number="2">begin</beam><notations><tuplet type="start" show-number="both" show-type="${showType}"><tuplet-actual><tuplet-number>5</tuplet-number><tuplet-type>16th</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>${normalNum}</tuplet-number><tuplet-type>${normalType}</tuplet-type></tuplet-normal></tuplet></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>10</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>9</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam><beam number="2">continue</beam></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>9</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>5</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><beam number="1">end</beam><beam number="2">end</beam><notations><tuplet type="stop"/></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`;
		const xml = grandStaffXml([
			`${quintuplet(2, 'eighth', 'none')}${quintuplet(1, 'quarter', 'both')}${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const { staff1, staff2, ops } = await noteXsByStaff(xml);
		expect(Math.abs((staff1[5] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[11] ?? 0) - (staff2[6] ?? 0))).toBeLessThan(3);
		const texts = ops
			.filter((op) => op.call.kind === 'fillText')
			.map((op) => (op.call.kind === 'fillText' ? op.call.text : ''));
		expect(texts).toContain('\uE885\uE88A\uE882');
		expect(texts).toContain('\uE88A\uE881');
	});

	it('aligns nested tuplets against a plain staff without double-scaling', async () => {
		const xml = grandStaffXml(
			[
				`<note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet number="1" type="start"><tuplet-actual><tuplet-number>3</tuplet-number></tuplet-actual></tuplet></notations></note>
				<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>9</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><notations><tuplet number="2" type="start"><tuplet-actual><tuplet-number>3</tuplet-number></tuplet-actual></tuplet></notations></note>
				<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>9</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff></note>
				<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>16th</type><time-modification><actual-notes>9</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><notations><tuplet number="2" type="stop"/></notations></note>
				<note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet number="1" type="stop"/></notations></note>
				<note><pitch><step>E</step><octave>5</octave></pitch><duration>36</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
				<note><pitch><step>G</step><octave>5</octave></pitch><duration>72</duration><voice>1</voice><type>half</type><staff>1</staff></note>
				<backup><duration>144</duration></backup>
				<note><pitch><step>C</step><octave>3</octave></pitch><duration>36</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
				<note><pitch><step>C</step><octave>3</octave></pitch><duration>36</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
				<note><pitch><step>C</step><octave>3</octave></pitch><duration>72</duration><voice>5</voice><type>half</type><staff>2</staff></note>`,
			],
			{ divisions: 36 },
		);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(7);
		expect(staff2).toHaveLength(3);
		expect(Math.abs((staff1[5] ?? 0) - (staff2[1] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[6] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
	});

	it('aligns tuplets crossing a barline against a plain staff', async () => {
		const xml = grandStaffXml([
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><notations><tuplet type="start"/></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
			`<note><pitch><step>G</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>6</actual-notes><normal-notes>4</normal-notes></time-modification><staff>1</staff><notations><tuplet type="stop"/></notations></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const m1 = await noteXsByStaff(xml, 0);
		const m2 = await noteXsByStaff(xml, 1);
		expect(Math.abs((m1.staff1[1] ?? 0) - (m1.staff2[4] ?? 0))).toBeLessThan(3);
		expect(Math.abs((m2.staff1[3] ?? 0) - (m2.staff2[4] ?? 0))).toBeLessThan(3);
	});

	it('aligns cross-staff tuplets against a plain staff', async () => {
		const xml = grandStaffXml([
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="start"/></notations></note>
			<note><pitch><step>G</step><octave>3</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>2</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><notations><tuplet type="stop"/></notations></note>
			<note><pitch><step>G</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			<backup><duration>192</duration></backup>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>48</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>48</duration><voice>5</voice><type>quarter</type><staff>2</staff></note>
			<note><pitch><step>C</step><octave>3</octave></pitch><duration>96</duration><voice>5</voice><type>half</type><staff>2</staff></note>`,
		]);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(4);
		expect(staff2).toHaveLength(4);
		expect(Math.abs((staff1[2] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[3] ?? 0) - (staff2[3] ?? 0))).toBeLessThan(3);
	});

	it('aligns two-note tremolos against a plain staff without double-scaling', async () => {
		const xml = grandStaffXml([
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>half</type><time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification><staff>1</staff><notations><ornaments><tremolo type="start">3</tremolo></ornaments></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>half</type><time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification><staff>1</staff><notations><ornaments><tremolo type="stop">3</tremolo></ornaments></notations></note>
			<note><pitch><step>G</step><octave>5</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(3);
		expect(staff2).toHaveLength(8);
		expect(Math.abs((staff1[1] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[2] ?? 0) - (staff2[4] ?? 0))).toBeLessThan(3);
	});

	it('aligns modern and dotted single-note tremolo tuplets against a plain staff', async () => {
		const xml = grandStaffXml([
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification><staff>1</staff><notations><tuplet number="1" type="start"/><tuplet number="1" type="stop"/><ornaments><tremolo type="single">1</tremolo></ornaments></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>48</duration><voice>1</voice><type>quarter</type><dot/><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification><staff>1</staff><notations><tuplet number="1" type="start"/><tuplet number="1" type="stop"/><ornaments><tremolo type="single">1</tremolo></ornaments></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>96</duration><voice>1</voice><type>half</type><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const { staff1, staff2 } = await noteXsByStaff(xml);
		expect(staff1).toHaveLength(3);
		expect(staff2).toHaveLength(8);
		expect(Math.abs((staff1[1] ?? 0) - (staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((staff1[2] ?? 0) - (staff2[4] ?? 0))).toBeLessThan(3);
	});

	it('keeps ordinary triplets and whole-bar polymeters aligned (controls)', async () => {
		const xml = grandStaffXml([
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">begin</beam><notations><tuplet type="start"/></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">continue</beam></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff><beam number="1">end</beam><notations><tuplet type="stop"/></notations></note>
			<note><pitch><step>G</step><octave>5</octave></pitch><duration>144</duration><voice>1</voice><type>half</type><dot/><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
			`<note><pitch><step>C</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>F</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>G</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			<note><pitch><step>A</step><octave>5</octave></pitch><duration>32</duration><voice>1</voice><type>quarter</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
			${PLAIN_EIGHTHS_STAFF2}`,
		]);
		const m1 = await noteXsByStaff(xml, 0);
		const m2 = await noteXsByStaff(xml, 1);
		expect(Math.abs((m1.staff1[3] ?? 0) - (m1.staff2[2] ?? 0))).toBeLessThan(3);
		expect(Math.abs((m2.staff1[3] ?? 0) - (m2.staff2[4] ?? 0))).toBeLessThan(3);
	});
});

const PLAIN_EIGHTHS_STAFF2 = `<backup><duration>192</duration></backup>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">begin</beam></note>
  <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>5</voice><type>eighth</type><staff>2</staff><beam number="1">end</beam></note>`;

function grandStaffXml(
	measures: string[],
	opts: GrandStaffXmlOptions = {},
): string {
	const divisions = opts.divisions ?? 48;
	const clef2 = opts.tab
		? `<clef number="2"><sign>TAB</sign><line>5</line></clef><staff-details number="2"><staff-lines>6</staff-lines></staff-details>`
		: `<clef number="2"><sign>F</sign><line>4</line></clef>`;
	const attrs = `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>${clef2}</attributes>`;
	const body = measures
		.map(
			(m, i) =>
				`<measure number="${i + 1}">${i === 0 ? attrs : ''}${m}</measure>`,
		)
		.join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name></part-name></score-part></part-list>
  <part id="P1">${body}</part>
</score-partwise>`;
}

interface GrandStaffXmlOptions {
	tab?: boolean;
	divisions?: number;
}

async function noteXsByStaff(xml: string, measureIndex = 0) {
	const doc = new MDOMParser().parseFromString(xml);
	const { score, stage } = await renderedScore(doc);
	const elements = score.getElements();
	const measure = elements.measures()[measureIndex];
	if (!measure) {
		throw new Error(`expected measure ${measureIndex}`);
	}
	const staves = measure.getStaves();
	const s1 = staves[0]?.getRect();
	const s2 = staves[1]?.getRect();
	if (!s1 || !s2) {
		throw new Error('expected two staves');
	}
	const midY = (s1.bottom + s2.y) / 2;
	const notes = elements
		.notes()
		.filter((n) => n.rect.x >= s1.x - 5 && n.rect.x <= s1.right + 5);
	const staff1 = notes
		.filter((n) => n.rect.y + n.rect.h / 2 < midY)
		.sort((a, b) => a.rect.x - b.rect.x)
		.map((n) => n.rect.x + n.rect.w / 2);
	const staff2 = notes
		.filter((n) => n.rect.y + n.rect.h / 2 >= midY)
		.sort((a, b) => a.rect.x - b.rect.x)
		.map((n) => n.rect.x + n.rect.w / 2);
	const ops = stage.engravings.at(-1)?.ops ?? [];
	return { staff1, staff2, ops, s1, s2 };
}
