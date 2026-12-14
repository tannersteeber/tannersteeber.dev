import { captcha } from './captcha.js?v=2';
import { callbackUrl, checked, client, createRecoveryAuth, invoke, player, rpc } from './client.js?v=recovery-1';
import { formatStatistic, statisticLabel, statisticDefinition } from './statistics.js?v=0.9.12';
const host = document.getElementById('arcade-account'),
  library = document.getElementById('arcade-library');
let user,
  profile,
  mode = 'signin',
  view = 'Library',
  generation = 0,
  recovery = false,
  recoveryAuth,
  passwordForm;
const recoveryUrl = new URL(location.href);
const recoveryFragment = new URLSearchParams(recoveryUrl.hash.slice(1));
let recoveryToken = recoveryFragment.get('arcade_recovery');
let recoveryRequested = recoveryToken !== null || recoveryUrl.searchParams.get('recovery') === '1' ||
  recoveryFragment.get('type') === 'recovery';
if (recoveryToken !== null) {
  recoveryUrl.hash = '';
  recoveryUrl.searchParams.set('recovery', '1');
  history.replaceState(null, '', recoveryUrl);
}
const games = window.Arcade.getGames();
const names = { arcade: 'Arcade', ...Object.fromEntries(games.map(({ id, title }) => [id, title])) };
const arcadeTitle = document.title;
function el(tag, text, attrs = {}) {
  const n = document.createElement(tag);
  if (text !== null) n.textContent = text;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
function button(text, fn, parent, attrs = {}) {
  const b = el('button', text, { type: 'button', class: 'btn', ...attrs });
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      status(e.message, true);
    } finally {
      b.disabled = false;
    }
  });
  parent.append(b);
  return b;
}
function clearHost() {
  for (const f of host.querySelectorAll('form')) f.challenge?.destroy?.();
  host.replaceChildren();
}
function status(message, error = false, target = host) {
  let n = document.getElementById('ap-status');
  if (!n) {
    n = el('p', null, {
      id: 'ap-status',
      class: 'ap-status',
      role: 'status',
      'aria-live': 'polite',
      'aria-atomic': 'true',
    });
  }
  if (target.tagName === 'FORM') target.insertBefore(n, target.querySelector('[type=submit]'));
  else if (!n.isConnected) target.prepend(n);
  n.textContent = message;
  n.dataset.error = String(error);
}
let fieldId = 0;
function field(form, label, name, type = 'text', value = '') {
  const group = el('div', null, { class: 'ap-field' }),
    id = `ap-field-${++fieldId}`,
    l = el('label', label, { for: id }),
    i = el('input', null, { id, name, type });
  i.value = value;
  i.required = true;
  group.append(l);
  if (type === 'password') {
    i.minLength = 12;
    i.autocomplete = name === 'current' || (mode === 'signin' && name === 'password' && !recovery)
      ? 'current-password'
      : 'new-password';
    const row = el('div', null, { class: 'ap-input-row' });
    row.append(i);
    button(
      'Show',
      () => {
        const show = i.type === 'password';
        i.type = show ? 'text' : 'password';
        toggle.textContent = show ? 'Hide' : 'Show';
        toggle.setAttribute('aria-pressed', String(show));
        toggle.setAttribute(
          'aria-label',
          `${show ? 'Hide' : 'Show'} ${name === 'current' ? 'current password' : 'password'}`,
        );
      },
      row,
      {
        class: 'ap-password-toggle',
        'aria-label': name === 'current' ? 'Show current password' : 'Show password',
        'aria-pressed': 'false',
        'aria-controls': id,
      },
    );
    const toggle = row.querySelector('button');
    group.append(row);
  } else group.append(i);
  if (type === 'email') {
    i.autocomplete = 'email';
    i.spellcheck = false;
    i.autocapitalize = 'none';
  }
  form.append(group);
  return i;
}
function check(form, text, value) {
  const l = el('label', text, { class: 'ap-check' }), i = el('input', null, { type: 'checkbox' });
  i.checked = value;
  l.prepend(i);
  form.append(l);
  return i;
}
function form(parent, fn) {
  const f = el('form', null, { class: 'ap-form' });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.getAttribute('aria-busy') === 'true') return;
    const b = f.querySelector('[type=submit]'), text = b.textContent;
    b.disabled = true;
    b.textContent = 'Please wait…';
    f.setAttribute('aria-busy', 'true');
    status('Working…', false, f);
    try {
      await fn(f);
    } catch (err) {
      status(err.message, true, f);
    } finally {
      f.challenge?.reset();
      b.disabled = false;
      b.textContent = text;
      f.removeAttribute('aria-busy');
    }
  });
  parent.append(f);
  return f;
}
const submit = (f, text) =>
  f.append(el('button', text, { class: 'btn btn-primary', type: 'submit' }));
