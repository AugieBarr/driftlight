/* Driftlight audio: soft, layered music and sound effects, all synthesized with Web Audio.
   One sequencer plays tracks written as data (patterns per channel). Voices are built from sine,
   triangle and a band-limited soft wave only, every channel sits behind a low-pass, and the master
   has a high-shelf cut, a low-pass, a gentle compressor and a soft ceiling. A shared generated
   reverb and a tempo-synced ping-pong delay give the space. The live path and the offline test
   path (_render) share the same graph builder and synthesis functions. */
(function (DL) {
  'use strict';

  var LOOKAHEAD = 0.12;   // seconds scheduled ahead of currentTime
  var TICK_MS = 25;       // scheduler timer
  var XFADE = 0.6;        // crossfade between tracks, seconds
  var CEIL = 0.86;        // the soft ceiling can never exceed this
  // Gain staging, set from measurement (see dev/audio.html). Music sits under the effects, and both
  // run under the compressor threshold at default volume so it only works as a safety net.
  var CFG = { musicTrim: 0.7, sfxTrim: 0.5, post: 0.7, thr: -12, knee: 10, ratio: 4,
    shelfHz: 4200, shelfDb: -6, lpHz: 6000, revRet: 0.9, sfxRev: 0.22 };

  var NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var MAJ = [0, 2, 4, 5, 7, 9, 11];
  var PENT = [0, 2, 4, 7, 9];
  var MODES = { major: MAJ, minor: [0, 2, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11] };
  var REL_MAJOR = { major: 0, minor: 3, lydian: 7 };   // where the related major scale sits
  // Chord spellings: root, third (or the suspended note), fifth, then the colour notes.
  var QUAL = {
    '': [0, 4, 7], m: [0, 3, 7], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10],
    maj7: [0, 4, 7, 11], '9': [0, 4, 7, 10, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14],
    add9: [0, 4, 7, 14], sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 14],
    'maj7#11': [0, 4, 7, 11, 18], m7b5: [0, 3, 6, 10]
  };

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function mod12(x) { return ((x % 12) + 12) % 12; }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function pcOf(s) { return (NOTE_PC[s.charAt(0)] + (s.charAt(1) === '#' ? 1 : s.charAt(1) === 'b' ? -1 : 0) + 12) % 12; }
  function lcg(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function hash(a, b) { var x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); }

  /* ---------- instruments ----------
     mix: oscillators that share the note envelope, each [wave, pitch ratio, level, detune in cents].
     tine: a short extra partial [ratio, level, decay time constant]. fm: a sine modulating the first
     oscillator [ratio, index at the attack, index it settles to, time constant].
     a attack, d decay time, s sustain level, r release, gate share of the written length,
     ring a minimum sounding time for struck sounds, bend a pitch slide [from ratio, to ratio, seconds]. */
  var INST = {
    ep:    { mix: [['sin', 1, 1, 0]], fm: [1, 1.3, 0.2, 0.16], tine: [4, 0.1, 0.035], a: 0.012, d: 1.5, s: 0.12, r: 0.22, gate: 0.98 },
    kal:   { mix: [['sin', 1, 1, 0]], tine: [3, 0.3, 0.05], a: 0.008, d: 0.6, s: 0, r: 0.1, ring: 0.75 },
    mal:   { mix: [['sin', 1, 1, 0]], tine: [4, 0.22, 0.03], a: 0.008, d: 0.32, s: 0, r: 0.08, ring: 0.42 },
    pluck: { mix: [['tri', 1, 0.7, -4], ['sin', 1, 0.6, 4]], a: 0.01, d: 0.42, s: 0, r: 0.1, ring: 0.5 },
    cel:   { mix: [['sin', 1, 1, 0], ['sin', 2, 0.14, 3]], tine: [3, 0.1, 0.05], a: 0.01, d: 1.3, s: 0, r: 0.2, ring: 1.2 },
    bell:  { mix: [['sin', 1, 1, 0], ['sin', 2, 0.16, 2]], tine: [2.76, 0.12, 0.22], a: 0.01, d: 2.2, s: 0, r: 0.3, ring: 2.0 },
    lead:  { mix: [['sin', 1, 1, -4], ['tri', 1, 0.3, 5]], a: 0.035, d: 0.5, s: 0.8, r: 0.22, gate: 0.97 },
    pad:   { mix: [['soft', 1, 1, 0]], a: 0.5, d: 1.0, s: 0.85, r: 0.8, gate: 1 },
    drone: { mix: [['tri', 1, 0.8, -5], ['sin', 1, 0.8, 5]], a: 0.8, d: 1.0, s: 0.9, r: 1.2, gate: 1 },
    bass:  { mix: [['sin', 1, 1, 0], ['tri', 1, 0.4, 0]], a: 0.014, d: 0.5, s: 0.75, r: 0.12, gate: 0.92 },
    chirp: { mix: [['sin', 1, 1, 0]], bend: [0.78, 1.16, 0.06], a: 0.012, d: 0.1, s: 0, r: 0.03, ring: 0.085 }
  };

  /* ---------- the music, as data ----------
     Melody patterns: bars split by |, tokens split by spaces. A token is a note (F#5), a rest (.)
     or a hold (-). The number of tokens in a bar sets its grid (8 tokens in 4/4 = eighth notes).
     Chord patterns use digits instead of notes, read against the section's chord list: 1 is the
     lowest chord tone in the channel's register, 2 the next one up; several digits in one token
     sound together. For the bass the digits name the chord's root, third, fifth, seventh (1 3 5 7)
     and the octave (8). Pad patterns use x to sound the whole chord. Percussion rows have one
     character per sixteenth: x hit, X accent, o ghost. k soft kick, b brush, s shaker, r wood tick,
     t low drum, w a slow breath of wind. A pattern that is missing or null in a section is silent
     there, which is how parts come and go over the loop. */
  function bars8(map) {            // eight bars of rests with the given bars filled in (1-based)
    var a = [], i;
    for (i = 1; i <= 8; i++) a.push(map[i] || '.');
    return a.join(' | ');
  }
  // The standard band. Each track lists the parts it uses and overrides what differs.
  var BAND = {
    pad:   { type: 'pad', inst: 'pad', lo: 54, vol: 0.042, lp: 1300, rev: 0.5, chorus: 1 },
    bass:  { type: 'chord', voicing: 'root', inst: 'bass', lo: 38, vol: 0.115, lp: 520 },
    arp:   { type: 'chord', inst: 'kal', lo: 60, vol: 0.14, lp: 3400, dly: 0.35, rev: 0.3, pan: -0.3 },
    mel:   { type: 'mel', inst: 'ep', vol: 0.26, lp: 4000, dly: 0.25, rev: 0.35, chorus: 0.7, pan: 0.12 },
    lead:  { type: 'mel', inst: 'lead', vol: 0.12, lp: 3000, vib: 4, dly: 0.3, rev: 0.5, pan: -0.12 },
    comp:  { type: 'chord', voicing: 'upper', inst: 'ep', lo: 57, vol: 0.11, lp: 2200, rev: 0.35, pan: 0.3 },
    orn:   { type: 'mel', inst: 'bell', vol: 0.09, lp: 3200, dly: 0.5, rev: 0.6, pan: 0.4 },
    bird:  { type: 'mel', inst: 'chirp', vol: 0.11, lp: 3600, dly: 0.3, rev: 0.6, pan: -0.5 },
    perc:  { type: 'drums', vol: 1.3, rev: 0.25 },
    arp2:  { type: 'chord', inst: 'mal', lo: 72, vol: 0.09, lp: 3000, dly: 0.4, rev: 0.4, pan: 0.35, at: 0.3 },
    perc2: { type: 'drums', vol: 0.5, rev: 0.2, at: 0.3 },
    ten:   { type: 'mel', inst: 'drone', vol: 0.05, lp: 1500, rev: 0.5, pan: 0.2, at: 0.5 },
    perc3: { type: 'drums', vol: 0.5, rev: 0.2, at: 0.7 }
  };
  function band(ids, over) {
    return ids.map(function (id) {
      var C = { id: id, src: id }, k, b = BAND[id], o = (over && over[id]) || {};
      for (k in b) C[k] = b[k];
      for (k in o) C[k] = o[k];
      return C;
    });
  }

  var TRACKS = {

    /* D major, 72 bpm. An electric-piano tune that rises a third and rests on the ninth, over a
       kalimba figure. The second half borrows the minor fourth chord (the B flat). */
    title: {
      bpm: 72, spb: 16, key: 'D', mode: 'major', extra: ['Bb'], gain: 1, tone: [2800, 4200],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 3, fb: 0.32, wet: 0.5 },
      sections: {
        A: {
          chords: 'Dmaj9 | Bm7 | Gmaj7 | A7sus4 | Dmaj9 | F#m7 | Gmaj9 | A7sus4,A7',
          pad: 'x',
          bass: '1 - - - - - 5 -',
          arp: '1 . 3 2 . 4 3 .',
          orn: '. . . . | . . . F#6 | . . . . | . A5 . . | . . . . | . . . E6 | . . . . | . . E6 .',
          perc: { w: 'x............... | ................ | ................ | ................' },
          perc2: { k: 'x.........x.....', b: '....x.......x...', s: '..o...o...o...o.' },
          arp2: '. 1 . 3 . 2 . 4'
        },
        A2: {
          inherit: 'A', orn: null,
          mel: 'F#5 - A5 - E5 - - - | . . D5 - F#5 - - . | . . B4 D5 F#5 - E5 - | D5 - - - . . . . | ' +
               'F#5 - A5 - B5 - - - | . . A5 - E5 - C#5 - | D5 - - E5 F#5 - A5 - | E5 - - - . . . .',
          perc: { s: '..o...o...o...o.' }
        },
        B: {
          chords: 'Em9 | A7sus4 | F#m7 | Bm9 | Gmaj7 | Gm6 | Dmaj9 | A7sus4',
          pad: 'x',
          bass: '1 - - - . 1 5 -',
          arp: '. 2 3 . 4 . 3 2',
          comp: '. . 234 - . . . .',
          lead: 'G5 - - - F#5 - - - | E5 - - - - - D5 - | C#5 - - - E5 - - - | D5 - - - - - . . | ' +
                'B5 - - - A5 - F#5 - | Bb5 - - - - - G5 - | F#5 - - - - - E5 - | D5 - - - . . . .',
          orn: '. . . . | . . A5 . | . . . . | . . . F#6 | . . . . | . . . D6 | . . . . | . . A5 .',
          perc: { b: '....o.......o...' },
          perc2: { k: 'x.........x.....', b: '....x.......x...', s: '..o...o...o...o.' },
          arp2: '. 3 . 2 . 4 . 2'
        },
        A3: {
          inherit: 'A2',
          mel: 'F#5 - A5 - E5 - - - | . . D5 F#5 A5 - F#5 - | . . B4 D5 F#5 - G5 - | E5 - - - . . . . | ' +
               'A5 - B5 - C#6 - - - | . . A5 - E5 - C#5 - | D5 - - E5 F#5 - D5 - | D5 - - - C#5 - . .',
          lead: '. . | A4 - | . . | G4 - | . . | C#5 - | B4 - | A4 G4',
          bird: bars8({ 3: '. . . . . . . . . . . . A6 . A6 .', 7: '. . . . . . . . F#6 . A6 . . . . .' })
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'bird', 'perc', 'arp2', 'perc2'],
        { arp: { lo: 62 }, arp2: { lo: 74, at: 0.6 } })
    },

    /* G major, 84 bpm, a light swing. A kalimba tune that climbs the chord and steps back down,
       answered by a soft whistle. The second half borrows E7 (the G sharp) to lean into A minor. */
    meadow: {
      bpm: 84, spb: 16, key: 'G', mode: 'major', extra: ['G#'], gain: 1, swing: 0.16, tone: [2800, 4400],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 3, fb: 0.3, wet: 0.45 },
      sections: {
        A: {
          chords: 'Gmaj7 | Em9 | Cmaj9 | D7sus4 | Gmaj7 | Bm7 | Cmaj7 | D9sus4,D7',
          pad: 'x',
          bass: '1 - - . 1 - 5 -',
          arp: '1 . 2 3 . 2 4 .',
          bird: bars8({ 2: '. . . . . . . . E6 . E6 . . . . .', 6: '. . . . . . . . . . D6 . F#6 . . .' }),
          perc: { s: '..o...o...o...o.' },
          perc2: { k: 'x.......x.x.....', b: '....x.......x...', s: 'x...x...x...x...' },
          arp2: '. 2 . 4 . 3 . 2'
        },
        A2: {
          inherit: 'A', bird: null,
          mel: '. B4 D5 G5 - F#5 - D5 | E5 - - - . . . . | . C5 E5 G5 - D5 - E5 | D5 - - - . . . . | ' +
               '. B4 D5 G5 - A5 - B5 | A5 - - F#5 - - D5 - | E5 - - G5 - - E5 - | D5 - - - F#5 - . .'
        },
        B: {
          chords: 'Am9 | D7sus4 | Gmaj9 | E7 | Am7 | Cmaj7 | Gadd9 | D7sus4',
          pad: 'x',
          bass: '1 - - - - - 5 -',
          arp: '3 . 2 . 4 . 2 3',
          comp: '. . 234 - . . . .',
          lead: 'C5 - - - B4 - - - | A4 - - - - - G4 - | B4 - - - D5 - - - | E5 - - - G#5 - - - | ' +
                'A5 - - - G5 - E5 - | G5 - - - E5 - - - | D5 - - - - - A4 - | G4 - - - . . . .',
          perc: { b: '....o.......o...' },
          perc2: { k: 'x.......x.x.....', b: '....x.......x...', s: 'x...x...x...x...' },
          arp2: '. 4 . 2 . 3 . 2'
        },
        A3: {
          inherit: 'A2',
          mel: '. B4 D5 G5 - F#5 - D5 | E5 - - G5 - - B5 - | A5 - - G5 - E5 - - | D5 - - - . . . . | ' +
               '. D5 G5 B5 - A5 - G5 | F#5 - - D5 - - A5 - | G5 - - E5 - - C5 - | D5 - - - . . . .',
          lead: '. . | B4 - | . . | A4 - | . . | D5 - | E5 - | C5 A4',
          orn: '. . . . | . . . . | . . . . | . . A5 . | . . . . | . . . . | . . . . | . . . D6'
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'bird', 'perc', 'arp2', 'perc2'],
        { pad: { lo: 55 }, bass: { lo: 40 }, arp: { inst: 'pluck', lo: 59, vol: 0.13 }, mel: { inst: 'kal', vol: 0.3, chorus: 0 },
          comp: { lo: 59 }, arp2: { lo: 71, at: 0.6 } })
    },

    /* F lydian, 6/8 at 76. A celesta tune that keeps touching the raised fourth (B natural) over a
       floating F and G; the middle section darkens for one bar with B flat. */
    wood: {
      bpm: 76, spb: 12, key: 'F', mode: 'lydian', extra: ['Bb'], gain: 1, tone: [2700, 4100],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 4, fb: 0.34, wet: 0.5 },
      sections: {
        A: {
          chords: 'Fmaj7 | G/F | Fmaj7 | Em7 | Dm9 | Am7 | G6 | Fmaj7#11',
          pad: 'x',
          bass: '1 - - - - -',
          arp: '1 . 3 4 . 2',
          bird: bars8({ 2: '. . . . . . C6 . E6 . . .', 4: '. . . . . . . . D6 . D6 .', 7: '. . . . . . B5 . D6 . . .' }),
          perc: { w: 'x........... | ............ | ............ | ............', s: 'o...........' },
          perc2: { k: 'x...........', b: '......x.....', s: 'x.o.o.x.o.o.' },
          arp2: '. 2 . . 4 3'
        },
        A2: {
          inherit: 'A', bird: null,
          mel: 'A5 - - C6 - B5 | G5 - - D5 - - | E5 - - A5 - G5 | B5 - - - - . | ' +
               'A5 - - F5 - E5 | C5 - - E5 - G5 | B5 - - D6 - B5 | A5 - - - - .',
          perc: { s: 'x.....o.....' }
        },
        B: {
          chords: 'Dm9 | Am9 | Bbmaj7 | Cmaj7 | Dm9 | Em7 | G7sus4 | G',
          pad: 'x',
          bass: '1 - - - 5 -',
          arp: '1 2 . 4 3 .',
          comp: '. . 234 - - .',
          lead: 'F5 E5 | C5 B4 | D5 F5 | E5 - | A5 F5 | G5 D5 | C5 - | B4 -',
          orn: '. . . | . . . | . . A5 | . . . | . . . | . . . | . . . | . D6 .',
          perc: { w: 'x........... | ............ | ............ | ............', s: 'x.....o.....' },
          perc2: { k: 'x...........', b: '......x.....', s: 'x.o.o.x.o.o.' },
          arp2: '. 3 . . 2 4'
        },
        A3: {
          inherit: 'A2',
          mel: 'C6 - - A5 - B5 | D6 - - B5 - G5 | A5 - - E5 - G5 | G5 - - - - . | ' +
               'F5 - - A5 - C6 | E6 - - C6 - A5 | G5 - - B5 - D6 | C6 - - - - .',
          lead: '. | D5 | . | B4 | . | E5 | D5 | C5',
          bird: bars8({ 4: '. . . . . . . . E6 . E6 .' })
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'bird', 'perc', 'arp2', 'perc2'],
        { pad: { lo: 53 }, bass: { lo: 38 }, mel: { inst: 'cel', vol: 0.2, chorus: 0, rev: 0.5, dly: 0.35 }, arp2: { lo: 72, at: 0.6 } })
    },

    /* E minor, 112 bpm. The pulse comes from a steady low eighth-note bass, a soft four-beat thump
       and a quick kalimba figure, never from volume. D sharp (over B7) is deliberate. */
    chase: {
      bpm: 112, spb: 16, key: 'E', mode: 'minor', extra: ['D#'], gain: 1, tone: [2500, 4000],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 3, fb: 0.3, wet: 0.45 },
      sections: {
        A: {
          chords: 'Em9 | Cmaj7 | Am9 | Bm7 | Em9 | Cmaj7 | Am7 | B7sus4,B7',
          pad: 'x',
          bass: '1 1 1 1 1 1 1 5',
          arp: '1 3 2 3 4 3 2 3',
          orn: '. . . . | . . . . | . . . . | . . . F#5 | . . . . | . . . . | . . . . | . . B5 .',
          perc: { k: 'x...o...o...o...', r: '......o.......o.', s: '..o...o...o...o.' },
          arp2: '. 2 . 4 . 2 . 4 . 2 . 4 . 2 . 4',
          perc2: { b: '....x.......x...', s: 'x.o.x.o.x.o.x.o.' },
          ten: 'B4 | G4 | E4 | F#4 | B4 | G4 | E4 | F#4',
          perc3: { t: '..........x..x..', s: '.o.o.o.o.o.o.o.o' }
        },
        A2: {
          inherit: 'A', orn: null,
          mel: 'B4 - E5 - F#5 G5 - - | E5 - - - . . . . | B4 - C5 - E5 G5 - - | F#5 - - - . . D5 - | ' +
               'B4 - E5 - F#5 G5 - - | B5 - - G5 - - E5 - | A5 - - G5 - - E5 - | F#5 - - - D#5 - . .'
        },
        B: {
          chords: 'Cmaj9 | D6 | Em7 | Em7/D | Cmaj9 | D6 | F#m7b5 | B7sus4',
          pad: 'x',
          bass: '1 . 1 1 1 . 1 1',
          arp: '1 2 3 4 3 2 3 4',
          comp: '. . . 234 - . . .',
          lead: 'G5 - - - - - E5 - | F#5 - - - - - D5 - | E5 - - - G5 - - - | B5 - - - - - . . | ' +
                'G5 - - - - - B5 - | A5 - - - - - F#5 - | E5 - - - C5 - - - | B4 - - - . . . .',
          perc: { k: 'x...o...o...o...', r: '......o.......o.', s: '..o...o...o...o.' },
          arp2: '. 3 . 2 . 4 . 2 . 3 . 2 . 4 . 2',
          perc2: { b: '....x.......x...', s: 'x.o.x.o.x.o.x.o.' },
          ten: 'D5 | B4 | D5 | D5 | B4 | A4 | A4 | A4',
          perc3: { t: '..........x..x..', s: '.o.o.o.o.o.o.o.o' }
        },
        A3: {
          inherit: 'A2',
          mel: 'E5 - G5 - F#5 E5 - - | G5 - - - . . . . | E5 - C5 - E5 A5 - - | F#5 - - - . . A5 - | ' +
               'B5 - - G5 - - F#5 - | E5 - - G5 - - B5 - | C6 - - A5 - - E5 - | F#5 - - - - - . .',
          lead: '. . | G4 - | . . | A4 - | . . | G4 - | E4 - | E4 D#4'
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'perc', 'arp2', 'perc2', 'ten', 'perc3'],
        { pad: { lo: 54, lp: 900 }, bass: { lo: 40, vol: 0.1 }, arp: { inst: 'mal', lo: 64, vol: 0.12 }, arp2: { lo: 76 },
          mel: { vol: 0.21 }, perc: { vol: 1.0 },
          comp: { lo: 59 } })
    },

    /* C minor, 120 bpm. A three-three-two bass and thump under a falling electric-piano line.
       D flat (a borrowed chord a half step above home) and B natural (over G7) are deliberate. */
    deep: {
      bpm: 120, spb: 16, key: 'C', mode: 'minor', extra: ['Db', 'B'], gain: 1, tone: [2400, 3800],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 3, fb: 0.3, wet: 0.45 },
      sections: {
        A: {
          chords: 'Cm9 | Abmaj7 | Fm9 | Gm7 | Cm9 | Abmaj7 | Dbmaj7 | G7sus4',
          pad: 'x',
          bass: '1 - . 1 - . 1 .',
          arp: '4 3 2 1 4 3 2 3',
          orn: '. . . . | . . . . | . . . . | . . . D6 | . . . . | . . . . | . . . . | . . G5 .',
          perc: { k: 'x.....o.....o...', r: '....o.......o...', s: '..o...o...o...o.' },
          arp2: '. 4 . 2 . 3 . 2 . 4 . 2 . 3 . 2',
          perc2: { b: '....x.......x...', s: 'x.o.x.o.x.o.x.o.' },
          ten: 'G4 | Eb4 | C4 | D4 | G4 | Eb4 | Ab4 | D4',
          perc3: { t: '...x.....x......', s: '.o.o.o.o.o.o.o.o' }
        },
        A2: {
          inherit: 'A', orn: null,
          mel: 'G5 - - Eb5 - - D5 - | C5 - - - . . . . | Ab5 - - G5 - - Eb5 - | D5 - - - . . F5 - | ' +
               'G5 - - Eb5 - - D5 - | Eb5 - - G5 - - C6 - | Ab5 - - F5 - - Db5 - | D5 - - - C5 - . .'
        },
        B: {
          chords: 'Abmaj9 | Bb6 | Cm7 | Cm7/Bb | Abmaj9 | Bbadd9 | Dm7b5 | G7sus4,G7',
          pad: 'x',
          bass: '1 - . 1 - . 5 .',
          arp: '1 2 3 4 3 2 3 4',
          comp: '. . . 234 - . . .',
          lead: 'Eb5 - - - - - G5 - | F5 - - - - - D5 - | Eb5 - - - G5 - - - | Bb5 - - - - - . . | ' +
                'C6 - - - - - Bb5 - | F5 - - - - - D5 - | Ab5 - - - F5 - - - | G5 - - - B4 - . .',
          perc: { k: 'x.....o.....o...', r: '....o.......o...', s: '..o...o...o...o.' },
          arp2: '. 2 . 4 . 3 . 4 . 2 . 4 . 3 . 4',
          perc2: { b: '....x.......x...', s: 'x.o.x.o.x.o.x.o.' },
          ten: 'Bb4 | G4 | Bb4 | Bb4 | G4 | F4 | F4 | F4',
          perc3: { t: '...x.....x......', s: '.o.o.o.o.o.o.o.o' }
        },
        A3: {
          inherit: 'A2',
          mel: 'C5 - - Eb5 - - G5 - | G5 - - - . . Eb5 - | F5 - - Ab5 - - C6 - | Bb5 - - - . . G5 - | ' +
               'Eb5 - - D5 - - C5 - | Eb5 - - - . . G5 - | F5 - - Ab5 - - F5 - | G5 - - - - - . .',
          lead: '. . | C4 - | . . | D4 - | . . | C4 - | C4 - | C4 D4'
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'perc', 'arp2', 'perc2', 'ten', 'perc3'],
        { pad: { lo: 53, lp: 850 }, bass: { lo: 36, vol: 0.105 }, arp: { inst: 'mal', lo: 60, vol: 0.12 }, arp2: { lo: 72 },
          mel: { vol: 0.21 }, perc: { vol: 1.0 },
          comp: { lo: 58 } })
    },

    /* A major, 92 bpm. A clipped mallet motif like a small clock, then a legato answer. The
       second half borrows the minor fifth chord (the G natural). */
    daily: {
      bpm: 92, spb: 16, key: 'A', mode: 'major', extra: ['G'], gain: 1, tone: [2800, 4400],
      form: ['A', 'A2', 'B', 'A3'], dly: { steps: 3, fb: 0.3, wet: 0.5 },
      sections: {
        A: {
          chords: 'Amaj9 | F#m7 | Dmaj9 | E7sus4 | Amaj9 | C#m7 | Dmaj7 | E9sus4',
          pad: 'x',
          bass: '1 - . 1 - . 5 -',
          arp: '1 . . 3 . . 2 . 4 . . 3 . . 2 .',
          orn: '. . . . | . . . . | . . . . | . . B5 . | . . . . | . . . . | . . . . | . . . E6',
          perc: { r: 'o.......o.......', s: '..o...o...o...o.' },
          perc2: { k: 'x.....x...x.....', b: '....x.......x...' },
          arp2: '. 2 . 4 . 3 . 2'
        },
        A2: {
          inherit: 'A', orn: null,
          mel: 'C#5 . E5 . B5 - . . | A5 . . . . . E5 . | F#5 . A5 . E5 - . . | D5 . . . . . . . | ' +
               'C#5 . E5 . B5 - . . | G#5 . . E5 . . B4 . | A4 . D5 . F#5 - A5 - | F#5 - - - . . . .'
        },
        B: {
          chords: 'Dmaj9 | A/C# | Bm9 | E7sus4 | Amaj7 | Em9 | Dmaj9 | E7sus4',
          pad: 'x',
          bass: '1 - - - - - 5 -',
          arp: '1 . 3 . 2 . 4 . 3 . 2 . 4 . . .',
          comp: '. . 234 - . . . .',
          lead: 'F#5 - - - E5 - - - | E5 - - - - - C#5 - | D5 - - - C#5 - - - | B4 - - - - - . . | ' +
                'E5 - - - G#5 - - - | G5 - - - F#5 - D5 - | E5 - - - - - F#5 - | E5 - - - . . . .',
          perc: { b: '....o.......o...', s: '..o...o...o...o.' },
          perc2: { k: 'x.....x...x.....', b: '....x.......x...' },
          arp2: '. 3 . 2 . 4 . 2'
        },
        A3: {
          inherit: 'A2',
          mel: 'E5 . C#5 . B4 - . . | C#5 . . . . . A5 . | F#5 . E5 . D5 - . . | E5 . . . . . B4 . | ' +
               'C#5 . E5 . A5 - . . | B5 . . G#5 . . E5 . | F#5 . D5 . A5 - F#5 - | E5 - - - . . . .',
          lead: '. . | A4 - | . . | A4 B4 | . . | G#4 - | F#4 - | F#4 -',
          bird: bars8({ 4: '. . . . . . . . . . . . E6 . E6 .' })
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'bird', 'perc', 'arp2', 'perc2'],
        { pad: { lo: 54 }, bass: { lo: 40 }, arp: { inst: 'pluck', lo: 57, vol: 0.12 }, mel: { inst: 'mal', vol: 0.36, chorus: 0, dly: 0.4 },
          arp2: { lo: 69, at: 0.6 } })
    },

    /* B flat major, 60 bpm. Slow rising thirds on the electric piano that settle back home, then a
       whistle answer; one borrowed chord (A flat) just before the end. */
    dawn: {
      bpm: 60, spb: 16, key: 'Bb', mode: 'major', extra: ['Ab'], gain: 1, tone: [2700, 4000],
      form: ['A', 'B'], dly: { steps: 3, fb: 0.36, wet: 0.55 },
      sections: {
        A: {
          chords: 'Bbmaj9 | Ebmaj7 | Dm7 | Gm9 | Ebmaj9 | F7sus4 | Bbmaj9 | F7sus4',
          pad: 'x',
          bass: '1 - - - - - - -',
          arp: '. 1 . 3 . 2 . 4',
          mel: 'D5 - F5 - A5 - - - | G5 - - - . . . . | F5 - A5 - C6 - - - | Bb5 - - - A5 - - - | ' +
               'G5 - Bb5 - D6 - - - | C6 - - - Bb5 - - - | A5 - - - F5 - D5 - | C5 - - - . . . .',
          orn: '. . . . | . . . Bb5 | . . . . | . . . . | . . . . | . . . . | . . . . | . . F5 .',
          perc: { w: 'x............... | ................ | ................ | ................' },
          perc2: { k: 'x...............', b: '........o.......', s: '....o.......o...' },
          arp2: '. . 2 . . . 3 .'
        },
        B: {
          chords: 'Ebmaj9 | Bb/D | Cm9 | F7sus4 | Gm7 | Abmaj7 | Bbadd9 | F9sus4',
          pad: 'x',
          bass: '1 - - - 5 - - -',
          arp: '1 . . 3 . 4 . .',
          comp: '. . 234 - - - . .',
          lead: 'Bb5 - - - G5 - - - | F5 - - - D5 - - - | Eb5 - - - D5 - - - | C5 - - - - - . . | ' +
                'D5 - - - F5 - - - | G5 - - - Eb5 - - - | F5 - - - - - D5 - | C5 - - - . . . .',
          bird: bars8({ 2: '. . . . . . . . . . . . F6 . F6 .', 5: '. . . . . . . . D6 . G6 . . . . .' }),
          orn: '. . . . | . . . . | . . . . | . . C6 . | . . . . | . . . . | . . . . | . . . .',
          perc: { s: '....o.......o...' },
          perc2: { k: 'x...............', b: '........o.......', s: '....o.......o...' },
          arp2: '. . 3 . . . 2 .'
        }
      },
      chans: band(['pad', 'bass', 'arp', 'mel', 'lead', 'comp', 'orn', 'bird', 'perc', 'arp2', 'perc2'],
        { pad: { lo: 53 }, bass: { lo: 39 }, arp: { lo: 58, vol: 0.165 }, comp: { lo: 58 }, arp2: { lo: 70, at: 0.6 } })
    }
  };

  var SFX_NAMES = ['ui', 'start', 'right', 'wrong', 'early', 'timeout', 'flameOut', 'flameBack', 'caught', 'multUp',
    'fever', 'threat', 'mission', 'rankUp', 'unlock', 'medal', 'newBest', 'dawn', 'codex', 'cue'];

  /* ---------- compiling patterns to per-step events ---------- */
  var CACHE = {};

  function parseNote(tok) {
    var m = /^([A-G])([#b]?)(\d)$/.exec(tok);
    if (!m) return null;
    return 12 * (+m[3] + 1) + NOTE_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  function parseChord(s) {
    s = s.trim();
    var parts = s.split('/'), m = /^([A-G])([#b]?)(.*)$/.exec(parts[0]);
    if (!m || !Object.prototype.hasOwnProperty.call(QUAL, m[3])) return null;
    var ch = { root: (NOTE_PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12, iv: QUAL[m[3]], name: s };
    ch.bass = ch.root;
    if (parts.length > 1) {
      if (!/^[A-G][#b]?$/.test(parts[1])) return null;
      ch.bass = pcOf(parts[1]);
    }
    return ch;
  }
  // Chord tones going up from lo. 'upper' leaves the root to the bass when the chord has four notes or more.
  function tonesFrom(ch, lo, upper) {
    var iv = ch.iv.map(mod12), out = [];
    if (upper && iv.length >= 4) iv = iv.slice(1);
    for (var m = lo; m < lo + 60; m++) if (iv.indexOf(mod12(m - ch.root)) >= 0) out.push(m);
    return out;
  }
  // Notes that sound together: where two neighbours sit a semitone apart, the lower one moves up an
  // octave, so a ninth rings above the third instead of rubbing against it.
  function spread(list) {
    var a = list.slice().sort(function (x, y) { return x - y; }), i, guard = 0;
    for (i = 0; i < a.length - 1 && guard < 12; i++) {
      if (a[i + 1] - a[i] === 1) { a[i] += 12; a.sort(function (x, y) { return x - y; }); i = -1; guard++; }
    }
    return a;
  }
  function bassNote(ch, d, lo) {
    var r = lo + mod12(ch.bass - lo), iv = ch.iv, sev = 12, i;
    for (i = 3; i < iv.length; i++) if (iv[i] === 9 || iv[i] === 10 || iv[i] === 11) sev = iv[i];
    if (d === 3) return r + (mod12(ch.root + iv[1] - r) || 12);
    if (d === 5) return r + (mod12(ch.root + iv[2] - r) || 12);
    if (d === 7) return r + (mod12(ch.root + sev - r) || 12);
    if (d === 8) return r + 12;
    return r;
  }
  function getSec(T, sn) {
    var S = T.sections[sn];
    if (!S) return null;
    if (!S.inherit) return S;
    var base = getSec(T, S.inherit) || {}, out = {}, k;
    for (k in base) out[k] = base[k];
    for (k in S) if (k !== 'inherit') out[k] = S[k];
    return out;
  }
  function splitBars(s) { return String(s).split('|').map(function (x) { return x.trim(); }).filter(function (x) { return x.length; }); }

  function compile(name) {
    if (CACHE[name]) return CACHE[name];
    var T = TRACKS[name], errs = [], spb = T.spb || 16;
    var root = pcOf(T.key), allowed = {};
    MODES[T.mode].forEach(function (iv) { allowed[(root + iv) % 12] = 1; });
    (T.extra || []).forEach(function (n) { allowed[pcOf(n)] = 1; });
    function err(m) { errs.push(name + ': ' + m); }

    var bars = [], secs = [];
    T.form.forEach(function (sn) {
      var S = getSec(T, sn);
      if (!S) { err('missing section ' + sn); return; }
      var cb = splitBars(S.chords), first = bars.length;
      cb.forEach(function (c, i) {
        var chs = c.split(',').map(function (x) {
          var ch = parseChord(x);
          if (!ch) { err(sn + ' bar ' + (i + 1) + ': bad chord ' + x); return { root: root, bass: root, iv: QUAL[''], name: '?' }; }
          ch.iv.forEach(function (iv) { if (!allowed[(ch.root + iv) % 12]) err(sn + ' bar ' + (i + 1) + ': chord ' + ch.name + ' leaves the scale'); });
          if (!allowed[ch.bass]) err(sn + ' bar ' + (i + 1) + ': bass of ' + ch.name + ' leaves the scale');
          return ch;
        });
        if (spb % chs.length) err(sn + ' bar ' + (i + 1) + ': chords do not divide the bar');
        bars.push({ sn: sn, ch: chs });
      });
      secs.push({ sn: sn, S: S, first: first, n: cb.length });
    });
    var total = bars.length * spb, notes = 0;
    function chordAt(barIdx, stepInBar) {
      var chs = bars[barIdx].ch;
      return chs[Math.min(chs.length - 1, Math.floor(stepInBar / (spb / chs.length)))];
    }

    var chans = T.chans.map(function (C) {
      var ev = new Array(total), cur = null, count = 0, used = {};
      if (C.type !== 'drums' && !INST[C.inst]) err(C.id + ': unknown instrument ' + C.inst);
      function put(step, m, len) {
        var e = { m: m, len: len };
        (ev[step] || (ev[step] = [])).push(e);
        notes++; count++;
        return e;
      }
      secs.forEach(function (sec) {
        var S = sec.S, pat = S[C.src], b, i;
        if (C.type === 'drums') {
          if (!pat) return;
          used[sec.sn] = 1;
          for (b = 0; b < sec.n; b++) {
            var rows = {}, key;
            for (key in pat) rows[key] = pat[key];
            var fill = S[C.src + 'Fill'];
            if (fill && b === sec.n - 1) for (key in fill) rows[key] = fill[key];
            for (key in rows) {
              var rb = splitBars(rows[key]), str = rb[b % rb.length];
              if (str.length !== spb) { err(C.id + ' ' + sec.sn + ' row ' + key + ' bar ' + (b + 1) + ': ' + str.length + ' steps, want ' + spb); continue; }
              for (i = 0; i < spb; i++) {
                var c = str.charAt(i);
                if (c === '.') continue;
                var st = (sec.first + b) * spb + i;
                (ev[st] || (ev[st] = [])).push({ d: key, c: c });
                notes++; count++;
              }
            }
          }
          return;
        }
        if (typeof pat !== 'string') { cur = null; return; }
        used[sec.sn] = 1;
        var pb = splitBars(pat);
        if (C.type === 'mel' && pb.length !== sec.n) err(C.id + ' ' + sec.sn + ': ' + pb.length + ' bars, want ' + sec.n);
        for (b = 0; b < sec.n; b++) {
          var bar = pb[b % pb.length], barIdx = sec.first + b;
          if (!bar) { cur = null; continue; }
          var toks = bar.split(/\s+/), grid = spb / toks.length;
          if (grid !== Math.floor(grid) || grid < 1) { err(C.id + ' ' + sec.sn + ' bar ' + (b + 1) + ': ' + toks.length + ' tokens do not fit ' + spb + ' steps'); cur = null; continue; }
          for (i = 0; i < toks.length; i++) {
            var tok = toks[i], s0 = i * grid, step = barIdx * spb + s0, m, j, q;
            if (tok === '.') { cur = null; continue; }
            if (C.type === 'pad') {
              // x sounds the chord, - holds it; a chord change inside a held stretch sounds the new chord.
              if (tok !== 'x' && tok !== '-') { err(C.id + ' ' + sec.sn + ' bar ' + (b + 1) + ': bad pad token ' + tok); cur = null; continue; }
              if (tok === '-' && !cur) continue;
              for (j = 0; j < grid; j++) {
                var chNow = chordAt(barIdx, s0 + j);
                if ((tok === 'x' && j === 0) || !cur || cur.ch !== chNow) {
                  var tones = tonesFrom(chNow, C.lo || 54, true), nT = Math.min(4, chNow.iv.length >= 4 ? chNow.iv.length - 1 : chNow.iv.length);
                  var voiced = spread(tones.slice(0, nT));
                  cur = { ch: chNow, list: [] };
                  for (q = 0; q < nT; q++) cur.list.push(put(step + j, voiced[q], 1));
                } else {
                  for (q = 0; q < cur.list.length; q++) cur.list[q].len += 1;
                }
              }
              continue;
            }
            if (tok === '-') { if (cur) for (q = 0; q < cur.list.length; q++) cur.list[q].len += grid; continue; }
            if (C.type === 'mel') {
              m = parseNote(tok);
              if (m == null) { err(C.id + ' ' + sec.sn + ' bar ' + (b + 1) + ': bad note ' + tok); cur = null; continue; }
              if (!allowed[m % 12]) err(C.id + ' ' + sec.sn + ' bar ' + (b + 1) + ': ' + tok + ' is outside the scale');
              cur = { list: [put(step, m, grid)] };
            } else {
              if (!/^[1-9]+$/.test(tok)) { err(C.id + ' ' + sec.sn + ' bar ' + (b + 1) + ': bad degree ' + tok); cur = null; continue; }
              var ch = chordAt(barIdx, s0), tl = C.voicing === 'root' ? null : tonesFrom(ch, C.lo || 57, C.voicing === 'upper');
              var group = [];
              for (q = 0; q < tok.length; q++) {
                var d = +tok.charAt(q);
                group.push(tl ? tl[d - 1] : bassNote(ch, d, C.lo || 38));
              }
              if (group.length > 1) group = spread(group);
              cur = { list: [] };
              for (q = 0; q < group.length; q++) cur.list.push(put(step, group[q], grid));
            }
          }
        }
      });
      return { C: C, ev: ev, count: count, secs: Object.keys(used) };
    });

    var K = { name: name, T: T, spb: spb, beat: spb === 12 ? 6 : 4, barList: bars, bars: bars.length, total: total, stepDur: 60 / T.bpm / 4, chans: chans, errs: errs, notes: notes };
    K.seconds = K.total * K.stepDur;
    CACHE[name] = K;
    return K;
  }

  /* ---------- graph ---------- */
  // A band-limited soft wave: saw-like, but the harmonics die away quickly and stop at the twelfth.
  function softWave(ctx) {
    var N = 12, re = new Float32Array(N + 1), im = new Float32Array(N + 1);
    for (var n = 1; n <= N; n++) im[n] = (1 / n) / (1 + Math.pow(n / 5, 2));
    return ctx.createPeriodicWave(re, im);
  }
  function noiseBuffer(ctx) {
    var len = Math.floor(ctx.sampleRate * 1.5), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0), r = lcg(1234);
    for (var i = 0; i < len; i++) d[i] = r() * 2 - 1;
    return b;
  }
  // The room: two seconds of decaying noise that gets darker as it fades, after a short pre-delay.
  function impulse(ctx) {
    var sr = ctx.sampleRate, len = Math.floor(sr * 2.0), b = ctx.createBuffer(2, len, sr), pre = Math.floor(sr * 0.012);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c), r = lcg(4711 + c * 977), y = 0, y2 = 0;
      for (var i = 0; i < len; i++) {
        var x = i / len, k = 0.3 - 0.23 * x;
        y += ((r() * 2 - 1) - y) * k;
        y2 += (y - y2) * 0.5;
        d[i] = i < pre ? 0 : y2 * Math.pow(1 - x, 2) * Math.exp(-3.0 * x) * Math.min(1, (i - pre) / (sr * 0.008));
      }
    }
    return b;
  }
  function clipCurve() {
    var N = 4097, c = new Float32Array(N), knee = 0.6, span = CEIL - knee;
    for (var i = 0; i < N; i++) {
      var x = (i / (N - 1)) * 2 - 1, a = Math.abs(x);
      var y = a < knee ? a : knee + span * (1 - Math.exp(-(a - knee) / span));
      c[i] = x < 0 ? -y : y;
    }
    return c;
  }
  function volCurve(v) { return Math.pow(clamp(+v || 0, 0, 1), 1.5); }
  function panner(ctx, p) {
    if (!p || !ctx.createStereoPanner) return null;
    var n = ctx.createStereoPanner(); n.pan.value = p; return n;
  }

  function buildGraph(ctx, vol) {
    var G = { ctx: ctx, nseq: 0, sfxRoot: 60 };
    G.waves = { soft: softWave(ctx), cos: ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])) };
    G.noise = noiseBuffer(ctx);

    // master: high-shelf cut, low-pass, gentle compressor, make-up trim, soft ceiling
    G.master = ctx.createGain();
    G.shelf = ctx.createBiquadFilter(); G.shelf.type = 'highshelf'; G.shelf.frequency.value = CFG.shelfHz; G.shelf.gain.value = CFG.shelfDb;
    G.lpf = ctx.createBiquadFilter(); G.lpf.type = 'lowpass'; G.lpf.frequency.value = CFG.lpHz; G.lpf.Q.value = 0.707;
    G.comp = ctx.createDynamicsCompressor();
    G.comp.threshold.value = CFG.thr; G.comp.knee.value = CFG.knee; G.comp.ratio.value = CFG.ratio;
    G.comp.attack.value = 0.012; G.comp.release.value = 0.25;
    G.post = ctx.createGain(); G.post.gain.value = CFG.post;
    G.clip = ctx.createWaveShaper(); G.clip.curve = clipCurve();
    G.master.connect(G.shelf); G.shelf.connect(G.lpf); G.lpf.connect(G.comp); G.comp.connect(G.post); G.post.connect(G.clip); G.clip.connect(ctx.destination);

    G.musicIn = ctx.createGain();                 // ducked briefly under the big effects
    G.musicVol = ctx.createGain(); G.musicVol.gain.value = volCurve(vol.music) * CFG.musicTrim;
    G.musicIn.connect(G.musicVol); G.musicVol.connect(G.master);
    G.musicWet = ctx.createGain(); G.musicWet.gain.value = volCurve(vol.music) * CFG.musicTrim;   // reverb sends, follows the music volume
    G.sfxIn = ctx.createGain();
    G.sfxVol = ctx.createGain(); G.sfxVol.gain.value = volCurve(vol.sfx) * CFG.sfxTrim;
    G.sfxIn.connect(G.sfxVol); G.sfxVol.connect(G.master);

    try {                                         // one shared generated room
      G.rev = ctx.createConvolver(); G.rev.buffer = impulse(ctx);
      var rs = ctx.createGain(), ro = ctx.createGain();
      rs.gain.value = CFG.sfxRev; ro.gain.value = CFG.revRet;
      G.musicWet.connect(G.rev); G.sfxVol.connect(rs); rs.connect(G.rev);
      G.rev.connect(ro); ro.connect(G.master);
    } catch (e) {}

    G.echoIn = ctx.createGain(); G.echoIn.gain.value = 0.3;    // a short dark echo for some effects
    var ed = ctx.createDelay(0.5), ef = ctx.createGain(), el = ctx.createBiquadFilter();
    ed.delayTime.value = 0.19; ef.gain.value = 0.3; el.type = 'lowpass'; el.frequency.value = 2000;
    G.echoIn.connect(ed); ed.connect(el); el.connect(G.sfxIn); el.connect(ef); ef.connect(ed);
    return G;
  }

  /* ---------- synthesis (shared by the live and offline paths) ---------- */
  function setWave(G, o, w) {
    if (w === 'tri') o.type = 'triangle';
    else if (w === 'soft' && G.waves.soft) o.setPeriodicWave(G.waves.soft);
    else o.type = 'sine';
  }
  // One enveloped note of an instrument. Returns its gain node so a caller can add a send.
  function voice(G, dest, t, f, dur, vel, I) {
    var ctx = G.ctx, g = ctx.createGain();
    var a = I.a || 0.01, s = I.s == null ? 0.7 : I.s, tc = (I.d || 0.1) / 3, r = I.r || 0.05;
    var off = Math.max(t + a + 0.01, t + Math.max(dur * (I.gate || 1), I.ring || 0)), end = off + r + 0.03;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + a);
    g.gain.setTargetAtTime(vel * s, t + a, tc);
    g.gain.setValueAtTime(vel * (s + (1 - s) * Math.exp(-(off - t - a) / tc)), off);
    g.gain.linearRampToValueAtTime(0, off + r);
    var first = null, i;
    for (i = 0; i < I.mix.length; i++) {
      var m = I.mix[i], o = ctx.createOscillator(), fo = f * m[1];
      setWave(G, o, m[0]);
      if (I.bend) { o.frequency.setValueAtTime(fo * I.bend[0], t); o.frequency.exponentialRampToValueAtTime(fo * I.bend[1], t + I.bend[2]); }
      else o.frequency.setValueAtTime(fo, t);
      if (m[3]) o.detune.value = m[3];
      if (m[2] === 1) o.connect(g);
      else { var og = ctx.createGain(); og.gain.value = m[2]; o.connect(og); og.connect(g); }
      o.start(t); o.stop(end);
      if (!first) first = o;
    }
    if (I.fm && first) {                         // a little frequency modulation that fades: the tine of an electric piano
      // The modulator is a cosine, so the result is phase modulation by a sine and carries no DC offset.
      var mo = ctx.createOscillator(), mg = ctx.createGain(), soft = Math.min(1, Math.sqrt(420 / f));
      mo.setPeriodicWave(G.waves.cos);
      mo.frequency.setValueAtTime(f * I.fm[0], t);
      mg.gain.setValueAtTime(I.fm[1] * f * soft * (0.6 + 0.4 * Math.min(1, vel)), t);
      mg.gain.setTargetAtTime(I.fm[2] * f * soft, t, I.fm[3]);
      mo.connect(mg); mg.connect(first.frequency);
      mo.start(t); mo.stop(end);
    }
    if (I.tine) {                                // a short upper partial; kept out of the top octaves
      var ft = f * I.tine[0], lim = ft > 3000 ? Math.pow(3000 / ft, 2) : 1;
      if (lim > 0.05) {
        var to = ctx.createOscillator(), tg = ctx.createGain();
        to.frequency.setValueAtTime(ft, t);
        tg.gain.setValueAtTime(I.tine[1] * lim, t);
        tg.gain.setTargetAtTime(0, t + a, I.tine[2]);
        to.connect(tg); tg.connect(g);
        to.start(t); to.stop(Math.min(end, t + a + I.tine[2] * 7 + 0.02));
      }
    }
    if (G.stat) G.stat.push([t, end, I.mix.length + (I.fm ? 1 : 0)], [t, t + 0.2, I.tine ? 1 : 0]);
    g.connect(dest);
    return g;
  }
  // A burst of noise with a soft start and an exponential tail.
  function noise(G, dest, t, dur, vel, P) {
    var ctx = G.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), a = (P && P.a) || 0.006;
    s.buffer = G.noise; s.loop = true;
    G.nseq = (G.nseq * 7 + 0.137) % 1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + a);
    g.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(dur, a + 0.01));
    s.connect(g); g.connect(dest);
    s.start(t, G.nseq); s.stop(t + Math.max(dur, a + 0.01) + 0.02);
    return g;
  }
  // A slow rise and fall of noise: wind, breath.
  function swell(G, dest, t, rise, fall, vel) {
    var ctx = G.ctx, s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = G.noise; s.loop = true;
    G.nseq = (G.nseq * 7 + 0.137) % 1;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + rise);
    g.gain.setTargetAtTime(0, t + rise, fall / 3);
    s.connect(g); g.connect(dest);
    s.start(t, G.nseq); s.stop(t + rise + fall * 2);
    return g;
  }
  // A soft pitched thump: a sine (or triangle) falling in pitch, with a rounded start.
  function thump(G, dest, t, f1, f2, sweep, dur, vel, w, a) {
    var ctx = G.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    setWave(G, o, w || 'sin');
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + sweep);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + (a || 0.006));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
    return g;
  }
  function drumHit(G, c, e, t, h) {
    var v = (e.c === 'X' ? 1 : e.c === 'o' ? 0.45 : 0.75) * (0.85 + 0.3 * h);
    if (e.d === 'k') thump(G, c.mix, t, 92, 46, 0.1, 0.26, 0.55 * v);
    else if (e.d === 'b') noise(G, c.brF, t, 0.17, 0.5 * v, { a: 0.012 });
    else if (e.d === 's') noise(G, c.shF, t, 0.06, 0.34 * v, { a: 0.006 });
    else if (e.d === 'r') thump(G, c.mix, t, 760, 600, 0.03, 0.06, 0.12 * v, 'sin', 0.004);
    else if (e.d === 't') thump(G, c.mix, t, 128, 84, 0.12, 0.24, 0.4 * v);
    else if (e.d === 'w') swell(G, c.wiF, t, 1.5, 1.8, 0.3);
  }

  /* ---------- players: one per sounding track ---------- */
  function makePlayer(G, name) {
    var K = compile(name), T = K.T, ctx = G.ctx;
    var P = { G: G, K: K, name: name, step: 0, next: 0, ch: [], lfos: [], dieAt: 0 };
    P.out = ctx.createGain();                       // crossfade gain, dry
    P.outW = ctx.createGain();                      // crossfade gain, reverb sends
    P.trim = ctx.createGain(); P.trim.gain.value = T.gain || 1;
    P.tone = ctx.createBiquadFilter(); P.tone.type = 'lowpass'; P.tone.Q.value = 0.707;   // opens a little with intensity
    P.tone.frequency.value = (T.tone || [2800, 4200])[0];
    P.trim.connect(P.tone); P.tone.connect(P.out); P.out.connect(G.musicIn);
    P.rev = ctx.createGain(); P.rev.gain.value = T.gain || 1;
    P.rev.connect(P.outW); P.outW.connect(G.musicWet);

    // tempo-synced ping-pong delay, dark
    var d = T.dly || {}, dt = Math.min(1.9, (d.steps || 3) * K.stepDur);
    P.dIn = ctx.createGain();
    var dA = ctx.createDelay(2), dB = ctx.createDelay(2), fb = ctx.createGain(), lp = ctx.createBiquadFilter(), wA = ctx.createGain(), wB = ctx.createGain();
    dA.delayTime.value = dt; dB.delayTime.value = dt;
    fb.gain.value = d.fb == null ? 0.3 : d.fb; wA.gain.value = wB.gain.value = d.wet == null ? 0.4 : d.wet;
    lp.type = 'lowpass'; lp.frequency.value = 1700;
    P.dIn.connect(dA); dA.connect(lp); lp.connect(wA); lp.connect(dB); dB.connect(wB); dB.connect(fb); fb.connect(dA);
    var pA = panner(ctx, -0.5), pB = panner(ctx, 0.5);
    if (pA) { wA.connect(pA); pA.connect(P.trim); wB.connect(pB); pB.connect(P.trim); } else { wA.connect(P.trim); wB.connect(P.trim); }
    var dr = ctx.createGain(); dr.gain.value = 0.25; wA.connect(dr); wB.connect(dr); dr.connect(P.rev);

    K.chans.forEach(function (kc, ci) {
      var C = kc.C, c = { C: C, lvl: 1, offAt: 0 };
      c.mix = ctx.createGain(); c.mix.gain.value = C.vol == null ? 0.1 : C.vol;
      c.layer = ctx.createGain();
      var tail = c.mix, lfo, lg;
      if (C.chorus) {
        // a second, slightly wandering copy for width and warmth
        var cd = ctx.createDelay(0.06), cw = ctx.createGain(), sum = ctx.createGain(), rate = 0.5 + 0.13 * (ci % 3);
        lfo = ctx.createOscillator(); lg = ctx.createGain();
        cd.delayTime.value = 0.017; cw.gain.value = 0.65 * C.chorus; sum.gain.value = 0.8;
        lfo.frequency.value = rate; lg.gain.value = 0.0016;
        lfo.connect(lg); lg.connect(cd.delayTime); lfo.start(0);
        tail.connect(sum); tail.connect(cd); cd.connect(cw); cw.connect(sum); tail = sum; P.lfos.push(lfo);
      }
      if (C.vib) {
        // vibrato for the whole channel: a few cents of pitch wobble from a slowly modulated short delay
        var vd = ctx.createDelay(0.05), vr = 4.6;
        lfo = ctx.createOscillator(); lg = ctx.createGain();
        vd.delayTime.value = 0.004;
        lfo.frequency.value = vr; lg.gain.value = C.vib * 0.0005778 / (2 * Math.PI * vr);
        lfo.connect(lg); lg.connect(vd.delayTime); lfo.start(0);
        tail.connect(vd); tail = vd; P.lfos.push(lfo);
      }
      if (C.type === 'drums') {
        c.brF = ctx.createBiquadFilter(); c.brF.type = 'bandpass'; c.brF.frequency.value = 1400; c.brF.Q.value = 0.7; c.brF.connect(c.mix);
        var shL = ctx.createBiquadFilter(); shL.type = 'lowpass'; shL.frequency.value = 4600; shL.connect(c.mix);
        c.shF = ctx.createBiquadFilter(); c.shF.type = 'bandpass'; c.shF.frequency.value = 3300; c.shF.Q.value = 1.1; c.shF.connect(shL);
        c.wiF = ctx.createBiquadFilter(); c.wiF.type = 'bandpass'; c.wiF.frequency.value = 520; c.wiF.Q.value = 0.6; c.wiF.connect(c.mix);
      } else {
        c.inst = INST[C.inst] || INST.kal;
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = C.lp || 2400; f.Q.value = 0.707; tail.connect(f); tail = f;
      }
      tail.connect(c.layer);
      var pn = panner(ctx, C.pan);
      if (pn) { c.layer.connect(pn); pn.connect(P.trim); } else c.layer.connect(P.trim);
      if (C.dly) { var sg = ctx.createGain(); sg.gain.value = C.dly; c.layer.connect(sg); sg.connect(P.dIn); }
      if (C.rev) { var rg = ctx.createGain(); rg.gain.value = C.rev; c.layer.connect(rg); rg.connect(P.rev); }
      P.ch.push(c);
    });
    return P;
  }
  function disposePlayer(P) {
    try { P.lfos.forEach(function (o) { try { o.stop(); } catch (e) {} }); P.out.disconnect(); P.outW.disconnect(); } catch (e) {}
  }
  // Layer gains and the tone filter follow intensity. A channel with at:0.3 is silent at 0.3 and full by 0.45.
  function setLayers(P, x, t, now) {
    var tone = P.K.T.tone || [2800, 4200], fq = tone[0] + (tone[1] - tone[0]) * x;
    if (now) P.tone.frequency.setValueAtTime(fq, t);
    else P.tone.frequency.setTargetAtTime(fq, t, 0.25);
    P.ch.forEach(function (c) {
      var at = c.C.at || 0, lvl = at <= 0 ? 1 : clamp((x - at) / 0.15, 0, 1);
      if (P.solo) lvl = P.solo.indexOf(c.C.id) >= 0 ? 1 : 0;
      if (now) c.layer.gain.setValueAtTime(lvl, t);
      else if (lvl !== c.lvl) c.layer.gain.setTargetAtTime(lvl, t, 0.2);
      if (lvl <= 0 && c.lvl > 0) c.offAt = t + 1.0;    // keep notes coming while the layer fades
      c.lvl = lvl;
    });
  }
  function scheduleStep(P, step, t) {
    var G = P.G, K = P.K, T = K.T;
    if (T.swing) {                                   // swung eighths: the off-beat eighth (and the sixteenth after it) arrive late
      var q = step % 4;
      if (q === 2) t += T.swing * 2 * K.stepDur; else if (q === 3) t += T.swing * K.stepDur;
    }
    var acc = (step % K.spb) === 0 ? 1 : (step % K.beat) === 0 ? 0.92 : 0.82;
    for (var i = 0; i < P.ch.length; i++) {
      var c = P.ch[i];
      if (c.lvl <= 0 && t > c.offAt) continue;
      var evs = K.chans[i].ev[step];
      if (!evs) continue;
      for (var j = 0; j < evs.length; j++) {
        var e = evs[j], h = hash(step + j * 3.7, i + 1);
        if (e.d) { drumHit(G, c, e, t, h); continue; }
        var vel = c.C.type === 'pad' ? 1 : acc * (0.88 + 0.24 * h);
        voice(G, c.mix, t, mtof(e.m + (c.C.tr || 0)), e.len * K.stepDur, vel, c.inst);
      }
    }
  }
  function keyRoot(name) {                           // effects are tuned to the key of the music
    var T = TRACKS[name];
    if (!T) return 60;
    var pc = (pcOf(T.key) + REL_MAJOR[T.mode]) % 12;
    return pc <= 6 ? 60 + pc : 48 + pc;
  }

  /* ---------- sound effects: soft plucks, mallets and swells in the key of the music ---------- */
  function ext(I, o) { var out = {}, k; for (k in I) out[k] = I[k]; for (k in o) out[k] = o[k]; return out; }
  function playSfx(G, name, o, t) {
    o = o || {};
    var ctx = G.ctx, out = G.sfxIn, R = G.sfxRoot || 60, U = R + 12;   // R sits just under middle C, U an octave up for the plucks
    function D(d) { return 12 * Math.floor(d / 7) + MAJ[((d % 7) + 7) % 7]; }
    function pent(i) { return 12 * Math.floor(i / 5) + PENT[i % 5]; }
    function n(dt, m, dur, vel, inst, p) {
      var I = typeof inst === 'string' ? INST[inst] : inst;
      var g = voice(G, out, t + dt, mtof(m), dur, vel, I || INST.kal);
      if (p && p.echo) g.connect(G.echoIn);
      return g;
    }
    function nz(dt, dur, vel, p) {
      var f = ctx.createBiquadFilter();
      f.type = p.type || 'lowpass'; f.Q.value = p.q || 0.7;
      f.frequency.setValueAtTime(p.f1, t + dt);
      if (p.f2) f.frequency.exponentialRampToValueAtTime(p.f2, t + dt + dur);
      f.connect(out);
      noise(G, f, t + dt, dur, vel, { a: p.a || 0.01 });
    }
    function duck(depth, dur) {
      G.musicIn.gain.setTargetAtTime(depth, t, 0.05);
      G.musicIn.gain.setTargetAtTime(1, t + dur, 0.2);
    }
    var E = { echo: true }, i, k, v, d;
    switch (name) {
      case 'cue':                                     // the shadow has decided: one quiet bell, a fifth up
        n(0, U + 7, 0.1, 0.2, 'bell');
        break;
      case 'ui':                                      // one soft mallet tap
        n(0, U + 7, 0.05, 0.42, 'mal');
        break;
      case 'start':
        [0, 2, 4, 7].forEach(function (dg, q) { n(q * 0.075, U + D(dg), 0.12, 0.34, 'kal', q === 3 ? E : null); });
        n(0, R - 12, 0.4, 0.3, 'bass');
        break;
      case 'right':                                   // a gentle rising pluck; climbs one scale step per streak, capped at 12
        i = clamp(Math.floor(+o.streak || 0), 0, 12); v = 0.46 - 0.008 * i;
        d = 0; k = 99;                                // start on the chord tone nearest the G above middle C, in any key
        [-3, 0, 2, 4, 7, 9].forEach(function (dg) { var far = Math.abs(R + D(dg) - 67); if (far < k) { k = far; d = dg; } });
        d += i;
        n(0, R + D(d), 0.09, v, 'kal');
        n(0.085, R + D(d + 2), 0.22, v, 'kal', E);
        n(0.085, R + D(d + 2) - 12, 0.26, v * 0.5, 'ep');
        if (i >= 8) n(0.17, R + D(d + 4), 0.2, v * 0.45, 'bell', E);
        break;
      case 'wrong':                                   // a low soft thud and a small step down
        thump(G, out, t, 128, 58, 0.12, 0.32, 0.7, 'sin', 0.008);
        thump(G, out, t, 256, 116, 0.12, 0.2, 0.16, 'tri', 0.008);   // an octave up, so small speakers carry it
        n(0.01, R + 4, 0.12, 0.2, 'lead');
        n(0.13, R, 0.3, 0.24, 'lead');
        n(0.13, R - 12, 0.3, 0.16, 'lead');
        nz(0, 0.14, 0.25, { type: 'lowpass', f1: 420, a: 0.012 });
        break;
      case 'early':                                   // two muted taps
        n(0, U, 0.04, 0.34, 'mal');
        n(0.09, U, 0.04, 0.3, 'mal');
        break;
      case 'timeout':                                 // a sigh: a falling note and a breath
        n(0, R + 12, 0.36, 0.4, ext(INST.lead, { bend: [1, mtof(R + 5) / mtof(R + 12), 0.34] }));
        nz(0.04, 0.42, 0.16, { type: 'bandpass', f1: 1300, f2: 450, q: 0.8, a: 0.09 });
        break;
      case 'flameOut':
        nz(0, 0.5, 0.55, { type: 'lowpass', f1: 1700, f2: 200, a: 0.02 });
        n(0, R + 7, 0.42, 0.36, ext(INST.lead, { bend: [1, mtof(R - 5) / mtof(R + 7), 0.4] }));
        break;
      case 'flameBack':
        nz(0, 0.32, 0.3, { type: 'bandpass', f1: 350, f2: 1800, q: 1.0, a: 0.18 });
        n(0.12, U + D(4), 0.1, 0.34, 'kal');
        n(0.22, U + D(7), 0.3, 0.36, 'kal', E);
        n(0.22, R + D(7), 0.36, 0.22, 'ep');
        break;
      case 'caught':                                  // a dark swell: root and tritone under a filter that opens a little, then closes
        (function () {
          var f = ctx.createBiquadFilter(), g = ctx.createGain();
          f.type = 'lowpass'; f.Q.value = 1;
          f.frequency.setValueAtTime(150, t);
          f.frequency.exponentialRampToValueAtTime(900, t + 0.5);
          f.frequency.exponentialRampToValueAtTime(120, t + 1.4);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.62, t + 0.45);
          g.gain.setTargetAtTime(0, t + 0.55, 0.25);
          f.connect(g); g.connect(out);
          [[R - 12, 'soft', 0.5, 0], [R - 6, 'tri', 0.45, 9], [R - 24, 'sin', 0.9, 0], [R - 11, 'tri', 0.2, -8], [R, 'tri', 0.22, 5]].forEach(function (x) {
            var os = ctx.createOscillator(), og = ctx.createGain();
            setWave(G, os, x[1]); og.gain.value = x[2]; os.detune.value = x[3];
            os.frequency.setValueAtTime(mtof(x[0]), t);
            os.frequency.setValueAtTime(mtof(x[0]), t + 0.5);
            os.frequency.exponentialRampToValueAtTime(mtof(x[0] - 3), t + 1.4);
            os.connect(og); og.connect(f); os.start(t); os.stop(t + 1.9);
          });
          nz(0, 1.2, 0.4, { type: 'lowpass', f1: 240, f2: 600, a: 0.45 });
          duck(0.4, 1.2);
        })();
        break;
      case 'multUp':                                  // a quick mallet run that starts higher for each multiplier
        k = clamp(Math.floor(+o.m || 2), 2, 5);
        d = k >= 4 ? 5 : 4;
        for (i = 0; i < d; i++) n(i * 0.065, U + pent(k - 2 + i), i === d - 1 ? 0.25 : 0.07, 0.38, 'mal', i === d - 1 ? E : null);
        n((d - 1) * 0.065, R + pent(k - 2 + d - 1), 0.28, 0.24, 'ep');
        break;
      case 'fever':                                   // a warm shimmer: a rising run of plucks over a swelling chord
        for (i = 0; i < 8; i++) n(i * 0.055, R + pent(i + 1), 0.12, 0.3, i >= 6 ? 'bell' : 'kal', (i % 2) === 1 ? E : null);
        [0, 4, 7, 14].forEach(function (x) { n(0.1, R + x, 0.8, 0.1, 'pad'); });
        n(0.2, R - 12, 0.8, 0.26, 'bass');
        duck(0.6, 0.9);
        break;
      case 'threat':                                  // lub-dub, low and round, with a little overtone for small speakers
        thump(G, out, t, 78, 46, 0.12, 0.2, 0.85, 'sin', 0.007);
        thump(G, out, t, 156, 92, 0.1, 0.14, 0.3, 'tri', 0.007);
        thump(G, out, t + 0.18, 70, 42, 0.12, 0.22, 0.68, 'sin', 0.007);
        thump(G, out, t + 0.18, 140, 84, 0.1, 0.15, 0.22, 'tri', 0.007);
        break;
      case 'mission':
        n(0, U + D(4), 0.09, 0.34, 'mal');
        n(0.09, U + D(7), 0.09, 0.34, 'mal');
        n(0.18, U + D(9), 0.3, 0.36, 'kal', E);
        n(0.18, R + D(9), 0.36, 0.22, 'ep');
        break;
      case 'rankUp':                                  // a small rising figure on the electric piano over a held chord
        (function () {
          var u = 0.13;
          [[0, 4, 1], [1, 7, 0.5], [1.5, 7, 0.5], [2, 9, 1], [3, 11, 4.5]].forEach(function (x) {
            n(x[0] * u, R + D(x[1]), x[2] * u, 0.36, 'ep', x[0] === 3 ? E : null);
            n(x[0] * u, R + D(x[1] - 2), x[2] * u, 0.12, 'lead');
          });
          n(0, R - 12, 3 * u, 0.32, 'bass');
          n(3 * u, R - 12, 4.5 * u, 0.36, 'bass');
          [0, 4, 7].forEach(function (x) { n(2.4 * u, R + x, 5 * u, 0.07, 'pad'); });
          duck(0.5, 1.0);
        })();
        break;
      case 'unlock':                                  // a sparkle up the chord, then a soft IV to I cadence
        [0, 2, 4, 7, 9, 11].forEach(function (dg, q) { n(q * 0.06, U + D(dg), 0.08, 0.28, 'kal', q > 3 ? E : null); });
        [5, 9, 12].forEach(function (x) { n(0.42, R + x, 0.2, 0.16, 'ep'); });
        n(0.42, R - 7, 0.2, 0.32, 'bass');
        [7, 12, 16].forEach(function (x) { n(0.64, R + x, 0.6, 0.18, 'ep', E); });
        n(0.64, R - 12, 0.6, 0.36, 'bass');
        duck(0.5, 1.0);
        break;
      case 'medal':                                   // longer, higher and fuller for each tier
        (function () {
          var tier = clamp(Math.floor(+o.tier || 0), 0, 3), u = 0.085;
          var seq = [0, 2, 4, 7, 9, 11, 14].slice(0, tier === 3 ? 7 : 3 + tier), end = (seq.length - 1) * u, hold = 0.35 + 0.22 * tier;
          var lv = [0.4, 0.38, 0.34, 0.32][tier], bv = [0, 0.26, 0.3, 0.34][tier];
          seq.forEach(function (dg, q) {
            var last = q === seq.length - 1;
            n(q * u, R + D(dg), last ? hold : u * 0.9, lv, last ? 'kal' : 'mal', last || tier === 3 ? E : null);
          });
          if (tier >= 1) { n(end, R + D(seq[seq.length - 1] - 2), hold, 0.16, 'ep'); n(end, R, hold, bv, 'ep'); }
          if (tier >= 2) { n(0, R - 12, end, bv, 'bass'); n(end, R - 12, hold, bv * 1.1, 'bass'); n(end, R + 7, hold, 0.12, 'ep'); }
          if (tier >= 3) {
            for (var q2 = 0; q2 < 5; q2++) n(end + 0.12 + q2 * 0.09, R + 12 + pent(q2 + 1), 0.1, 0.13, 'bell', E);
            [0, 4, 7].forEach(function (x) { n(end - 0.2, R + x, hold + 0.2, 0.08, 'pad'); });
          }
          duck(0.5, end + hold);
        })();
        break;
      case 'newBest':
        [4, 5, 6, 7].forEach(function (dg, q) { n(q * 0.07, U + D(dg), 0.08, 0.32, 'mal'); });
        n(0.28, U + D(9), 0.4, 0.34, 'kal', E);
        n(0.28, R + D(9), 0.42, 0.26, 'ep');
        n(0.38, U + D(11), 0.3, 0.12, 'bell', E);
        duck(0.6, 0.6);
        break;
      case 'dawn':                                    // a slow warm chord, one note at a time
        [0, 4, 7, 9].forEach(function (dg, q) { n(q * 0.2, R + D(dg), 1.1 - q * 0.1, 0.26, 'ep', E); });
        [0, 4, 7].forEach(function (x) { n(0.1, R + 12 + x, 1.2, 0.06, 'pad'); });
        n(0, R - 12, 1.4, 0.24, 'bass');
        duck(0.6, 1.3);
        break;
      case 'codex':                                   // a small discovery: the raised fourth resolving up
        n(0, R + 12, 0.1, 0.24, 'bell', E);
        n(0.11, R + 18, 0.1, 0.24, 'bell', E);
        n(0.22, R + 19, 0.35, 0.26, 'bell', E);
        n(0, R, 0.5, 0.26, 'ep');
        n(0.22, R + 7, 0.35, 0.2, 'ep');
        break;
      default:
        return false;
    }
    return true;
  }

  /* ---------- live state ---------- */
  var G = null, cur = null, dying = [], want = null, timer = null;
  var inten = 0, vol = { music: 0.6, sfx: 0.8 }, muted = false, hidden = false;
  var intenSet = -1, intenFor = null;   // what the sounding track was last told, so per-frame calls cost nothing

  function isHidden() { try { return typeof document !== 'undefined' && !!document.hidden; } catch (e) { return false; } }
  function stopTimer() { if (timer != null) { clearInterval(timer); timer = null; } }
  function ensureTimer() {
    if (timer == null && G && !hidden && (cur || dying.length)) timer = setInterval(tick, TICK_MS);
  }
  function tick() {
    try {
      if (!G || hidden) return;
      var ctx = G.ctx;
      if (ctx.state !== 'running') return;
      var now = ctx.currentTime, horizon = now + LOOKAHEAD, i;
      for (i = dying.length - 1; i >= 0; i--) {
        if (now > dying[i].dieAt + 0.1) { disposePlayer(dying[i]); dying.splice(i, 1); }
      }
      if (!cur && !dying.length) { stopTimer(); return; }
      if (muted) return;                               // hold position while muted
      var list = cur ? dying.concat([cur]) : dying.slice();
      for (i = 0; i < list.length; i++) {
        var P = list[i];
        if (P.dieAt && now > P.dieAt) continue;
        if (P.next < now - 0.02) P.next = now + 0.04;  // fell behind (throttled timer, unmute): pick up without a burst
        while (P.next < horizon) {
          scheduleStep(P, P.step, P.next);
          P.next += P.K.stepDur;
          P.step = (P.step + 1) % P.K.total;
        }
      }
    } catch (e) {}
  }
  function startMusic(nm) {
    var t = G.ctx.currentTime;
    if (cur) {
      var old = cur; cur = null;
      [old.out, old.outW].forEach(function (g) {
        try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); } catch (e) {}
        g.gain.linearRampToValueAtTime(0, t + XFADE);
      });
      old.dieAt = t + XFADE;
      dying.push(old);
    }
    if (nm) {
      var P = makePlayer(G, nm);
      [P.out, P.outW].forEach(function (g) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + XFADE); });
      P.next = t + 0.08;
      setLayers(P, inten, t, true);
      intenSet = inten; intenFor = P;
      G.sfxRoot = keyRoot(nm);
      cur = P;
    }
    ensureTimer();
  }
  function applyVolume() {
    if (!G) return;
    var t = G.ctx.currentTime, m = volCurve(vol.music) * CFG.musicTrim;
    G.musicVol.gain.setTargetAtTime(m, t, 0.03);
    G.musicWet.gain.setTargetAtTime(m, t, 0.03);
    G.sfxVol.gain.setTargetAtTime(volCurve(vol.sfx) * CFG.sfxTrim, t, 0.03);
  }

  function unlock() {
    try {
      if (!G) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        var ctx = new AC();
        G = buildGraph(ctx, vol);
        G.master.gain.value = muted ? 0 : 1;
        try { G.an = ctx.createAnalyser(); G.an.fftSize = 2048; G.clip.connect(G.an); } catch (e) {}
      }
      hidden = isHidden();
      if (!hidden && G.ctx.state !== 'running' && G.ctx.resume) {
        var p = G.ctx.resume();
        if (p && p.catch) p.catch(function () {});
      }
      if (want && (!cur || cur.name !== want)) startMusic(want);
      ensureTimer();
    } catch (e) {}
  }
  function music(name) {
    try {
      if (name != null && !TRACKS[name]) return;      // an unknown name changes nothing
      var nm = name || null;
      if (nm === want) return;
      want = nm;
      if (!G) return;                                  // remembered; starts on unlock()
      startMusic(nm);
    } catch (e) {}
  }
  function intensity(x) {
    try {
      inten = clamp(+x || 0, 0, 1);
      if (!G || !cur) return;
      // the game may call this every frame: only pass on a change the ear could notice
      if (cur === intenFor && Math.abs(inten - intenSet) < 0.01 && !(inten !== intenSet && (inten === 0 || inten === 1))) return;
      setLayers(cur, inten, G.ctx.currentTime, false);
      intenSet = inten; intenFor = cur;
    } catch (e) {}
  }
  function sfx(name, o) {
    try {
      if (!G || muted || hidden || G.ctx.state !== 'running') return;
      playSfx(G, name, o, G.ctx.currentTime + 0.005);
    } catch (e) {}
  }
  function volume(o) {
    try {
      if (!o) return;
      if (typeof o.music === 'number' && isFinite(o.music)) vol.music = clamp(o.music, 0, 1);
      if (typeof o.sfx === 'number' && isFinite(o.sfx)) vol.sfx = clamp(o.sfx, 0, 1);
      applyVolume();
    } catch (e) {}
  }
  function mute(b) {
    try {
      muted = !!b;
      if (G) G.master.gain.setTargetAtTime(muted ? 0 : 1, G.ctx.currentTime, 0.03);
    } catch (e) {}
  }
  function onVisibility() {
    try {
      hidden = isHidden();
      if (!G) return;
      var p;
      if (hidden) { stopTimer(); if (G.ctx.suspend) { p = G.ctx.suspend(); if (p && p.catch) p.catch(function () {}); } }
      else { if (G.ctx.resume) { p = G.ctx.resume(); if (p && p.catch) p.catch(function () {}); } ensureTimer(); }
    } catch (e) {}
  }
  try { if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility); } catch (e) {}

  /* ---------- test hooks ---------- */
  // Renders a track, or 'sfx:<name>', through an OfflineAudioContext with the same graph.
  // opts: {intensity, music, sfx, startStep, o (effect options), at (effect start time), under (a track to play
  // under an effect), env (window seconds, adds the level per window), raw (adds the samples of both channels),
  // solo (a list of channel ids to hear alone)}
  function _render(name, seconds, opts) {
    return new Promise(function (resolve, reject) {
      try {
        opts = opts || {};
        seconds = +seconds > 0 ? +seconds : 2;
        var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext, sr = 44100;
        var oc = new OAC(2, Math.ceil(seconds * sr), sr);
        var g = buildGraph(oc, { music: opts.music == null ? vol.music : opts.music, sfx: opts.sfx == null ? vol.sfx : opts.sfx });
        var x = opts.intensity == null ? inten : clamp(+opts.intensity, 0, 1);
        var isSfx = String(name).indexOf('sfx:') === 0, trackName = isSfx ? opts.under : name;
        if (trackName) {
          if (!TRACKS[trackName]) throw new Error('unknown track ' + trackName);
          var P = makePlayer(g, trackName), t = 0.02;
          if (opts.solo) P.solo = opts.solo;
          if (opts.stat) g.stat = [];
          setLayers(P, x, 0, true);
          P.step = (((opts.startStep | 0) % P.K.total) + P.K.total) % P.K.total;
          // Notes are scheduled a couple of seconds ahead, as the live scheduler does, by pausing the
          // render at intervals. Without that every note of the loop would sit in the graph from the start.
          var fill = function (until) {
            while (t < until && t < seconds) { scheduleStep(P, P.step, t); t += P.K.stepDur; P.step = (P.step + 1) % P.K.total; }
          };
          if (oc.suspend && oc.resume && !opts.upfront) {
            var CH = 2, mk = function (at) { oc.suspend(at).then(function () { fill(at + CH + 0.5); oc.resume(); }); };
            fill(CH + 0.5);
            for (var kq = 1; kq * CH < seconds; kq++) mk(kq * CH);
          } else fill(seconds);
          g.sfxRoot = keyRoot(trackName);
        }
        if (opts.root != null) g.sfxRoot = +opts.root;
        if (isSfx) {
          if (!playSfx(g, String(name).slice(4), opts.o, opts.at == null ? 0.05 : opts.at)) throw new Error('unknown effect ' + name);
        }
        var done = function (buf) {
          try {
            var nch = buf.numberOfChannels, len = buf.length, peak = 0, sum = 0, dsum = 0, c, i;
            var win = Math.floor((opts.env || 0.1) * sr), nw = Math.ceil(len / win), acc = new Float64Array(nw);
            for (c = 0; c < nch; c++) {
              var d = buf.getChannelData(c);
              var prev = 0;
              for (i = 0; i < len; i++) { var s = d[i], a = s < 0 ? -s : s; if (a > peak) peak = a; sum += s * s; acc[(i / win) | 0] += s * s; dsum += (s - prev) * (s - prev); prev = s; }
            }
            var env = [], loud = 0;
            for (i = 0; i < nw; i++) { var n = Math.min(win, len - i * win) * nch, r = Math.sqrt(acc[i] / n); env.push(r); if (r > loud) loud = r; }
            var res = { peak: peak, rms: Math.sqrt(sum / (len * nch)), loud: loud, bright: Math.sqrt(dsum / (len * nch)), sampleRate: sr };
            if (opts.env) res.env = env;
            if (opts.raw) { res.data = buf.getChannelData(0); res.data1 = nch > 1 ? buf.getChannelData(1) : null; }
            if (g.stat) {                       // the most oscillators sounding at once
              var evs = [], now = 0, most = 0;
              g.stat.forEach(function (v) { if (v[2]) { evs.push([v[0], v[2]]); evs.push([v[1], -v[2]]); } });
              evs.sort(function (p, q) { return p[0] - q[0] || p[1] - q[1]; });
              evs.forEach(function (v) { now += v[1]; if (now > most) most = now; });
              res.maxOsc = most; res.voices = g.stat.length / 2;
            }
            resolve(res);
          } catch (e) { reject(e); }
        };
        var pr = oc.startRendering();
        if (pr && pr.then) pr.then(done, reject); else oc.oncomplete = function (ev) { done(ev.renderedBuffer); };
      } catch (e) { reject(e); }
    });
  }
  // Checks the note data: pattern lengths, scale membership, chord spelling, and that every track
  // has enough bars, sections and parts. Returns a list of problems.
  function _check() {
    var errs = [];
    Object.keys(TRACKS).forEach(function (nm) {
      try {
        var K = compile(nm), base = 0, seen = {};
        errs = errs.concat(K.errs);
        if (K.bars < 16) errs.push(nm + ': only ' + K.bars + ' bars');
        K.T.form.forEach(function (s) { seen[s] = 1; });
        if (Object.keys(seen).length < 2) errs.push(nm + ': needs two sections');
        K.chans.forEach(function (kc) {
          if (kc.ev.length !== K.total) errs.push(nm + ' ' + kc.C.id + ': wrong length');
          if (!kc.count) errs.push(nm + ' ' + kc.C.id + ': has no notes');
          if (!kc.C.at && kc.count) base++;
        });
        if (base < 5) errs.push(nm + ': only ' + base + ' parts at intensity 0');
      } catch (e) { errs.push(nm + ': ' + e.message); }
    });
    Object.keys(INST).forEach(function (k) {
      INST[k].mix.forEach(function (m) { if (m[0] !== 'sin' && m[0] !== 'tri' && m[0] !== 'soft') errs.push('instrument ' + k + ': raw wave ' + m[0]); });
    });
    return errs;
  }
  function _info() {
    var out = { tracks: {}, sfx: SFX_NAMES.slice() };
    Object.keys(TRACKS).forEach(function (nm) {
      var K = compile(nm);
      out.tracks[nm] = { key: K.T.key + ' ' + K.T.mode, bpm: K.T.bpm, meter: K.spb === 12 ? '6/8' : '4/4', bars: K.bars,
        steps: K.total, stepDur: K.stepDur, seconds: K.seconds, form: K.T.form.join(' '), notes: K.notes,
        parts: K.chans.map(function (kc) { return { id: kc.C.id, at: kc.C.at || 0, inst: kc.C.inst || 'noise', notes: kc.count, secs: kc.secs.join(' ') }; }),
        layers: K.T.chans.map(function (C) { return C.id + '@' + (C.at || 0); }).join(' ') };
    });
    return out;
  }
  // The compiled notes of a track, for checking the writing: chords per bar and every note of every part.
  function _score(name) {
    var K = compile(name);
    return { spb: K.spb, bars: K.bars, total: K.total, stepDur: K.stepDur,
      chords: (function () { var out = [], b, i; for (b = 0; b < K.bars; b++) for (i = 0; i < K.spb; i++) { var chs = K.barList[b].ch, ch = chs[Math.min(chs.length - 1, Math.floor(i / (K.spb / chs.length)))]; out.push({ name: ch.name, root: ch.root, bass: ch.bass, pcs: ch.iv.map(function (v) { return (ch.root + v) % 12; }) }); } return out; })(),
      parts: K.chans.map(function (kc) {
        var list = [];
        kc.ev.forEach(function (evs, step) { if (evs) evs.forEach(function (e) { if (!e.d) list.push([step, e.m + (kc.C.tr || 0), e.len]); }); });
        return { id: kc.C.id, type: kc.C.type, at: kc.C.at || 0, notes: list };
      }) };
  }
  function _state() {
    var s = { ctx: G ? G.ctx.state : 'none', time: G ? G.ctx.currentTime : 0, want: want, track: cur ? cur.name : null,
      step: cur ? cur.step : 0, bar: cur ? Math.floor(cur.step / cur.K.spb) + 1 : 0, fading: dying.length,
      timer: timer != null, intensity: inten, music: vol.music, sfx: vol.sfx, muted: muted, hidden: hidden, peak: 0, rms: 0 };
    try {
      if (G && G.an) {
        var b = new Float32Array(G.an.fftSize), sum = 0;
        G.an.getFloatTimeDomainData(b);
        for (var i = 0; i < b.length; i++) { var a = Math.abs(b[i]); if (a > s.peak) s.peak = a; sum += b[i] * b[i]; }
        s.rms = Math.sqrt(sum / b.length);
      }
    } catch (e) {}
    return s;
  }

  DL.audio = {
    unlock: unlock, music: music, intensity: intensity, sfx: sfx, volume: volume, mute: mute,
    _render: _render, _check: _check, _info: _info, _score: _score, _state: _state, _cfg: CFG
  };
})(window.DL = window.DL || {});
