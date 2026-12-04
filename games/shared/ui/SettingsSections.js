import { h } from './dom.js';

const sections = [
  ['gameplay', 'Gameplay'],
  ['controls', 'Controls'],
  ['display', 'Display'],
  ['audio', 'Audio'],
  ['theme', 'Theme'],
];

export function settingsSections(body) {
  const navigation = h('div', {
    class: 'game-settings-nav',
    role: 'group',
    'aria-label': 'Settings categories',
  });
  const panels = {};
  const buttons = {};

  function select(key) {
    for (const [id] of sections) {
      panels[id].hidden = id !== key;
      buttons[id].setAttribute('aria-pressed', String(id === key));
    }
    body.scrollTop = 0;
  }

  for (const [key, label] of sections) {
    const id = 'game-settings-' + key;
    panels[key] = h('section', { id, 'aria-label': label });
    buttons[key] = h('button', {
      type: 'button',
      text: label,
      'aria-controls': id,
      onclick: () => select(key),
    });
    body.append(panels[key]);
    navigation.append(buttons[key]);
  }
  select('gameplay');
  return { navigation, panels };
}