function card(title, parent = host) {
  const c = el('section', null, { class: 'ap-card' });
  c.append(el('h2', title));
  parent.append(c);
  return c;
}
function verificationPrompt(email) {
  clearHost();
  library.hidden = true;
  const c = card('Check your email');
  c.classList.add('ap-confirmation');
  const heading = c.querySelector('h2');
  c.append(
    el(
      'p',
      `Check ${email} for a verification link. Open the link to verify your account, then sign in to play.`,
    ),
  );
  c.append(
    el(
      'p',
      'If you don’t see the email, check your spam or junk folder. You can resend the verification email from Sign In.',
      { class: 'ap-note' },
    ),
  );
  button('Back to Sign In', () => {
    mode = 'signin';
    auth(email);
  }, c);
  heading.tabIndex = -1;
  heading.focus();
}
function auth(prefillEmail = '') {
  clearHost();
  library.hidden = true;
  const c = card('Welcome to the Arcade');
  c.classList.add('ap-auth');
  const intro = el('div', null, { class: 'ap-auth-intro' });
  intro.append(...c.childNodes);
  c.append(intro);
  intro.prepend(el('p', 'Your player account', { class: 'ap-eyebrow' }));
  intro.append(
    el('p', 'Sign in to play, keep your progress across devices, and manage your player profile.'),
  );
  const benefits = el('ul', null, { class: 'ap-benefits' });
  for (
    const text of [
      'One account for every game',
      'Your progress, across devices',
      'You choose what your profile shares',
    ]
  ) benefits.append(el('li', text));
  intro.append(benefits);
  const pane = el('div', null, { class: 'ap-auth-fields' });
  c.append(pane);
  const tabs = el('div', null, {
    class: 'ap-actions ap-auth-tabs',
    role: 'group',
    'aria-label': 'Account access',
  });
  pane.append(tabs);
  for (
    const [m, label] of [['signin', 'Sign In'], ['signup', 'Create Account'], [
      'reset',
      'Forgot Password',
    ]]
  ) {
    button(
      label,
      () => {
        const email = f.elements.email.value;
        mode = m;
        auth(email);
        host.querySelector('.ap-auth-tabs [aria-pressed=true]').focus();
      },
      tabs,
      { 'aria-pressed': mode === m },
    );
  }
  const descriptions = {
    signin: ['Welcome back', 'Sign in with your verified email to open the game library.'],
    signup: [
      'Create your account',
      'Use an email you can access. We’ll send you a link to verify your account.',
    ],
    reset: ['Reset your password', 'Enter your account email and we’ll send you a recovery link.'],
  };
  pane.append(
    el('h3', descriptions[mode][0]),
    el('p', descriptions[mode][1], { class: 'ap-note' }),
  );
  const f = form(pane, async (f) => {
    const email = f.elements.email.value.trim(), captchaToken = challenge.token();
    if (mode === 'reset') {
      await checked(
        client.auth.resetPasswordForEmail(email, {
          redirectTo: callbackUrl() + '?recovery=1',
          captchaToken,
        }),
      );
      status('If this address can receive a recovery email, a link is on its way.', false, f);
    } else if (mode === 'signup') {
      const data = await checked(
        client.auth.signUp({
          email,
          password: f.elements.password.value,
          options: { emailRedirectTo: callbackUrl(), captchaToken },
        }),
      );
      if (data.session) await refresh();
      else verificationPrompt(email);
    } else {
      await checked(
        client.auth.signInWithPassword({
          email,
          password: f.elements.password.value,
          options: { captchaToken },
        }),
      );
      await refresh();
    }
  });
  field(f, 'Email', 'email', 'email', prefillEmail);
  if (mode !== 'reset') field(f, 'Password (at least 12 characters)', 'password', 'password');
  const challenge = captcha(f);
  f.challenge = challenge;
  submit(
    f,
    mode === 'signin' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Recovery Email',
  );
  if (mode === 'signin') {
    button(
      'Resend verification email',
      async () => {
        const email = f.elements.email.value.trim();
        if (!email || !f.elements.email.reportValidity()) {
          throw new Error('Enter your email first.');
        }
        try {
          await checked(
            client.auth.resend({
              type: 'signup',
              email,
              options: { emailRedirectTo: callbackUrl(), captchaToken: challenge.token() },
            }),
          );
          status('Check your email for a verification link.', false, f);
        } finally {
          challenge.reset();
        }
      },
      pane,
      { class: 'btn ap-text-button' },
    );
  }
}

