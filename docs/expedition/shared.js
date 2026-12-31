// Classes, icons, sprite art, ability effects and sounds shared by the Expedition and the Raid.
const GAME = (() => {
const BASE = new URL('art/', document.currentScript.src).href;
const CLASSES = {
  warrior:{n:'Warrior',role:'Tank',c:'#c0392b',r:0,s:'M30 4h4l2 34h-8zM18 38h28v5H18zM29 43h6v12h-6zM27 55h10v5H27z'},
  paladin:{n:'Paladin',role:'Bruiser',c:'#e0a92a',r:0,s:'M14 8h36v18H14zM29 26h6v32h-6zM10 12h4v10h-4zM50 12h4v10h-4z'},
  mage:{n:'Mage',role:'Ranged Assassin',c:'#3fb4e6',r:1,s:'M32 4c8 12 16 18 16 30a16 16 0 0 1-32 0c0-6 3-10 6-13 0 6 3 9 6 10-2-9 1-18 4-27z'},
  rogue:{n:'Rogue',role:'Melee Assassin',c:'#3aa864',r:0,s:'M12 8l6-2 22 34-4 4zM52 8l-6-2-22 34 4 4zM12 50l8-8 4 4-8 8zM52 50l-8-8-4 4 8 8z'},
  ranger:{n:'Ranger',role:'Ranged Assassin',c:'#8aa833',r:1,s:'M18 4c20 8 20 48 0 56l-2-3c16-8 16-42 0-50zM18 7v50h2V7zM12 31h40l-6-5v3H12zm34 2v3l6-5'},
  priest:{n:'Priest',role:'Healer',c:'#d9d2bf',r:1,s:'M32 18a14 14 0 1 1 0 28 14 14 0 0 1 0-28zM30 2h4v12h-4zM30 50h4v12h-4zM2 30h12v4H2zM50 30h12v4H50zM10 13l3-3 8 8-3 3zM43 46l3-3 8 8-3 3zM43 18l8-8 3 3-8 8zM10 51l8-8 3 3-8 8z'},
  druid:{n:'Druid',role:'Healer',c:'#e07b2a',r:1,s:'M32 4C14 14 10 34 18 50l-6 8 3 2 6-8c16 6 32-6 34-26C56 14 46 6 32 4zM22 48C26 34 32 24 42 16c-6 10-12 20-17 33z'},
  shaman:{n:'Shaman',role:'Support',c:'#2f6fe0',r:1,s:'M38 2L14 36h14l-6 26 26-36H34z'},
  warlock:{n:'Warlock',role:'Ranged Assassin',c:'#8e5bd1',r:1,s:'M32 14C18 14 8 24 4 32c4 8 14 18 28 18s24-10 28-18c-4-8-14-18-28-18zm0 6a12 12 0 1 1 0 24 12 12 0 0 1 0-24zm0 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z'},
  monk:{n:'Monk',role:'Bruiser',c:'#2fb59a',r:0,s:'M32 6c6 8 8 18 0 30-8-12-6-22 0-30zM8 22c10 0 18 6 22 16-10 2-20-4-22-16zM56 22c-2 12-12 18-22 16 4-10 12-16 22-16zM10 44h44c-4 8-12 12-22 12S14 52 10 44z'},
};
const ICONS = {
  shield:'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z', bolt:'M13 2L4 14h7l-1 8 9-12h-7z',
  star:'M12 2l3 7 7 .6-5.3 4.6 1.7 7L12 17.6 5.6 21.2l1.7-7L2 9.6 9 9z', sword:'M19 2h3v3L10 17l2 2-2 2-2-2-3 3-2-2 3-3-2-2 2-2 2 2z',
  heart:'M12 21l-1.5-1.3C5 15 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3 6.5-8.5 11.2z',
  wave:'M2 9c3-4 6-4 9 0s6 4 9 0v4c-3 4-6 4-9 0s-6-4-9 0zm0 7c3-4 6-4 9 0s6 4 9 0v3c-3 4-6 4-9 0s-6-4-9 0z',
  fist:'M6 9a2 2 0 0 1 3-1.7V6a2 2 0 0 1 4 0v.3A2 2 0 0 1 16 8v.3a2 2 0 0 1 3 1.7v4a8 8 0 0 1-8 8h-1a5 5 0 0 1-5-5v-6a2 2 0 0 1 1-2z',
  flame:'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3-1-3 0-6 1-9z',
  frost:'M11 2h2v20h-2zM2 11h20v2H2zM4.2 5.6l1.4-1.4 14.2 14.2-1.4 1.4zM18.4 4.2l1.4 1.4L5.6 19.8l-1.4-1.4z',
  eye:'M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7zm0 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  dagger:'M20 2h2v2l-9 10 2 2-2 2-1.5-1.5L7 21l-2-2 4.5-4.5L8 13l2-2 2 2z',
  key:'M8 4a5 5 0 1 1-1 9.9V15H5v2H3v2H1v-3l6.1-6.1A5 5 0 0 1 8 4zm0 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  arrow:'M3 21l1.4 1.4L17 9.8V13h2l3-9-9 3v2h3.2L3.6 19.6z',
  leaf:'M20 3C9 3 4 8 4 15c0 2 .5 3.5 1 4.5L3 22l1.5 1L7 20c1 .5 2.5 1 4 1 7 0 9-7 9-18zM8 17c2-4 5-7 9-9-3 3-6 6-9 9z',
  skull:'M12 2a9 9 0 0 0-9 9c0 3 1.5 5.5 4 7v4h10v-4c2.5-1.5 4-4 4-7a9 9 0 0 0-9-9zM8.5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  coin:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-1 4h2v1.2c1.4.3 2.5 1.2 2.6 2.6h-2c-.1-.6-.7-1-1.6-1-1 0-1.5.4-1.5.9 0 .6.6.8 2 1.1 2 .5 3.2 1.2 3.2 2.9 0 1.4-1.1 2.4-2.7 2.7V18h-2v-1.2c-1.6-.3-2.8-1.3-2.9-2.9h2c.1.8.8 1.3 1.9 1.3s1.7-.4 1.7-1c0-.6-.5-.9-2-1.2-2-.4-3.1-1.2-3.1-2.8 0-1.3 1-2.3 2.4-2.6z',
  chest:'M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2H3zm0 3h7v2h4v-2h7v7H3z',
  q:'M12 2a7 7 0 0 1 7 7c0 3-2 4.3-3.4 5.2-.9.6-1.6 1.1-1.6 1.8v1h-4v-1.3c0-2.2 1.5-3.3 2.7-4.1 1-.7 2.3-1.4 2.3-2.6a3 3 0 0 0-6 0H5a7 7 0 0 1 7-7zm-2 17h4v3h-4z',
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${ICONS[k] || ICONS.star}"/></svg>`;
// ---------- sound ----------
const SND = { muted: false };
function snd(type) {
  if (SND.muted) return;
  try {
    const A = window.__ac || (window.__ac = new (window.AudioContext || window.webkitAudioContext)());
    const seq = { hit: [[180, .05, 'square', .05]], crit: [[330, .06, 'square', .07], [500, .08, 'square', .05]], ab: [[440, .08, 'triangle', .12], [660, .1, 'triangle', .1]],
      warn: [[220, .12, 'sawtooth', .07], [180, .16, 'sawtooth', .07]], hurt: [[110, .12, 'square', .08]], win: [[523, .12, 'triangle', .15], [659, .12, 'triangle', .15], [784, .2, 'triangle', .15], [1047, .3, 'triangle', .14]],
      lose: [[300, .2, 'triangle', .12], [220, .25, 'triangle', .12], [150, .4, 'triangle', .12]], kick: [[700, .06, 'square', .08], [900, .08, 'square', .06]], coin: [[988, .06, 'triangle', .1], [1319, .12, 'triangle', .1]],
      hop: [[300, .05, 'triangle', .07], [420, .05, 'triangle', .06]], crash: [[160, .06, 'square', .09], [90, .16, 'sawtooth', .09]], clang: [[1250, .04, 'square', .06], [860, .07, 'triangle', .08]], bat: [[520, .04, 'square', .09], [780, .07, 'square', .07]], freeze: [[1500, .06, 'triangle', .07], [1100, .08, 'triangle', .07], [700, .16, 'triangle', .07]], bad: [[200, .12, 'square', .08], [150, .2, 'square', .08]], roar: [[120, .18, 'sawtooth', .12], [90, .26, 'sawtooth', .12], [60, .4, 'sawtooth', .1]] }[type] || [];
    let t = A.currentTime;
    for (const [f, d, w, v] of seq) { const o = A.createOscillator(), g = A.createGain(); o.type = w; o.frequency.value = f;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d + .05); o.connect(g).connect(A.destination); o.start(t); o.stop(t + d + .06); t += d * .8; }
  } catch (e) {}
}

// Sprite sheets: one horizontal strip per animation. bb = the creature's outline in its idle frames; fr = drawn facing right.
// Art: LuizMelo "Monsters Creatures Fantasy" (CC0); chierit "Boss: Frost Guardian" and "Boss: Demon Slime" (CC BY 4.0).
const ART = {"mushroom": {"anims": {"idle": 4, "attack": 8, "hit": 4, "death": 4}, "fr": true, "fw": 150, "fh": 150, "bb": [64, 64, 87, 101]}, "eye": {"anims": {"idle": 8, "attack": 8, "hit": 4, "death": 4}, "fr": true, "fw": 150, "fh": 150, "bb": [56, 60, 98, 93]}, "goblin": {"anims": {"idle": 4, "attack": 8, "hit": 4, "death": 4}, "fr": true, "fw": 150, "fh": 150, "bb": [58, 65, 91, 101]}, "skeleton": {"anims": {"idle": 4, "attack": 8, "hit": 4, "death": 4}, "fr": true, "fw": 150, "fh": 150, "bb": [60, 50, 105, 101]}, "frost": {"anims": {"idle": 6, "attack": 14, "hit": 7, "death": 16}, "fr": false, "fw": 192, "fh": 128, "bb": [55, 18, 136, 110]}, "demon": {"anims": {"idle": 6, "attack": 15, "hit": 5, "death": 22}, "fr": false, "fw": 288, "fh": 160, "bb": [100, 52, 192, 159]}, "mino": {"anims": {"idle": 16, "attack": 16}, "fr": false, "fw": 288, "fh": 160, "bb": [103, 36, 207, 144]}};
Object.assign(ART, {"h_warrior":{"anims":{"idle":8,"atk":6,"sp":11,"def":12,"hit":6,"death":12},"fr":true,"fw":189,"fh":58,"bb":[60,16,106,58]},"h_paladin":{"anims":{"idle":8,"atk":11,"sp":18,"def":10,"hit":6,"death":13},"fr":true,"fw":155,"fh":106,"bb":[5,61,65,105]},"h_rogue":{"anims":{"idle":8,"atk":8,"sp":30,"def":8,"hit":6,"death":19},"fr":true,"fw":209,"fh":111,"bb":[80,74,120,111]},"h_priest":{"anims":{"idle":8,"atk":7,"sp":32,"def":12,"hit":7,"death":16,"heal":12},"fr":true,"fw":136,"fh":90,"bb":[14,51,49,89]},"h_druid":{"anims":{"idle":12,"atk":10,"sp":17,"def":19,"hit":6,"death":19},"fr":true,"fw":195,"fh":65,"bb":[25,21,74,65]},"h_shaman":{"anims":{"idle":8,"atk":7,"sp":15,"def":9,"hit":6,"death":15},"fr":true,"fw":201,"fh":92,"bb":[43,53,86,92]},"h_monk":{"anims":{"idle":6,"atk":6,"sp":25,"def":13,"hit":6,"death":18},"fr":true,"fw":99,"fh":61,"bb":[5,22,30,57]},"h_ranger":{"anims":{"idle":10,"atk":6,"hit":3,"death":10},"fr":true,"fw":64,"fh":45,"bb":[0,9,32,45]},"h_mage":{"anims":{"idle":6,"atk":8,"sp":8,"hit":4,"death":7},"fr":true,"fw":186,"fh":136,"bb":[38,50,95,136]},"h_warlock":{"anims":{"idle":8,"atk":8,"sp":8,"hit":3,"death":7},"fr":true,"fw":169,"fh":154,"bb":[34,37,91,141]}});
// Heroes: chierit "Elementals" (CC BY 4.0); LuizMelo Huntress 2, Wizard Pack, Evil Wizard 2 (CC0).
// Map 2: chierit "FREE Cthulu" (CC BY 4.0); LuizMelo "Monsters Creatures Fantasy 2", "Fire Worm", "Evil Wizard" (CC0).
Object.assign(ART, {"cthulu":{"anims":{"idle":15,"attack":7,"attack2":9,"hit":5,"death":11},"fr":true,"fw":192,"fh":112,"bb":[64,32,124,96]},"bat":{"anims":{"idle":11,"attack":11,"hit":3,"death":4},"fr":true,"fw":87,"fh":87,"bb":[14,16,81,71]},"rat":{"anims":{"idle":10,"attack":12,"hit":3,"death":6},"fr":true,"fw":70,"fh":70,"bb":[15,25,55,45]},"slime":{"anims":{"idle":14,"attack":19,"hit":3,"death":11},"fr":true,"fw":156,"fh":156,"bb":[56,67,100,87]},"mimic":{"anims":{"idle":9,"attack":14,"hit":3,"death":6,"open":16},"fr":true,"fw":146,"fh":146,"bb":[56,53,99,83]},"wizard":{"anims":{"idle":8,"attack":8,"hit":4,"death":5},"fr":true,"fw":150,"fh":150,"bb":[54,44,89,102]},"worm":{"anims":{"idle":9,"attack":16,"hit":3,"death":8},"fr":true,"fw":90,"fh":90,"bb":[17,13,69,58]}});
const IMG = {};
Object.entries(ART).forEach(([k, a]) => Object.keys(a.anims).forEach(an => { const im = new Image(); im.src = BASE + (k.startsWith('h_') ? `hero_${k.slice(2)}_${an}.png` : `${k}_${an}.png`); IMG[k + '_' + an] = im; }));
const FPS = { idle: 8, attack: 14, attack2: 14, hit: 14, death: 12, open: 10 };

// ---------- ability effects (Pixel VFX Forge sprite sheets in art/fx) ----------
// fw/fh: frame size · n: frames · fps · a: 'b' = anchored at the feet, 'c' = centred on the body · sc: base scale · hit: frame the damage lands on
const FXL = {
  'aether-beam': { fw: 176, fh: 48, n: 16, fps: 18, a: 'c', sc: 2, hit: 2 },
  'ashen-poof': { fw: 48, fh: 48, n: 14, fps: 16, a: 'c', sc: 3 },
  'astral-portal': { fw: 64, fh: 64, n: 16, fps: 14, a: 'c', sc: 2.6 },
  'blight-cloud': { fw: 64, fh: 64, n: 16, fps: 12, a: 'c', sc: 2.4 },
  'bloom-heal': { fw: 48, fh: 64, n: 20, fps: 16, a: 'b', sc: 2.6 },
  'cinder-explosion': { fw: 96, fh: 96, n: 18, fps: 18, a: 'c', sc: 2 },
  'cyclone-slash': { fw: 64, fh: 64, n: 12, fps: 18, a: 'c', sc: 2.6, hit: 2 },
  'divine-pillar': { fw: 48, fh: 96, n: 20, fps: 16, a: 'b', sc: 2.5, hit: 2 },
  'eldritch-magic-circle': { fw: 96, fh: 48, n: 24, fps: 16, a: 'b', sc: 1.8 },
  'ember-meteor': { fw: 96, fh: 96, n: 26, fps: 18, a: 'b', sc: 2.4, hit: 11 },
  'ember-projectile': { fw: 64, fh: 32, n: 8, fps: 16, a: 'c', sc: 2 },
  'flux-shield': { fw: 64, fh: 64, n: 16, fps: 14, a: 'c', sc: 2.6 },
  'flux-slash': { fw: 64, fh: 64, n: 21, fps: 22, a: 'c', sc: 2.6, hit: 4 },
  'frost-nova': { fw: 64, fh: 64, n: 16, fps: 18, a: 'c', sc: 2.6, hit: 2 },
  'frozen-spikes': { fw: 64, fh: 64, n: 27, fps: 20, a: 'b', sc: 2.2, hit: 3 },
  'mystic-teleport': { fw: 48, fh: 80, n: 20, fps: 18, a: 'b', sc: 2.4 },
  'night-aura': { fw: 96, fh: 112, n: 16, fps: 14, a: 'b', sc: 1.6 },
  'pulse-charge': { fw: 48, fh: 48, n: 16, fps: 16, a: 'c', sc: 3 },
  'razor-slash': { fw: 64, fh: 64, n: 12, fps: 20, a: 'c', sc: 2.6, hit: 2 },
  'sanguine-claw': { fw: 64, fh: 64, n: 12, fps: 20, a: 'c', sc: 2.6, hit: 2 },
  'shadow-vortex': { fw: 64, fh: 64, n: 16, fps: 14, a: 'c', sc: 2.4, hit: 3 },
  'static-impact': { fw: 48, fh: 48, n: 10, fps: 18, a: 'c', sc: 3, hit: 1 },
  'stone-ground-slam': { fw: 96, fh: 64, n: 18, fps: 18, a: 'b', sc: 2, hit: 3 },
  'storm-strike': { fw: 64, fh: 96, n: 16, fps: 18, a: 'b', sc: 2.4, hit: 2 },
};
Object.keys(FXL).forEach(k => { const im = new Image(); im.src = `${BASE}fx/${k}.png`; IMG['fx_' + k] = im; });
// Hues (degrees) recolour an effect to fit the class or school: holy 45, nature 105, jade 160, frost 205, shadow 280, blood 0.
const H_HOLY = 45, H_NATURE = 105, H_JADE = 160, H_FROST = 205, H_SHADOW = 280, H_BLOOD = 0, H_EARTH = 30, H_STEEL = 215;
// Ability name -> [effect, hue (null keeps the original colours), size, how it travels, impact effect]
// Travel: 'proj' flies from the hero then plays the impact effect; 'beam' stretches from hero to target. Otherwise effects play
// on the target (single-target), on every enemy (aoe / stun all), on the hero (heal / shield / buff), or beside the hero (summon).
const AFX = {
  // druid
  'Rejuvenation': ['bloom-heal', null, 1], 'Bear Form': ['flux-shield', H_EARTH, 1], 'Entangling Roots': ['frozen-spikes', H_NATURE, 1],
  'Starfall': ['ember-meteor', H_FROST, 1], 'Tranquility': ['bloom-heal', null, 1.3], 'Cat Form': ['pulse-charge', H_NATURE, 1],
  'Convoke the Spirits': ['divine-pillar', H_NATURE, 1], 'Force of Nature': ['eldritch-magic-circle', H_NATURE, 1], 'Incarnation': ['night-aura', H_NATURE, 1],
  // mage
  'Fireball': ['ember-projectile', null, 1, 'proj', 'cinder-explosion'], 'Frost Nova': ['frost-nova', null, 1], 'Arcane Intellect': ['pulse-charge', 250, 1],
  'Blink': ['mystic-teleport', H_FROST, 1], 'Pyroblast': ['ember-projectile', null, 1.6, 'proj', 'cinder-explosion'], 'Polymorph': ['ashen-poof', 320, 1],
  'Meteor': ['ember-meteor', null, 1.2], 'Time Warp': ['astral-portal', H_FROST, 1], 'Ice Block': ['flux-shield', H_FROST, 1],
  // monk
  'Roll': ['ashen-poof', null, 1], 'Tiger Palm': ['static-impact', H_HOLY, 1], 'Soothing Mist': ['bloom-heal', H_JADE, 1],
  'Fists of Fury': ['static-impact', H_HOLY, 1.1], 'Transcendence': ['mystic-teleport', H_JADE, 1], 'Touch of Death': ['night-aura', H_SHADOW, 1],
  'Storm, Earth, and Fire': ['pulse-charge', H_EARTH, 1], 'Revival': ['bloom-heal', H_JADE, 1.3], 'Invoke the Ox': ['eldritch-magic-circle', H_JADE, 1],
  // paladin
  'Divine Shield': ['flux-shield', H_HOLY, 1], 'Hammer of Justice': ['static-impact', H_HOLY, 1.2], 'Lay on Hands': ['divine-pillar', null, 1.1],
  'Consecration': ['eldritch-magic-circle', H_HOLY, 1], 'Blessing of Protection': ['flux-shield', H_HOLY, 1], 'Avenging Wrath': ['pulse-charge', H_HOLY, 1.2],
  'Ashbringer': ['divine-pillar', null, 1.4], 'Divine Storm': ['cyclone-slash', H_HOLY, 1], 'Guardian of Kings': ['flux-shield', H_HOLY, 1.2],
  // priest
  'Flash Heal': ['divine-pillar', null, 1], 'Power Word: Shield': ['flux-shield', H_HOLY, 1], 'Holy Fire': ['divine-pillar', null, 1],
  'Prayer of Mending': ['bloom-heal', null, 1], 'Guardian Spirit': ['mystic-teleport', H_HOLY, 1], 'Mind Vision': ['shadow-vortex', null, 1],
  'Divine Hymn': ['divine-pillar', null, 1.3], 'Spirit of Redemption': ['mystic-teleport', H_HOLY, 1.2], 'Mass Dispel': ['frost-nova', H_HOLY, 1],
  // ranger
  'Hunter’s Mark': ['pulse-charge', H_BLOOD, 1], 'Track Prey': ['blight-cloud', null, 1], 'Animal Companion': ['eldritch-magic-circle', H_NATURE, 1],
  'Multi-Shot': ['static-impact', H_EARTH, 1], 'Aimed Shot': ['aether-beam', H_HOLY, 1, 'beam', 'static-impact'], 'Camouflage': ['ashen-poof', H_NATURE, 1],
  'Volley': ['frozen-spikes', H_EARTH, 1], 'Trueshot': ['pulse-charge', H_HOLY, 1], 'Call of the Wild': ['eldritch-magic-circle', H_EARTH, 1],
  // rogue
  'Stealth': ['ashen-poof', null, 1], 'Backstab': ['sanguine-claw', null, 1], 'Pick Lock': ['static-impact', H_HOLY, 1],
  'Vanish': ['ashen-poof', null, 1.2], 'Cheap Shot': ['static-impact', null, 1], 'Blade Flurry': ['razor-slash', null, 1],
  'Shadow Dance': ['night-aura', null, 1], 'Death Mark': ['shadow-vortex', H_BLOOD, 1], 'Smoke Bomb': ['ashen-poof', null, 1.6],
  // shaman
  'Chain Lightning': ['storm-strike', null, 1], 'Healing Stream Totem': ['bloom-heal', H_FROST, 1], 'Ghost Wolf': ['pulse-charge', 190, 1],
  'Bloodlust': ['pulse-charge', H_BLOOD, 1.2], 'Earth Shield': ['flux-shield', H_EARTH, 1], 'Thunderstorm': ['storm-strike', null, 1.1],
  'Ascendance': ['night-aura', H_FROST, 1], 'Earth Elemental': ['stone-ground-slam', null, 1], 'Spirit Link Totem': ['bloom-heal', 260, 1],
  // warlock
  'Shadow Bolt': ['ember-projectile', H_SHADOW, 1, 'proj', 'cinder-explosion'], 'Summon Imp': ['eldritch-magic-circle', null, 1], 'Life Tap': ['bloom-heal', H_SHADOW, 1],
  'Fear': ['night-aura', null, 1], 'Soulstone': ['flux-shield', H_SHADOW, 1], 'Rain of Fire': ['ember-meteor', null, 1],
  'Summon Infernal': ['ember-meteor', null, 1.2], 'Demonic Gateway': ['astral-portal', null, 1], 'Dark Soul': ['night-aura', null, 1.2],
  // warrior
  'Shield Wall': ['flux-shield', H_STEEL, 1], 'Charge': ['stone-ground-slam', null, 1], 'Battle Shout': ['pulse-charge', H_EARTH, 1],
  'Execute': ['flux-slash', H_BLOOD, 1.2], 'Last Stand': ['divine-pillar', H_BLOOD, 1], 'Whirlwind': ['cyclone-slash', H_STEEL, 1],
  'Avatar': ['night-aura', H_BLOOD, 1], 'Ravager': ['flux-slash', H_STEEL, 1], 'Rallying Cry': ['bloom-heal', null, 1.1],
};
const FX_DEFAULT = { nuke: ['static-impact', null, 1.2], execute: ['flux-slash', H_BLOOD, 1], stun: ['static-impact', null, 1], dot: ['blight-cloud', null, 1], aoe: ['cinder-explosion', null, 1], stunall: ['frost-nova', null, 1], shield: ['flux-shield', null, 1], heal: ['bloom-heal', null, 1], buff: ['pulse-charge', null, 1], summon: ['eldritch-magic-circle', null, 1] };
// Recolour once per effect + hue and cache it: keeps each pixel's brightness and saturation, swaps its hue.
const FXC = {};
function fxImg(k, hue) {
  const im = IMG['fx_' + k]; if (!im || !im.complete || !im.naturalWidth) return null;
  if (hue == null) return im;
  const key = k + '@' + hue; if (FXC[key]) return FXC[key];
  const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight; const c = cv.getContext('2d'); c.drawImage(im, 0, 0);
  const d = c.getImageData(0, 0, cv.width, cv.height), p = d.data, H = hue / 360;
  const h2r = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  for (let i = 0; i < p.length; i += 4) { if (!p[i + 3]) continue;
    const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let s = mx === mn ? 0 : l > .5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
    if (l > .92) continue;                                  // keep white-hot highlights white
    if (l > .12 && l < .85) s = Math.max(s, .45);          // give grey effects (smoke) some of the new colour
    const q = l < .5 ? l * (1 + s) : l + s - l * s, pp = 2 * l - q;
    p[i] = h2r(pp, q, H + 1 / 3) * 255; p[i + 1] = h2r(pp, q, H) * 255; p[i + 2] = h2r(pp, q, H - 1 / 3) * 255; }
  c.putImageData(d, 0, 0); return FXC[key] = cv;
}
const HERO_SC = { mage: 1.5, warlock: 1.5 };
function heroScale(cls) { const A = ART['h_' + cls]; return HERO_SC[cls] || Math.round(120 / (A.bb[3] - A.bb[1]) * 4) / 4; }
return { CLASSES, ICONS, icon, SND, snd, ART, IMG, FPS, FXL, AFX, FX_DEFAULT, fxImg, heroScale };
})();
