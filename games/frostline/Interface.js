import { h } from '../shared/ui/dom.js';
import { settingsSections } from '../shared/ui/SettingsSections.js';
import { PAGE_THEMES, SiteTheme } from '../shared/engine/SettingsManager.js?v=0.9.12';
import { miles, mph } from '../shared/engine/Units.js';
import { finish, gates } from './Course.js';
import { hz, multiplier, trick } from './Simulation.js';
const btn = (text, onclick, primary = false) =>
  h('button', {
    type: 'button',
    'aria-label': text,
    class: 'g-btn' + (primary ? ' g-btn-primary' : ''),
    text,
    onclick,
  });
const note = (text) => h('p', { class: 'g-blurb', text });
const title = (text) => h('h2', { class: 'g-h2', text });
const names = { time: 'Time Trial', trick: 'Trick Attack' };
const fmt = (n) => n.toLocaleString('en-US');
const time = (t) => (t / hz).toFixed(2) + 's';
const set = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};
const toggles = [
  ['gameplay', 'camera', 'Camera distance', 4, 9, .5],
  ['gameplay', 'motion', 'Speed camera motion'],
  ['controls', 'steering', 'Steering sensitivity', .5, 2, .1],
  ['controls', 'swipe', 'Trick sensitivity', .5, 2, .1],
  ['display', 'graphics', 'Graphics quality', ['low', 'medium', 'high']],
  ['display', 'density', 'Snow density', 0, 1, .1],
  ['display', 'shadows', 'Shadows'],
  ['audio', 'volume', 'Sound effects', 0, 1, .05],
  ['theme', 'page', 'Site theme', PAGE_THEMES],
  ['theme', 'appearance', 'Signature appearance', ['light', 'dark']],
  ['theme', 'coat', 'Jacket color', 'color'],
  ['theme', 'board', 'Board color', 'color'],
];
export function preferences() {
  const data = {
    camera: 5.5,
    motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    steering: 1,
    swipe: 1,
    graphics: matchMedia('(pointer:coarse)').matches ? 'medium' : 'high',
    density: .7,
    shadows: true,
    volume: .45,
    coat: '',
    board: '',
  };
  try {
    const saved = JSON.parse(localStorage.getItem('tsd.frostline.v1.' + window.ArcadePlayer.id));
    for (const [, k, , type, max] of toggles) {
      if (!Object.hasOwn(data, k)) continue;
      const v = saved?.[k];
      if (
        Array.isArray(type)
          ? type.includes(v)
          : type === 'color'
          ? /^#[a-f0-9]{6}$/i.test(v)
          : max
          ? typeof v === 'number' && v >= type && v <= max
          : typeof v === 'boolean'
      ) data[k] = v;
    }
  } catch {}
  return data;
}
function icon(d) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 0 32 32');
  node.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(node.namespaceURI, 'path');
  path.setAttribute('d', d);
  node.append(path);
  return node;
}
export class Interface {
  constructor(game, root) {
    this.game = game;
    this.menu = h('div', { class: 'g-menu on' });
    this.speed = h(
      'button',
      { class: 'fl-button', type: 'button' },
      icon('M5 23l11-10 11 10 M5 15 16 5l11 10'),
      'Speed',
    );
    this.jump = icon('M16 23V5 M7 14l9-9 9 9 M4 24q12 6 24 0');
    this.grab = icon('M3 24Q15 29 29 18 M9 10v7l4 4 8-2 3-9 M13 13V5 M17 12V4 M21 12V6');
    this.label = h('span');
    this.action = h(
      'button',
      { class: 'fl-button', type: 'button' },
      this.jump,
      this.grab,
      this.label,
    );
    this.syncing = h('div', {
      class: 'fl-sync',
      role: 'status',
      hidden: true,
      text: 'Saving run…',
    });
    this.left = h('strong');
    this.right = h('span');
    this.best = h('small');
    this.result = h('output', { class: 'fl-feedback', 'aria-live': 'off' });
    this.gate = h('div', { class: 'fl-gate' });
    this.hud = h(
      'div',
      { class: 'fl-hud', hidden: true },
      h('div', { class: 'fl-stats' }, this.left, this.right, this.best),
      this.gate,
      this.syncing,
      this.result,
      h('div', { class: 'fl-buttons' }, this.speed, this.action),
    );
    this.back = h('a', { class: 'g-arcade-back', href: '../../arcade.html', text: '← Arcade' });
    this.pauseButton = h('button', {
      class: 'g-pause-toggle',
      'aria-label': 'Pause',
      onclick: () => game.toggle(),
      text: 'Ⅱ',
    });
    root.append(this.menu, this.hud, this.back, this.pauseButton);
    root.classList.add('ready');
  }
  show(view, ...nodes) {
    this.view = view;
    this.hud.hidden = view !== 'play';
    this.menu.classList.toggle('on', view !== 'play');
    this.menu.replaceChildren();
    this.pauseButton.setAttribute('aria-label', view === 'pause' ? 'Close menu' : 'Pause');
    if (view === 'play') return;
    const pause = view === 'pause';
    const card = h(
      'section',
      { class: 'g-card ' + (pause ? 'g-pause-card' : 'fl-card') },
      ...nodes,
    );
    this.menu.append(h('div', { class: 'g-screen' + (pause ? ' g-pause-screen' : '') }, card));
  }
  bestText(mode) {
    const a = this.game.platform.verifiedStats;
    const best = mode === 'time' ? a.alpine_time_v1 : a.alpine_score_v1;
    return best ? 'Best ' + (mode === 'time' ? best.toFixed(2) + 's' : fmt(best)) : 'No finish yet';
  }
  home() {
    const g = this.game, active = g.active();
    const mode = (key, desc) =>
      h(
        'button',
        { class: 'g-btn fl-mode', onclick: () => g.select(key) },
        h('b', { text: names[key] }),
        h('small', { text: this.bestText(key) }),
        h('span', { text: desc }),
      );
    this.show(
      'home',
      h(
        'div',
        { class: 'fl-brand' },
        h('img', { src: 'mark.svg', alt: '' }),
        h(
          'div',
          null,
          h('p', { class: 'g-eyebrow', text: 'Northstar Mountain' }),
          h('h1', { text: 'Frostline' }),
        ),
      ),
      active ? btn('Resume ' + names[active.state.mode], () => g.resume(), true) : null,
      mode('time', 'Clear five timed gates. Carry every spare second.'),
      mode('trick', 'Mix spins, flips and grabs. Bank your score on landing.'),
      h(
        'div',
        { class: 'g-actions' },
        btn('How to ride', () => this.guide()),
        btn('Settings', () => this.settings()),
      ),
    );
  }
  pause() {
    const g = this.game;
    this.show(
      'pause',
      h('header', { class: 'g-pause-heading' }, title('Frostline')),
      h(
        'div',
        { class: 'g-actions g-actions-col' },
        g.active() ? btn('Resume', () => g.resume(), true) : null,
        g.active() ? btn('Restart', () => g.select(g.state.mode)) : null,
        btn('How to ride', () => this.guide()),
        btn('Settings', () => this.settings()),
        btn('Event select', () => this.home()),
      ),
    );
  }
  confirm(mode) {
    this.show(
      'confirm',
      title('Replace this run?'),
      note(
        'Starting ' + names[mode] +
          ' ends your saved run. Only finished courses qualify for a leaderboard.',
      ),
      h(
        'div',
        { class: 'g-actions' },
        btn('Start new run', () => this.game.start(mode), true),
        btn('Cancel', () => this.home()),
      ),
    );
  }
  results(s, points) {
    const finished = s.finishReason === 'finish';
    this.show(
      'results',
      h('p', { class: 'g-eyebrow', text: names[s.mode] }),
      title(
        finished
          ? s.mode === 'time' ? time(s.tick) : fmt(s.score) + ' pts'
          : s.finishReason === 'timeout'
          ? 'Time’s up'
          : 'Missed the gate',
      ),
      note(
        (s.mode === 'time'
          ? s.gate + ' / 5 gates'
          : s.stats.tricks + ' tricks · ' + fmt(s.stats.best_trick) + ' best trick') +
          ' · ' + miles(s.d) + ' · ' + s.stats.crashes + ' crashes',
      ),
      note(this.bestText(s.mode) + (points ? ' · +' + points + ' Arcade Points this visit' : '')),
      h(
        'div',
        { class: 'g-actions' },
        btn('Ride again', () => this.game.start(s.mode), true),
        btn('Event select', () => this.home()),
      ),
    );
  }
  guide() {
    this.show(
      'help',
      title('How to ride'),
      note(
        'Drag and hold to carve, or steer with A/D or ←/→. Flick sideways and release quickly or press Q to switch feet. Hold Speed or Shift to tuck.',
      ),
      note(
        'Follow the gate arrows in Time Trial. Blue jumps link together. Orange kickers give you more air. Tap Jump or Space, or charge and release at the lip.',
      ),
      note(
        'Swipe sideways for a 180, up for a frontflip or down for a backflip. Mix directions or tap WASD or arrows midair. Press Jump again in the air to grab. Let go before touchdown.',
      ),
      note(
        'Link different tricks within seven seconds to grow your multiplier. Repeats pay less. Pause with Ⅱ or Escape.',
      ),
      btn('Back', () => this.backToMenu()),
    );
  }
  backToMenu() {
    this.game.paused ? this.pause() : this.home();
  }
  settings() {
    const g = this.game,
      body = h('div', { class: 'fl-fields' }),
      { navigation, panels } = settingsSections(body);
    for (const [panel, key, label, type, max, step] of toggles) {
      const value = key === 'page'
        ? SiteTheme.pageTheme()
        : key === 'appearance'
        ? SiteTheme.appearance()
        : g.options[key];
      let input;
      if (Array.isArray(type)) {
        input = h(
          'select',
          null,
          type.map((t) => h('option', { value: t.id || t, text: t.label || t })),
        );
        input.value = value;
      } else if (type === 'color') {
        input = h('input', {
          type,
          name: key,
          value: value || '#' + g.world.rider.mats.get(key).color.getHexString(),
        });
      } else if (max) input = h('input', { type: 'range', min: type, max, step, value });
      else input = h('input', { type: 'checkbox', checked: value });
      const output = h('span', { text: label + (max ? ' · ' + value : '') });
      input.oninput = () => {
        if (key === 'page') SiteTheme.setPageTheme(input.value);
        else if (key === 'appearance') SiteTheme.setAppearance(input.value);
        else g.options[key] = max ? Number(input.value) : type ? input.value : input.checked;
        if (max) output.textContent = label + ' · ' + input.value;
        if (panel === 'theme' || key === 'graphics' || key === 'shadows') g.world.apply();
        if (key === 'page' || key === 'appearance') {
          for (const color of ['coat', 'board']) {
            const field = body.querySelector('[name="' + color + '"]');
            if (!g.options[color]) {
              field.value = '#' + g.world.rider.mats.get(color).color.getHexString();
            }
          }
        }
        this.save();
      };
      panels[panel].append(h('label', null, output, input));
    }
    panels.theme.append(btn('Use theme colors', () => {
      g.options.coat = g.options.board = '';
      g.world.apply();
      this.save();
      this.settings();
      this.menu.querySelector('[aria-controls="game-settings-theme"]').click();
    }));
    panels.controls.append(
      note(
        'Smaller drags and swipes register at higher sensitivity. Flick sideways and release to switch stance.',
      ),
    );
    this.show(
      'settings',
      h(
        'div',
        { class: 'game-settings-header' },
        title('Settings'),
        btn('Done', () => {
          this.backToMenu();
          g.platform.retry(() => g.platform.save());
        }),
      ),
      navigation,
      body,
    );
  }
  save() {
    localStorage.setItem(
      'tsd.frostline.v1.' + window.ArcadePlayer.id,
      JSON.stringify(this.game.options),
    );
  }
  update(s, input) {
    const air = !!s.air;
    this.jump.style.display = air ? 'none' : '';
    this.grab.style.display = air ? '' : 'none';
    this.speed.classList.toggle('dim', air || !!s.crash);
    if (this.action.disabled !== !!s.crash) this.action.disabled = !!s.crash;
    this.action.style.setProperty('--charge', s.charge / 42 * 360 + 'deg');
    set(this.label, air ? 'Grab' : 'Jump');
    for (const key of ['speed', 'action']) this[key].classList.toggle('pressed', input.held(key));
    const trial = s.mode === 'time';
    set(this.left, trial ? (s.clock / hz).toFixed(1) + 's' : fmt(s.score) + ' pts');
    this.left.classList.toggle('warn', trial && s.clock < 300);
    const [d, x, w, , section] = gates[s.gate] || gates.at(-1);
    set(
      this.right,
      mph(s.v) + ' mph · ' + (trial ? 'Gate ' + (s.gate + 1) + '/5' : multiplier(s) + '×') + ' · ' +
        (s.stance < 0 ? 'Switch' : 'Regular'),
    );
    set(this.best, this.bestText(s.mode));
    const dist = (trial ? d : finish) - s.d;
    const arrow = trial ? (s.x < x - w + 1 ? '→ ' : s.x > x + w - 1 ? '← ' : '↓ ') : '';
    set(
      this.gate,
      section + '  ·  ' + arrow + (trial ? '' : 'Finish ') +
        (dist < 160 ? Math.round(dist * 3.28084) + ' ft' : miles(dist)),
    );
    const t = air ? trick(s) : null;
    const label = air
      ? t.name + ' · +' + fmt(t.points)
      : s.tick - s.noticeAt < 82
      ? s.grade + ' · ' + s.notice + (s.bank ? ' +' + fmt(s.bank) : '')
      : '';
    this.result.hidden = !label;
    set(this.result, label);
  }
}