function profileForm(parent, initial = false) {
  const f = form(parent, async () => {
    profile = await rpc('arcade_profile_save', {
      p_username: username.value.trim(),
      p_public: pub.checked,
      p_ranked: ranked.checked,
      p_display_name: display.value.trim(),
    });
    await refresh();
    status('Profile saved.');
  });
  const username = field(f, 'Username', 'username', 'text', profile?.username || '');
  username.pattern = '[A-Za-z0-9_]{3,24}';
  username.minLength = 3;
  username.maxLength = 24;
  username.autocomplete = 'username';
  username.insertAdjacentElement(
    'afterend',
    el('span', '3–24 letters, numbers, or underscores.', { class: 'ap-field-hint' }),
  );
  const display = field(
    f,
    'Display name (optional)',
    'display_name',
    'text',
    profile?.display_name || '',
  );
  display.required = false;
  display.maxLength = 40;
  const pub = check(
      f,
      'Allow signed-in players to view my verified profile',
      profile?.public_profile || false,
    ),
    ranked = check(f, 'Participate in verified leaderboards', profile?.leaderboard_opt_in || false);
  submit(f, initial ? 'Create Player Profile' : 'Save Profile');
}
async function refresh() {
  const current = ++generation;
  if (recovery || recoveryToken || recoveryAuth) {
    if (!passwordForm?.isConnected) renderRecovery();
    return;
  }
  if (recoveryRequested) {
    recoveryProblem();
    return;
  }
  try {
    user = await player();
    const p = await checked(
      client.from('arcade_profiles').select('*').eq('user_id', user.id).maybeSingle(),
    );
    if (current !== generation) return;
    profile = p;
    window.ArcadePlayer = { id: user.id };
    render();
  } catch (e) {
    if (current !== generation) return;
    if (/sign in|session|jwt|auth|verified/i.test(e.message)) {
      user = null;
      window.ArcadePlayer = null;
      auth();
    } else {
      clearHost();
      library.hidden = true;
      card('Arcade connection').append(
        el('p', 'The Arcade backend is not ready or could not be reached.'),
      );
      status(e.message, true);
      button('Try Again', refresh, host);
    }
  }
}
function leaveRecovery() {
  recovery = false;
  recoveryAuth = null;
  recoveryToken = null;
  recoveryRequested = false;
  history.replaceState(null, '', location.pathname);
}
function recoveryProblem() {
  clearHost();
  library.hidden = true;
  const c = card('Password reset link unavailable');
  c.classList.add('ap-confirmation');
  c.append(el('p', 'This link may have expired or already been used. Request a new email to reset your password.', {
    class: 'ap-note',
  }));
  button('Request a new reset link', () => {
    leaveRecovery();
    mode = 'reset';
    auth();
    host.querySelector('input[name=email]').focus();
  }, c, { class: 'btn btn-primary' });
  const heading = c.querySelector('h2');
  heading.tabIndex = -1;
  heading.focus();
}
function renderRecovery() {
  clearHost();
  library.hidden = true;
  const c = card('Choose a new password');
  c.classList.add('ap-confirmation');
  c.append(el('p', 'Choose a password with at least 12 characters to secure your account.', {
    class: 'ap-note',
  }));
  passwordForm = form(c, async (f) => {
    if (recoveryToken) {
      // I redeem the email token only when the player submits the new password.
      const candidate = createRecoveryAuth();
      const { data, error } = await candidate.verifyOtp({ type: 'recovery', token_hash: recoveryToken });
      if (error?.code === 'otp_expired' || [400, 403, 422].includes(error?.status) ||
        (!error && !data.session)) {
        recoveryToken = null;
        recoveryProblem();
        return;
      }
      if (error) throw error;
      recoveryToken = null;
      recoveryAuth = candidate;
    }
    await checked((recoveryAuth || client.auth).updateUser({ password: f.elements.password.value }));
    leaveRecovery();
    mode = 'signin';
    await refresh();
    status('Password updated.');
  });
  field(passwordForm, 'New password', 'password', 'password');
  submit(passwordForm, 'Update Password');
  const heading = c.querySelector('h2');
  heading.tabIndex = -1;
  heading.focus();
}
function render() {
  clearHost();
  library.hidden = true;
  if (!profile) {
    const setup = card('Choose your player name');
    setup.classList.add('ap-confirmation');
    setup.append(
      el(
        'p',
        'Choose how you appear in the Arcade. Your profile and rankings are private unless you opt in.',
        { class: 'ap-note' },
      ),
    );
    profileForm(setup, true);
    button('Sign Out', () => checked(client.auth.signOut()), host);
    return;
  }
  const top = el('div', null, { class: 'ap-topline' });
  top.append(el('p', `Playing as ${profile.username}`));
  button('Sign Out', async () => {
    await checked(client.auth.signOut());
    auth();
  }, top);
  host.append(top);
  const nav = el('nav', null, { class: 'ap-nav', 'aria-label': 'Arcade account' });
  host.append(nav);
  const inProgress = Object.hasOwn(progressViews, view);
  for (const [destination, label] of [
    ['Library', 'Games'], ['Profile', 'My Progress'], ['Leaderboards', 'Leaderboards'],
    ['Wallet', 'Wallet'], ['Settings', 'Settings'],
  ]) {
    viewButton(nav, destination, label, view === destination || (destination === 'Profile' && inProgress));
  }
  status('');
  if (view === 'Library') {
    const params = new URLSearchParams(location.search);
    const requestedGame = params.get('game');
    if (requestedGame === null) {
      library.hidden = false;
      return;
    }
    const game = games.find(({ id }) => id === requestedGame);
    document.title = game ? game.title + ' — Arcade' : 'Game unavailable — Arcade';
    if (game) gameDetails(game, params.get('section'));
    else card('Game unavailable').append(el('p', 'Choose a game from the Arcade library.'));
    return;
  }
  const panel = card(inProgress ? 'My Progress' : view);
  if (inProgress) {
    const sections = el('div', null, { class: 'ap-section-nav', role: 'group', 'aria-label': 'Progress views' });
    for (const [destination, label] of Object.entries(progressViews)) {
      viewButton(sections, destination, label, destination === view, 'progress');
    }
    panel.append(sections);
  }
  loadPanel(panel, loadView);
}
async function loadPanel(panel, load) {
  panel.setAttribute('aria-busy', 'true');
  const loading = el('p', 'Loading…', { class: 'ap-loading', role: 'status' });
  panel.append(loading);
  try {
    await load(panel);
  } catch (error) {
    if (panel.isConnected) panel.append(el('p', error.message, { class: 'ap-note', role: 'status' }));
  } finally {
    loading.remove();
    panel.removeAttribute('aria-busy');
  }
}
const progressViews = { Profile: 'Overview', Statistics: 'Stats', Achievements: 'Achievements' };
function viewButton(group, destination, label, selected, area = 'account') {
  const id = area + '-' + destination;
  button(label, () => {
    const url = new URL(location.href);
    if (url.searchParams.has('game')) {
      url.searchParams.delete('game');
      url.searchParams.delete('section');
      history.replaceState(history.state, '', url);
      document.title = arcadeTitle;
    }
    view = destination;
    render();
    document.getElementById(id)?.focus({ preventScroll: true });
  }, group, { id, 'aria-pressed': selected });
}
async function loadView(panel) {
  if (view === 'Profile') {
    const [sessions, ach] = await Promise.all([
      checked(client.from('arcade_stats').select('value').eq('period_id', 'all')
        .eq('game_id', 'arcade').eq('stat', 'runs_started').eq('verified', true).maybeSingle()),
      checked(client.from('arcade_achievements').select('*')),
    ]);
    panel.append(
      el(
        'p',
        `${profile.display_name ? profile.display_name + ' · ' : ''}${profile.username} · Joined ${
          new Date(profile.created_at).toLocaleDateString()
        }`,
      ),
    );
    metrics(panel, [
      ['Game sessions', sessions?.value || 0],
      ['Achievements', ach.length],
    ]);
    panel.append(
      el(
        'p',
        'Your wallet and practice records are private. Public profiles include verified statistics only.',
        { class: 'ap-note' },
      ),
    );
  }
  if (view === 'Statistics') await statistics(panel);
  if (view === 'Achievements') await achievements(panel);
  if (view === 'Settings') {
    const grid = el('div', null, { class: 'ap-settings-grid' }),
      identity = el('section', null, { class: 'ap-settings-section' }),
      security = el('section', null, { class: 'ap-settings-section' });
    panel.append(grid);
    grid.append(identity, security);
    identity.append(el('h3', 'Player profile'));
    profileForm(identity);
    security.append(el('h3', 'Password & security'));
    const pw = form(security, async () => {
      await checked(
        client.auth.updateUser({
          password: pw.elements.password.value,
          currentPassword: pw.elements.current.value,
        }),
      );
      status('Password changed.');
      pw.reset();
    });
    field(pw, 'Current password', 'current', 'password');
    field(pw, 'New password', 'password', 'password').autocomplete = 'new-password';
    submit(pw, 'Change Password');
    button('Sign Out All Devices', async () => {
      await checked(client.auth.signOut({ scope: 'global' }));
      auth();
    }, security);
    const danger = card('Delete account', panel);
    danger.classList.add('ap-danger');
    danger.append(
      el(
        'p',
        'Permanently remove your profile, cloud saves, statistics, and virtual balances. Enter your password and type DELETE to confirm.',
      ),
    );
    const df = form(danger, async () => {
      if (df.elements.confirm.value !== 'DELETE') throw new Error('Type DELETE to confirm.');
      await checked(
        client.auth.signInWithPassword({
          email: user.email,
          password: df.elements.password.value,
          options: { captchaToken: deletionChallenge.token() },
        }),
      );
      await invoke({ action: 'delete-account' });
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('tsd.') && key.includes(user.id)) localStorage.removeItem(key);
      }
      await client.auth.signOut({ scope: 'local' });
      auth();
      status('Your account has been deleted.');
    });
    const deletionChallenge = captcha(df);
    df.challenge = deletionChallenge;
    field(df, 'Password', 'password', 'password');
    field(df, 'Type DELETE', 'confirm');
    submit(df, 'Permanently Delete Account');
  }
  if (view === 'Wallet') await wallet(panel);
  if (view === 'Leaderboards') await leaderboard(panel);
}
function gameLink(game, section) {
  return 'arcade.html?' + new URLSearchParams({ game: game.id, section });
}
function progressGroup(parent, game, section) {
  const group = el('section', null, { class: 'ap-game-progress' });
  const heading = el('h3', null);
  heading.append(el('a', game.title, { href: gameLink(game, section) }));
  group.append(heading);
  parent.append(group);
  return group;
}
function gameDetails(game, initial) {
  const panel = card(game.title);
  panel.classList.add('ap-game-detail');
  const heading = panel.querySelector('h2');
  if (game.icon) {
    const icon = el('span', null, { class: 'arcade-game-icon', 'aria-hidden': 'true' });
    icon.style.maskImage = icon.style.webkitMaskImage = 'url("' + game.icon + '")';
    heading.prepend(icon);
  }
  const header = el('div', null, { class: 'ap-game-header' });
  header.append(heading);
  header.append(el('a', 'Play', {
    class: 'btn btn-primary', href: game.href, 'aria-label': 'Play ' + game.title,
  }));
  panel.append(header);
  const sections = el('div', null, {
    class: 'ap-section-nav', role: 'group', 'aria-label': game.title + ' views',
  });
  const content = el('div', null);
  const views = {
    overview: (body) => {
      body.append(el('p', game.description, { class: 'ap-game-description' }));
      if (game.releaseDate) body.append(window.Arcade.dateLabel(game.releaseDate, 'Released '));
      if (game.info?.about?.length) {
        body.append(el('h3', 'About ' + game.title),
          ...game.info.about.map((paragraph) => el('p', paragraph)));
      }
      if (game.info?.controls) {
        body.append(el('h3', 'Controls'), el('p', game.info.controls));
      }
    },
    stats: (body) => statistics(body, game),
    achievements: (body) => achievements(body, game),
    updates: (body) => {
      if (!game.info?.updates?.length) {
        body.append(el('p', 'No updates published yet.', { class: 'ap-empty' }));
        return;
      }
      const history = el('div', null, { class: 'ap-game-updates' });
      for (const update of game.info.updates) {
        const entry = el('section', null);
        entry.append(el('h3', update.title));
        if (update.date) entry.append(window.Arcade.dateLabel(update.date));
        const list = el('ul', null);
        for (const item of update.items) list.append(el('li', item));
        entry.append(list);
        history.append(entry);
      }
      body.append(history);
    },
  };
  const buttons = new Map();
  function select(section) {
    for (const [id, control] of buttons) control.setAttribute('aria-pressed', String(id === section));
    const body = el('div', null, { class: 'ap-game-content' });
    content.replaceChildren(body);
    return loadPanel(body, views[section]);
  }
  for (const [id, label] of Object.entries({
    overview: 'Overview', stats: 'Stats', achievements: 'Achievements', updates: 'Updates',
  })) {
    buttons.set(id, button(label, () => select(id), sections));
  }
  panel.append(sections, content);
  select(Object.hasOwn(views, initial) ? initial : 'overview');
}
async function statistics(panel, game) {
  let definitions = client.from('arcade_stat_definitions').select('*');
  if (game) definitions = definitions.eq('game_id', game.id);
  const [defs, periods] = await Promise.all([
    checked(definitions),
    checked(
      client.from('arcade_periods').select('*').order('starts_at', { ascending: false }).limit(100),
    ),
  ]);
  const filters = el('div', null, { class: 'ap-filters' }),
    period = el('select', null, { 'aria-label': 'Statistics period' });
  period.append(el('option', 'All time', { value: 'all' }));
  for (const { id } of periods) {
    if (id !== 'all') period.append(el('option', id, { value: id }));
  }
  if (period.options.length > 1) {
    filterLabel(filters, 'Period', period);
    panel.append(filters);
  }
  const out = el('div', null, { class: 'ap-progress-games' });
  panel.append(out);
  let request = 0;
  async function load() {
    const seq = ++request;
    let query = client.from('arcade_stats').select('*').eq('period_id', period.value);
    if (game) query = query.eq('game_id', game.id);
    out.setAttribute('aria-busy', 'true');
    try {
      const stats = await checked(query);
      if (seq !== request || !out.isConnected) return;
      out.replaceChildren();
      if (!game) {
        const totals = stats.filter((row) => row.game_id === 'arcade');
        if (totals.length) {
          const group = el('section', null, { class: 'ap-game-progress' });
          group.append(el('h3', 'Arcade totals'));
          renderStatistics(group, totals, defs);
          out.append(group);
        }
      }
      for (const entry of game ? [game] : games) {
        const group = game ? out : progressGroup(out, entry, 'stats');
        const rows = stats.filter((row) => row.game_id === entry.id);
        renderStatistics(group, rows, defs);
      }
    } catch (error) {
      if (seq === request && out.isConnected) {
        out.replaceChildren(el('p', error.message, { class: 'ap-note', role: 'status' }));
      }
    } finally {
      if (seq === request) out.removeAttribute('aria-busy');
    }
  }
  period.onchange = load;
  await load();
  if (game) return;
  const casino = await checked(
    client.from('arcade_casino_stats').select('*').eq('period_id', 'all').limit(25),
  );
  if (casino.length) {
    panel.append(el('h3', 'Casino performance'));
    table(
      panel,
      ['Game', 'Rounds', 'Wins', 'Net chips', 'Largest payout'],
      casino.map(
        (s) => [s.game_id, s.rounds, s.wins, format(s.net_winnings), format(s.largest_payout)],
      ),
    );
  }
}
function renderStatistics(group, rows, defs) {
  const recordList = (parent, records) => {
    const grid = el('dl', null, { class: 'ap-stat-grid' });
    for (const row of records) {
      const definition = statisticDefinition(defs, row.game_id, row.stat);
      const cell = el('div', null);
      cell.append(el('dt', statisticLabel(definition)), el('dd', formatStatistic(definition, row.value)));
      grid.append(cell);
    }
    parent.append(grid);
  };
  const verified = rows.filter((row) => row.verified);
  const practice = rows.filter((row) => !row.verified);
  group.append(el('p', verified.length ? 'Verified stats' : 'No verified stats yet.', { class: 'ap-note' }));
  if (verified.length) recordList(group, verified);
  if (practice.length) {
    const detail = el('details', null, { class: 'ap-practice' });
    detail.append(el('summary', 'Practice stats'));
    recordList(detail, practice);
    group.append(detail);
  }
}
async function achievements(panel, game) {
  let definitions = client.from('arcade_achievement_definitions').select('*');
  let lifetime = client.from('arcade_stats').select('*').eq('period_id', 'all').eq('verified', true);
  if (game) {
    definitions = definitions.eq('game_id', game.id);
    lifetime = lifetime.eq('game_id', game.id);
  }
  const [defs, unlocked, stats] = await Promise.all([
    checked(definitions.order('threshold').order('id')),
    checked(client.from('arcade_achievements').select('*')),
    checked(lifetime),
  ]);
  const earned = new Map(unlocked.map(({ achievement_id, unlocked_at }) => [achievement_id, unlocked_at]));
  panel.append(el('p', 'Earn achievements through verified play.', { class: 'ap-note' }));
  const groups = el('div', null, { class: 'ap-progress-games' });
  panel.append(groups);
  for (const entry of game ? [game] : games) {
    const group = game ? groups : progressGroup(groups, entry, 'achievements');
    const goals = defs.filter(({ game_id }) => game_id === entry.id);
    if (!goals.length) {
      group.append(el('p', 'No achievements available yet.', { class: 'ap-empty' }));
      continue;
    }
    const count = goals.filter(({ id }) => earned.has(id)).length;
    group.append(el('p', `${count} of ${goals.length} unlocked`, { class: 'ap-achievement-count' }));
    const grid = el('ul', null, { class: 'ap-achievements' });
    group.append(grid);
    for (const goal of goals) {
      const date = earned.get(goal.id);
      const value = date ? goal.threshold : Math.min(
        goal.threshold, Number(stats.find((s) => s.game_id === goal.game_id && s.stat === goal.stat)?.value || 0),
      );
      const stat = { game_id: goal.game_id, stat: goal.stat };
      const item = el('li', null, { class: 'ap-achievement', 'data-unlocked': Boolean(date) });
      item.append(
        el('strong', goal.name),
        el('p', goal.description, { class: 'ap-note' }),
        el('p', date
          ? 'Unlocked · ' + new Date(date).toLocaleDateString()
          : formatStatistic(stat, value) + ' / ' + formatStatistic(stat, goal.threshold),
        { class: 'ap-achievement-state' }),
        el('progress', null, { max: goal.threshold, value, 'aria-label': goal.name + ' progress' }),
      );
      grid.append(item);
    }
  }
}
async function wallet(panel) {
  const accountId = user.id;
  const [w, info, ledger] = await Promise.all([
    checked(client.from('arcade_wallets').select('*').single()),
    rpc('arcade_exchange_info'),
    checked(client.from('arcade_ledger').select('*').order('id', { ascending: false }).limit(25)),
  ]);
  metrics(panel, [['Arcade Points', w.arcade_points], ['Casino chip value', w.casino_chips, '$'], [
    'Lifetime earned',
    w.lifetime_earned,
  ], ['Points spent', w.lifetime_spent]]);
  panel.append(
    el('p', info.gameplay_rewards_enabled
      ? 'Eligible play earns Arcade Points. Exchange them for casino chips and save them here until the casino opens.'
      : 'Eligible play will earn Arcade Points when wallet rewards open.', {
      class: 'ap-note',
    }),
  );
  exchangeForm(panel, w, info, accountId);
  panel.append(el('h3', 'Recent transactions'));
  table(
    panel,
    ['Date', 'Currency', 'Change', 'Balance'],
    ledger.map(
      (l) => [
        new Date(l.created_at).toLocaleString(),
        l.currency === 'casino_chips' ? 'Casino chip value' : l.currency.replaceAll('_', ' '),
        format(l.delta),
        format(l.balance_after),
      ],
    ),
  );
}
const chipDenominations = [
  [1000, 'gold'], [500, 'purple'], [100, 'black'], [25, 'green'], [10, 'blue'], [5, 'red'], [1, 'white'],
];
function chipBreakdown(panel, wallet, choose) {
  const chips = el('ul', null, { class: 'ap-chip-grid', 'aria-label': 'Chip denominations' });
  let legacyValue = Number(wallet.casino_chips);
  for (const [denomination, color] of chipDenominations) {
    const count = wallet.chip_counts ? wallet.chip_counts[denomination] ?? 0
      : Math.floor(legacyValue / denomination);
    legacyValue %= denomination;
    const chip = el('li', null, { 'data-denomination': denomination });
    const label = '$' + format(denomination);
    const face = el(choose ? 'button' : 'strong', label, { class: 'ap-chip', 'data-color': color });
    if (choose) {
      face.type = 'button';
      face.setAttribute('aria-label', 'Exchange for ' + label + ' chip');
      face.setAttribute('aria-pressed', 'false');
      face.addEventListener('click', () => {
        if (choose(denomination) === false) return;
        for (const coin of chips.querySelectorAll('button')) {
          coin.setAttribute('aria-pressed', String(coin === face));
        }
      });
    }
    chip.append(face, el('span', '×' + format(count), { class: 'ap-chip-count' }));
    chips.prepend(chip);
  }
  panel.append(chips);
}
function pointLabel(amount) {
  return format(amount) + (amount === 1 ? ' Arcade Point' : ' Arcade Points');
}
function exchangeForm(panel, wallet, info, accountId) {
  panel.append(el('h3', 'Exchange Arcade Points'));
  const storageKey = 'tsd.arcade.exchange.' + accountId;
  let pending;
  try {
    pending = JSON.parse(localStorage.getItem(storageKey));
  } catch {}
  const available = Math.min(wallet.arcade_points, info.max_exchange_points);
  const unit = info.points_per_unit;
  const chipUnit = info.chips_per_unit;
  const enabled = Boolean(info.exchange_enabled && unit && chipUnit);
  const chooseChip = !pending && enabled && Boolean(wallet.chip_counts);
  if (chooseChip) {
    panel.append(el('p', pointLabel(unit) + ' = $' + format(chipUnit) +
      ' in virtual chips. Choose a denomination and quantity. Your wallet keeps the chips you select.', {
      class: 'ap-note',
    }));
  }
  const order = el('div', null, { class: 'ap-chip-order' });
  chipBreakdown(panel, wallet, chooseChip ? choose : null);
  panel.append(order);

  async function exchange(request, form) {
    try {
      const args = { p_key: request.key, p_points: request.points };
      if (request.denomination !== undefined) {
        args.p_denomination = request.denomination;
        args.p_quantity = request.quantity;
      }
      await rpc('arcade_exchange', args);
    } catch (error) {
      // The database checks for an accepted receipt before rejecting a new request.
      const rejected = error.code === 'P0001' && [
        'Insufficient balance', 'Invalid exchange amount', 'Exchange is awaiting an approved rate',
        'Idempotency key reused with different request',
      ].includes(error.message);
      if (rejected) localStorage.removeItem(storageKey);
      if (form.isConnected) {
        render();
        const message = error.message === 'Invalid exchange amount'
          ? 'This quote is no longer valid. Check the current rate and choose your chips again.'
          : error.message;
        status(rejected ? message : 'The exchange could not be confirmed. Retry to check the same exchange.', true);
      }
      return;
    }
    localStorage.removeItem(storageKey);
    if (form.isConnected) {
      render();
      status('Exchange complete. Casino chips are saved in your wallet.');
    }
  }
  if (pending) {
    const retry = form(order, (f) => exchange(pending, f));
    const selection = pending.denomination === undefined ? ''
      : ` for ${format(pending.quantity)} × $${format(pending.denomination)} chips`;
    retry.append(el('p', `Check the pending exchange of ${pointLabel(pending.points)}${selection}.`, {
      class: 'ap-note',
    }));
    submit(retry, 'Retry Exchange');
  } else if (!enabled) {
    order.append(el('p', 'Point exchange is currently closed.', { class: 'ap-empty' }));
  } else if (!wallet.chip_counts) {
    order.append(el('p', 'Chip selection is updating. Refresh the wallet shortly.', { class: 'ap-note' }));
  } else if (available < unit) {
    order.append(el('p', `You need at least ${pointLabel(unit)} to exchange.`, { class: 'ap-note' }));
  }

  function choose(denomination) {
    if (pending) return false;
    order.replaceChildren();
    // A quantity must purchase a whole number of the configured exchange units.
    let divisor = denomination, remainder = chipUnit;
    while (remainder) [divisor, remainder] = [remainder, divisor % remainder];
    const minimum = chipUnit / divisor;
    const cost = minimum * denomination / chipUnit * unit;
    const maximum = Math.floor(available / cost) * minimum;
    const label = '$' + format(denomination);
    if (maximum < minimum) {
      order.append(el('p', `You need ${pointLabel(cost)} for ${format(minimum)} × ${label}.`, {
        class: 'ap-note', role: 'status',
      }));
      return;
    }

    const checkout = form(order, async (f) => {
      const count = Number(quantity.value);
      const points = count / minimum * cost;
      if (!quantity.checkValidity() || !Number.isSafeInteger(points) || points <= 0) {
        throw new Error('Choose a chip quantity within your available balance.');
      }
      const request = { key: crypto.randomUUID(), points, denomination, quantity: count };
      localStorage.setItem(storageKey, JSON.stringify(request));
      pending = request;
      await exchange(request, f);
    });
    const quantity = field(checkout, 'Number of ' + label + ' chips', 'quantity', 'number', String(minimum));
    quantity.min = minimum;
    quantity.step = minimum;
    quantity.max = maximum;
    quantity.inputMode = 'numeric';
    const quote = el('p', null, { class: 'ap-note', role: 'status' });
    checkout.append(quote);
    function preview() {
      const count = Number(quantity.value);
      quote.textContent = quantity.validity.valid
        ? `${format(count)} × ${label} costs ${pointLabel(count / minimum * cost)}.`
        : `Choose up to ${format(maximum)} chips within your available balance.`;
    }
    quantity.addEventListener('input', preview);
    preview();
    submit(checkout, 'Confirm Exchange');
  }
}
const format = (n) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
function filterLabel(parent, text, select) {
  const label = el('label', text);
  label.append(select);
  parent.append(label);
}
function metrics(parent, pairs) {
  const grid = el('div', null, { class: 'ap-metrics' });
  for (const [label, value, prefix = ''] of pairs) {
    const d = el('div', null, { class: 'ap-metric' });
    d.append(el('strong', prefix + format(value)), el('span', label));
    grid.append(d);
  }
  parent.append(grid);
}
function table(parent, heads, rows) {
  const wrap = el('div', null, {
      class: 'ap-table-wrap',
      tabindex: '0',
      'aria-label': 'Scrollable records',
      role: 'region',
    }),
    t = el('table', null, { class: 'ap-table' }),
    h = el('tr', null);
  heads.forEach((x) => h.append(el('th', x, { scope: 'col' })));
  const thead = el('thead', null);
  thead.append(h);
  t.append(thead);
  const body = el('tbody', null);
  for (const row of rows) {
    const r = el('tr', null);
    for (const cell of row) {
      const d = el('td', null);
      d.append(cell instanceof Node ? cell : document.createTextNode(String(cell)));
      r.append(d);
    }
    body.append(r);
  }
  t.append(body);
  wrap.append(t);
  parent.append(wrap);
  if (!rows.length) {
    parent.append(
      el('p', 'No records yet. Your activity will appear here as you play.', { class: 'ap-empty' }),
    );
  }
}
async function leaderboard(panel) {
  const [defs, periods, games] = await Promise.all([
    checked(client.from('arcade_stat_definitions').select('*')),
    checked(
      client.from('arcade_periods').select('*').order('starts_at', { ascending: false }).limit(100),
    ),
    checked(client.from('arcade_games').select('id,name').eq('enabled', true).eq('competitive_enabled', true)),
  ]);
  const available = games.filter((game) => defs.some((def) => def.game_id === game.id && def.ranked));
  if (!available.length) {
    panel.append(el('p', 'Competitive rankings are awaiting validation and rule approval. Practice records remain private.'));
    return;
  }
  const gameTabs = el('div', null, { class: 'ap-section-nav', role: 'group', 'aria-label': 'Leaderboard games' });
  const filters = el('div', null, { class: 'ap-filters ap-board-filters' });
  const stat = el('select', null, { 'aria-label': 'Leaderboard statistic' });
  const statLabel = el('label', 'Statistic');
  const period = el('select', null, { 'aria-label': 'Ranking period' });
  const periodLabel = el('label', 'Period');
  statLabel.append(stat);
  periodLabel.append(period);
  filters.append(statLabel, periodLabel);
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
  for (const entry of periods) {
    const start = new Date(entry.starts_at);
    const label = entry.id === 'all' ? 'All time'
      : entry.kind === 'week' ? 'Week of ' + date.format(start)
      : entry.kind === 'month' ? start.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      : entry.id;
    period.append(el('option', label, { value: entry.id }));
  }
  if (period.querySelector('option[value="all"]')) period.value = 'all';
  periodLabel.hidden = periods.length <= 1;
  const title = el('h3', null, { class: 'ap-board-title' });
  const out = el('div', null, { class: 'ap-board-results' });
  const playerPanel = el('section', null, { class: 'ap-board-profile', 'aria-label': 'Player profile' });
  playerPanel.hidden = true;
  panel.append(gameTabs, filters, title);
  if (!profile.leaderboard_opt_in) {
    const optIn = el('div', null, { class: 'ap-actions ap-ranking-opt-in' });
    optIn.append(el('p', 'Join to show your username and verified scores.', { class: 'ap-note' }));
    button('Ranking Settings', () => {
      view = 'Settings';
      render();
      document.getElementById('account-Settings')?.focus({ preventScroll: true });
    }, optIn);
    panel.append(optIn);
  }
  panel.append(out, playerPanel);
  const gameButtons = new Map();
  const densities = ['score_low', 'score_medium', 'score_high', 'score_extreme'];
  let game = '', page = 0, request = 0, playerRequest = 0;
  const gameOrder = ['cruise', 'cutup', 'ripagolf', 'frostline'];
  function selectGame(id) {
    game = id;
    for (const [entry, control] of gameButtons) control.setAttribute('aria-pressed', String(entry === id));
    const choices = defs.filter((def) => def.game_id === id && def.ranked);
    const usesDifficulty = id === 'cutup' && choices.some((def) => densities.includes(def.stat));
    statLabel.firstChild.textContent = usesDifficulty ? 'Traffic difficulty' : 'Statistic';
    stat.setAttribute('aria-label', usesDifficulty ? 'Traffic difficulty' : 'Leaderboard statistic');
    if (usesDifficulty) choices.sort((a, b) => densities.indexOf(a.stat) - densities.indexOf(b.stat));
    stat.replaceChildren(...choices.map((def) => el('option', statisticLabel(def), { value: def.stat })));
    if (usesDifficulty && choices.some((def) => def.stat === 'score_medium')) stat.value = 'score_medium';
    statLabel.hidden = choices.length <= 1;
    filters.hidden = statLabel.hidden && periodLabel.hidden;
    return resetPage();
  }
  for (const entry of [...available].sort((a, b) => gameOrder.indexOf(a.id) - gameOrder.indexOf(b.id))) {
    const control = button(entry.name, () => selectGame(entry.id), gameTabs, { 'aria-pressed': false });
    gameButtons.set(entry.id, control);
  }
  function resetPage() {
    page = 0;
    return load();
  }
  function rankingRules(definition) {
    const rules = el('details', null, { class: 'ap-ranking-rules' });
    const text = [
      'Only opted-in players with verified results appear. Equal results share a rank.',
      'Weekly ranks begin on Monday at 00:00 UTC.',
    ];
    if (definition.game_id === 'frostline') {
      text.unshift('Northstar v1 finishes only. Fastest full Time Trial or highest banked Trick Attack score wins. Ties display in order of achievement.');
    }
    if (definition.game_id === 'cutup' && densities.includes(definition.stat)) {
      text.unshift('Finish a run at one traffic difficulty to rank. Runs that switch difficulty still count in your personal stats.');
    }
    rules.append(el('summary', 'Ranking rules'), ...text.map((line) => el('p', line, { class: 'ap-note' })));
    return rules;
  }
  function closePlayer() {
    playerRequest++;
    playerPanel.hidden = true;
    playerPanel.replaceChildren();
    out.hidden = false;
  }
  async function showPlayer(row, source) {
    const seq = ++playerRequest;
    const own = row.user_id === user.id;
    out.hidden = true;
    playerPanel.hidden = false;
    playerPanel.replaceChildren();
    const back = button('← Back to leaderboard', () => {
      closePlayer();
      source.focus();
    }, playerPanel);
    back.focus();
    const header = el('header', null, { class: 'ap-board-profile-header' });
    const name = el('h3', row.username);
    header.append(name);
    if (own) header.append(el('p', 'Your profile', { class: 'ap-note' }));
    playerPanel.append(header);
    if (row.rank != null) {
      const definition = statisticDefinition(defs, game, stat.value);
      const grid = el('div', null, { class: 'ap-metrics' });
      for (const [label, value] of [['Rank on this board', '#' + row.rank],
        [statisticLabel(definition), formatStatistic(definition, row.value)]]) {
        const cell = el('div', null, { class: 'ap-metric' });
        cell.append(el('strong', value), el('span', label));
        grid.append(cell);
      }
      playerPanel.append(grid);
    }
    const body = el('div', null, { class: 'ap-board-profile-body' });
    playerPanel.append(body);
    await loadPanel(body, async () => {
      const player = own ? {
        profile,
        stats: await checked(client.from('arcade_stats').select('*').eq('period_id', 'all').eq('verified', true)),
      } : await rpc('arcade_public_profile', { p_user: row.user_id });
      if (seq !== playerRequest || !body.isConnected) return;
      if (!player) {
        body.append(el('p', 'This player keeps their profile private.', { class: 'ap-empty' }));
        return;
      }
      name.textContent = player.profile.display_name || player.profile.username;
      if (player.profile.display_name) {
        name.after(el('p', '@' + player.profile.username, { class: 'ap-note' }));
      }
      const tabs = el('div', null, { class: 'ap-section-nav', role: 'group', 'aria-label': 'Player statistics by game' });
      const statsArea = el('section', null, { class: 'ap-game-progress' });
      body.append(tabs, statsArea);
      const controls = new Map();
      function selectStats(entry) {
        for (const [id, control] of controls) control.setAttribute('aria-pressed', String(id === entry.id));
        statsArea.replaceChildren(el('h4', entry.title));
        renderStatistics(statsArea, player.stats.filter((stat) => stat.game_id === entry.id && stat.verified), defs);
      }
      const entries = window.Arcade.getGames();
      for (const entry of entries) controls.set(entry.id, button(entry.title, () => selectStats(entry), tabs));
      selectStats(entries.find((entry) => entry.id === game) || entries[0]);
    });
  }
  async function load() {
    closePlayer();
    const seq = ++request;
    const definition = statisticDefinition(defs, game, stat.value);
    const isCutupScore = game === 'cutup' && (densities.includes(definition.stat) || definition.stat === 'score');
    title.textContent = isCutupScore ? 'Best completed-run score' : statisticLabel(definition);
    out.replaceChildren(el('p', 'Loading rankings…', { class: 'ap-loading', role: 'status' }));
    let data;
    try {
      data = await rpc('arcade_leaderboard', {
        p_game: game, p_stat: stat.value, p_period: period.value, p_page: page,
      });
    } catch (error) {
      if (seq !== request || !out.isConnected) return;
      out.replaceChildren(el('p', error.message, { class: 'ap-empty', role: 'status' }));
      button('Try Again', load, out);
      return;
    }
    if (seq !== request || !out.isConnected) return;
    out.replaceChildren();
    if (!data.enabled) {
      out.append(el('p', 'This leaderboard is currently closed.', { class: 'ap-empty' }));
      return;
    }
    const overview = el('div', null, { class: 'ap-ranking-overview' });
    overview.append(el('strong', data.own ? `Your rank: #${data.own.rank}` : 'Unranked'),
      el('span', `${format(data.total)} ${data.total === 1 ? 'player' : 'players'}`));
    const myProfile = button('View my profile', () => showPlayer({
      ...data.own, user_id: user.id, username: profile.username,
    }, myProfile), overview);
    out.append(overview);
    if (data.total === 0) {
      out.append(el('p', 'No qualifying scores for this period yet.', { class: 'ap-empty' }));
    } else {
      table(out, ['Rank', 'Player', isCutupScore ? 'Score' : 'Result'], data.rows.map((row) => {
        const control = el('button', row.username, { type: 'button' });
        control.onclick = () => showPlayer(row, control);
        return [row.rank, control, formatStatistic(definition, row.value)];
      }));
      if (page > 0 || (page + 1) * 25 < data.total) {
        const pages = el('div', null, { class: 'ap-actions' });
        if (page > 0) button('Previous', () => { page--; return load(); }, pages);
        if ((page + 1) * 25 < data.total) button('Next', () => { page++; return load(); }, pages);
        out.append(pages);
      }
    }
    out.append(rankingRules(definition));
  }
  stat.onchange = resetPage;
  period.onchange = resetPage;
  await selectGame(gameButtons.keys().next().value);
}
client.auth.onAuthStateChange((event, session) => {
  if (event === 'INITIAL_SESSION') return;
  if (event === 'SIGNED_IN' && user?.id === session?.user.id) return;
  if (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') return;
  if (event === 'PASSWORD_RECOVERY') recovery = true;
  setTimeout(() => refresh(), 0);
});
window.addEventListener('online', () => refresh());
await refresh();
