/* Arcade library and game registration. */
(function () {
  'use strict';
  const games = [];
  const $ = (id) => document.getElementById(id);

  const Arcade = window.Arcade = {
    getGames() {
      return games.slice();
    },
    dateLabel(value, prefix = '') {
      const date = new Date(value + 'T00:00:00Z');
      const time = document.createElement('time');
      time.className = 'arcade-release';
      time.dateTime = value;
      time.textContent = prefix + new Intl.DateTimeFormat(undefined, {
        dateStyle: 'long', timeZone: 'UTC',
      }).format(date);
      return time;
    },
    register(def) {
      if (!def || !def.id || !def.href) return;
      if (games.some((g) => g.id === def.id)) return;
      games.push(def);
      if (ready) renderLibrary();
    },
  };

  let ready = false;

  function launchFromHash() {
    const game = games.find((entry) => entry.id === location.hash.slice(1));
    if (game && window.ArcadePlayer) location.assign(game.href);
  }

  /* ---------- Library ---------- */
  let genre = 'all';
  function renderLibrary() {
    const grid = $('arcade-grid');
    const genres = Array.from(new Set(games.map((g) => g.genre).filter(Boolean)));
    const bar = $('arcade-filters');
    const chips = $('arcade-genres');
    bar.hidden = genres.length < 2;
    chips.innerHTML = '';
    ['all'].concat(genres).forEach((gn) => {
      const b = document.createElement('button');
      b.className = 'filter-chip' + (gn === genre ? ' active' : '');
      b.type = 'button';
      b.textContent = gn === 'all' ? 'All' : gn;
      b.setAttribute('aria-pressed', String(gn === genre));
      b.addEventListener('click', () => {
        genre = gn;
        renderLibrary();
      });
      chips.appendChild(b);
    });

    grid.replaceChildren();
    const list = games.filter((g) => genre === 'all' || g.genre === genre);
    for (const game of list) {
      const card = document.createElement('a');
      card.className = 'project-card project arcade-card';
      card.dataset.gameId = game.id;
      card.href = 'arcade.html?game=' + encodeURIComponent(game.id);
      const heading = document.createElement('h3');
      heading.textContent = game.title;
      if (game.icon) {
        const icon = document.createElement('span');
        icon.className = 'arcade-game-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.style.maskImage = icon.style.webkitMaskImage = 'url("' + game.icon + '")';
        heading.prepend(icon);
      }
      const description = document.createElement('p');
      description.textContent = game.description;
      const action = document.createElement('span');
      action.className = 'btn btn-primary arcade-card-action';
      action.textContent = 'View game';
      card.setAttribute('aria-label', 'View ' + game.title);
      card.append(heading);
      if (game.releaseDate) card.append(Arcade.dateLabel(game.releaseDate, 'Released '));
      card.append(description, action);
      grid.append(card);
    }
    $('arcade-empty').hidden = games.length > 0;
  }

  /* ---------- Wiring ---------- */
  function init() {
    ready = true;
    renderLibrary();
    window.addEventListener('popstate', launchFromHash);
    launchFromHash();
  }
  // Games register synchronously from later <script> tags, so wait for load.
  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();
