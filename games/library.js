/* I keep game updates here, newest first, and website release notes in projects.html.
 * I use Feature, Update and Patch labels and include dates when known. */
Arcade.register({
  id: 'cruise',
  title: 'Cruise',
  icon: 'games/cruise/mark.svg',
  releaseDate: '2026-10-24',
  description:
    'Relax into winding backroads, rolling hills and forests. Collect car parts as you drive. No timer.',
  href: 'games/cruise/',
  info: {
    about: [
      'An endless, relaxed 3D drive through procedural countryside, with forests, open fields and changing elevation. There is no finish line or time pressure. Optional piston and brake-rotor pickups add a small collection challenge.',
      'Choose automatic cruising or manual acceleration, enable optional road assistance, and make the drive your own with four camera views, time of day and weather. Drive over pistons for 100 points and brake rotors for 150; the HUD tracks your parts and session score. Your longest drive is saved with your Arcade account.',
    ],
    controls:
      'A/D or arrow keys to steer. W/S or up/down to adjust speed. Choose held mouse, touch or optional calibrated tilt steering in Settings. Gas and Brake buttons are available in every camera and speed mode. Escape or Pause opens the menu.',
    updates: [{
      title: 'Christmas theme',
      date: '2026-12-14',
      items: ['Update — Drive past snowy hills and evergreens under warm streetlights in the Christmas theme.'],
    }, {
      title: 'Verified driving & progress',
      items: [
        'Feature — Account stats track verified distance, parts, collection score and completed drives.',
        'Feature — Compete for longest completed drive and unlock five driving and collection milestones.',
        'Feature — Eligible verified driving earns Arcade Points as you play.',
        'Patch — Checkpoints save in the background so the road keeps moving while a save is pending.',
        'Update — Grouped speed, steering, weather, audio and appearance settings.',
      ],
    }, {
      title: 'Controls & mobile polish',
      date: '2026-10-26',
      items: [
        'Update — Gas and Brake buttons stay available in every camera, on desktop and mobile, with automatic or manual speed.',
        'Update — Added a scenic-road logo and persistent Arcade and Pause buttons.',
        'Patch — Fixed the game page in place and suppressed text selection, copy menus and long-press callouts; settings menus still scroll.',
      ],
    }, {
      title: 'Driving & collection improvements',
      items: [
        'Feature — Collect pistons for 100 points and brake rotors for 150, with Parts and Score counters.',
        'Update — Added braking lights, saved Signature car colors, mph/miles and binary Digital Rain.',
        'Patch — Matched the compact site menu and raised mobile controls above browser toolbars.',
      ],
    }, {
      title: 'First release',
      date: '2026-10-24',
      items: [
        'Feature — Endless countryside, four cameras, weather, sound and graphics settings.',
        'Feature — Automatic or manual speed, road assistance, keyboard/mouse/touch/tilt steering and saved driving preferences and distance records.',
      ],
    }],
  },
});
Arcade.register({
  id: 'cutup',
  title: 'Cutup',
  icon: 'games/cutup/mark.svg',
  releaseDate: '2026-10-24',
  description: 'Find your line through four lanes, thread close passes and build your best combo.',
  href: 'games/cutup/',
  info: {
    about: [
      'An endless 3D highway game built around traffic weaving. Keep moving, find gaps between cars and earn bonuses for close passes. Consecutive near misses build a score multiplier.',
      'Traffic includes sedans, SUVs, vans and trucks, with adjustable density. A collision ends the run; restart to challenge your personal best, saved with your Arcade account.',
    ],
    controls:
      'A/D or arrow keys to steer. W/S or up/down to boost or brake. Mouse, touch and optional calibrated tilt steering share the same settings as Cruise. Escape or the pause button opens the menu.',
    updates: [{
      title: 'Christmas theme',
      date: '2026-12-14',
      items: ['Update — The Christmas theme adds snowy roadsides, evergreen trees and gold lane markings.'],
    }, {
      title: 'Verified runs & progress',
      items: [
        'Feature — Verified runs track passes, near misses, best scores, combos and survival time.',
        'Feature — Compare completed runs by traffic difficulty and unlock five driving milestones.',
        'Feature — Earn Arcade Points during eligible verified driving. Changing traffic difficulty keeps personal progress and excludes the run from the ranked boards.',
        'Patch — Checkpoints save in the background during gameplay.',
        'Update — Moved traffic density into Gameplay and grouped the remaining settings by purpose.',
      ],
    }, {
      title: 'Controls & mobile polish',
      date: '2026-10-26',
      items: [
        'Update — Added a car-and-lanes logo and persistent Arcade and Pause buttons.',
        'Patch — Kept the game page fixed and blocked text selection, copy menus and long-press callouts while retaining menu scrolling.',
      ],
    }, {
      title: 'Driving improvements',
      items: [
        'Update — Added braking lights and saved Signature car colors; speed uses mph and run distance uses miles.',
        'Update — Digital Rain uses falling 1s and 0s in the selected theme color.',
        'Patch — Matched the compact site pause menu and raised mobile hold controls above browser toolbars.',
      ],
    }, {
      title: 'First release',
      date: '2026-10-24',
      items: [
        'Feature — Four-lane traffic, close-pass combos, collisions and saved personal bests.',
        'Feature — Four cameras, adjustable traffic, weather, sound, graphics settings and keyboard/mouse/touch/tilt controls.',
      ],
    }],
  },
});

Arcade.register({
  id: 'ripagolf',
  title: 'RipaGolf',
  icon: 'games/ripagolf/mark.svg',
  releaseDate: '2026-10-24',
  description:
    'Swing. Predict. Survive. Read each golf hole, lock in a prediction and build your streak.',
  href: 'games/ripagolf/',
  info: {
    about: [
      'Endless seeded par 3, 4 and 5 holes with nine clubs, wind, slopes, sand, water and putting. Choose your performance prediction before each hole; a win extends the streak and a miss ends the run.',
      'Free virtual points only, with no money, purchases or prizes. Your statistics, milestone badges, settings and current run are saved with your Arcade account. Website themes transform the table and course accents without resetting play.',
    ],
    controls:
      'On mobile, swipe upward in the dedicated swing zone. On desktop, set Power and use Time swing / Space and strike at the center. A/D aim (Shift for precision), 1–9 select clubs, drag the course to adjust the view, and use the mouse wheel to zoom. Escape pauses.',
    updates: [{
      title: 'Christmas theme',
      date: '2026-12-14',
      items: ['Update — The Christmas theme adds frosty rough and a winter sky while keeping the fairway and green easy to see.'],
    }, {
      title: 'Verified predictions & progress',
      items: [
        'Update — Completed holes track correct predictions and streaks in your account.',
        'Feature — Compare your highest verified prediction run score on the leaderboard.',
        'Feature — Eligible verified holes earn Arcade Points based on play, prediction difficulty, strokes and correct-prediction streaks.',
        'Patch — Expired runs clear cleanly while keeping game settings.',
        'Update — Moved course guides into Gameplay and grouped swing, display, audio and theme settings.',
      ],
    }, {
      title: 'Shot controls & course views',
      date: '2026-10-26',
      items: [
        'Update — Mobile aim, power, spin, shape and flight fit without scrolling; selected options highlight immediately.',
        'Update — Added 0.1° aim steps, fine touch dragging and a brighter preview that turns smoothly with aim.',
        'Update — Main stays near the ball, Hole frames the full green and fringe, and Course shows the whole hole.',
        'Feature — Added green contours, downhill arrows, detailed surface textures and RG tee ornaments.',
        'Update — Reduced full-shot rollout on greens and added visible 8× fast-forward playback.',
        'Patch — Anchored Pause upper-right, centered Arcade text and blocked page movement and long-press callouts.',
      ],
    }, {
      title: 'Physics & swing overhaul',
      items: [
        'Feature — Added physical cup drops, swept ball entry, rim deflections, putting guides and shot summaries.',
        'Update — Unified terrain and collision heights, with rolling hills, depressed bunkers, wind/spin flight and surface-specific bounce and roll.',
        'Update — Added swipe trails and cancellation, clearer club distances, smoother desktop timing and a larger mobile swipe area over full-screen scenery.',
        'Patch — Raised mobile UI above browser toolbars and versioned startup files to prevent mixed cached modules.',
      ],
    }, {
      title: 'First release',
      date: '2026-10-24',
      items: [
        'Feature — Seeded par 3/4/5 courses, nine clubs, mobile swipe swings and desktop timing controls.',
        'Feature — Prediction chips, virtual-point streak rewards, statistics, milestone badges and saved-run resume.',
        'Update — Integrated website themes, sound, graphics settings and saved preferences.',
      ],
    }],
  },
});
Arcade.register({
  id: 'frostline',
  title: 'Frostline',
  icon: 'games/frostline/icon.svg',
  releaseDate: '2026-12-14',
  description: 'Chase the clock or link spins, flips and grabs down the five faces of Northstar.',
  href: 'games/frostline/',
  info: {
    about: [
      'Time Trial — Pass between all five gate posts before time runs out. Spare seconds carry forward. Carve a direct line or land a clean trick for a burst of speed. The fastest complete run wins.',
      'Trick Attack — Pick the orange kickers for big air, the blue jumps for linked tricks or fresh snow for a fast line. Land within seven seconds of the last trick to build a multiplier. Vary your moves, ride switch and release grabs before touchdown. Crashes break the chain. Only banked scores at the finish count for ranking.',
      'Both events use the same Northstar course. Ties share a rank.',
      'Earn Arcade Points for verified play. In Time Trial, carve back and forth as you clear gates. In Trick Attack, vary your spins and flips and land cleanly off ramps or in combinations. Your trick score is separate from your Arcade Points.',
    ],
    controls:
      'Touch or mouse — Drag and hold to carve, return to center to straighten or flick sideways and release to switch feet. Hold Speed to tuck. Tap Jump or hold and release at the lip. In the air, press that same button again to Grab. Swipe sideways for a 180, up for a frontflip, down for a backflip or diagonally for both. Repeat for extra rotations. Keyboard — A/D or ←/→ steer, Q switches stance, Shift tucks and Space jumps or grabs. Tap WASD or arrows in the air to rotate. Escape or Pause opens the menu.',
    updates: [{
      title: 'Arcade Point rewards',
      items: ['Update — Eligible runs in Time Trial and Trick Attack now earn Arcade Points.'],
    }, {
      title: 'Northstar Mountain',
      date: '2026-12-14',
      items: [
        'Feature — Race five gates in Time Trial or chain tricks in Trick Attack.',
        'Feature — Two-button riding, adjustable gestures, custom gear and four mountain themes.',
        'Feature — Account saves, replay-verified personal bests, seven achievements and separate event boards.',
      ],
    }],
  },
});
