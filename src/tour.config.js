/* Built-in default tour config. A page overrides it wholesale with page.tour
   (no deep-merge). The shape and the authoring contract are documented in
   docs/tour.md; tourLintConfig (core/tour-model.js) is the source of truth
   for what validates. Selectors here name the viewer's stable controls;
   tests/tour-config.test.js guards the pairing with their renderers.

   Portable by design: the viewer selects suitable sections/views and omits
   unavailable lessons before numbering this walkthrough. This shipped copy
   never names page-specific widgets — a page-authored config may (docs/tour.md). */

var TOUR_DEFAULT_CONFIG = {
  version: 1,
  personas: ['ux', 'eng', 'both'],
  steps: [
    {
      id: 'welcome',
      kind: 'chooser',
      copy: {
        eyebrow: 'WELCOME · FIRST VISIT',
        heading: 'First time in a Flowview diagram?',
        body: 'Pick a walkthrough. You can try the highlighted controls as you go.',
        choices: [
          {persona: 'ux', label: 'The user experience', sub: 'Reading views, story steps, and live panels.'},
          {persona: 'eng', label: 'The engineering', sub: 'Calls, branching paths, source links, and room to explore.'},
          {persona: 'both', label: 'Show me both', sub: 'The full walkthrough, at your pace.'}
        ],
        note: 'This walkthrough covers the controls available on this page. Replay anytime from TOUR.'
      }
    },
    {
      id: 'views',
      target: {selector: '.reader-navigation[data-reader-multiple-views="true"] .reader-top > button, .tab-view-choices:has(button + button)', within: 'page'},
      secondary: [{target: {selector: '.reader-tree-views:has([aria-current="page"])', within: 'page'}}],
      copy: {
        heading: 'Choose a View',
        body: 'Open Contents to choose a Tab, section and View. Each View renders one section in Standard or full Explore, where you can pan and zoom the graph. Use ‹ › to move through the document’s section Views, or choose a page in Contents.'
      }
    },
    {
      /* #1491: every walkthrough (no personas); only points at the Show row, never switches
         the view. Left out where the section draws no Show row (no steps, detail previews). */
      id: 'show-views',
      target: {selector: '.section-show-group', within: 'section'},
      copy: {
        heading: 'Diagram, Sequence or Steps',
        body: 'Show picks how this section is drawn. Diagram draws the system and its calls. Sequence draws each path as a sequence diagram, with Zoom and Show detail text. Steps lists every step as text.'
      }
    },
    {
      id: 'mode-ambient',
      personas: ['eng', 'both'],
      target: {selector: '.mtoggle', within: 'section'},
      diagramState: {mode: 'ambient', diagramVisible: true},
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'The big picture',
        body: 'Ambient shows the calls together, with activity looping across the diagram.',
        reducedMotionBody: 'Ambient shows the calls together. Animation stays off with reduced motion.'
      }
    },
    {
      id: 'mode-step',
      personas: ['eng', 'both'],
      target: {selector: '.step-transport', within: 'section'},
      diagramState: {mode: 'step'},
      demo: {advance: 2, intervalMs: 1600},
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'One call at a time',
        body: 'Step follows the sequence one call at a time. Watch this example, replay it, or use ‹ › to move by hand.',
        reducedMotionBody: 'Step follows the sequence one call at a time. Choose Try the controls, then use the ‹ › buttons to move by hand. Automatic playback is off.'
      },
      secondary: [
        {
          target: {selector: '.presentbtn', within: 'page'},
          note: 'Present goes full screen for a room.'
        }
      ]
    },
    {
      id: 'controls',
      personas: ['ux'],
      target: {selector: '.step-transport', within: 'section'},
      diagramState: {mode: 'step'},
      copy: {
        heading: 'Play the story',
        body: '▶ plays the flow one step every 3 seconds; ‹ › move by hand.',
        reducedMotionBody: 'Use the ‹ › buttons to walk through the story at your own pace. Choose Try the controls to reach them with the keyboard. Automatic playback is off.'
      },
      secondary: [
        {
          target: {selector: '.presentbtn', within: 'page'},
          note: 'Present goes full screen for a room.'
        }
      ]
    },
    {
      id: 'branching-split',
      /* the engine draws paths as a packed timeline when they share and
         rejoin, or as a plain path matrix when they never rejoin — the
         split is real on both, so the authored target names both */
      target: {selector: '.path-timeline, .path-matrix', within: 'section'},
      /* '@fork' is the entry condition AND the demo's start: the step only
         shows when the first two paths share an opening, and walks from
         the fork into the branch (disjoint paths warn and skip) */
      diagramState: {mode: 'step', path: '@alt', step: '@fork'},
      demo: {advance: 3, intervalMs: 1600},
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'Flows can split',
        body: 'Each row is one scenario — its label names the path. Watch the walk leave the shared steps and take a different branch. Choose any chip to jump.',
        reducedMotionBody: 'Each row is one scenario — its label names the path. Use the ‹ › buttons to leave the shared steps and follow this branch, or choose a chip to jump.'
      }
    },
    {
      id: 'branching-rejoin',
      target: {selector: '.path-timeline', within: 'section'},
      diagramState: {mode: 'step', path: '@alt', step: '@rejoin'},
      demo: {advance: 2, intervalMs: 1600},
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'And they come back together',
        body: 'These paths meet again at shared steps. Watch this branch return to the common sequence.',
        reducedMotionBody: 'These paths meet again at shared steps. Use the ‹ › buttons to follow this branch back into the common sequence.'
      }
    },
    {
      id: 'links',
      diagramState: {diagramVisible: true},
      personas: ['eng', 'both'],
      demo: {click: {selector: '.nrefs-trigger', within: 'section'}},
      target: {selector: '.node-link-menu', within: 'section'},
      secondary: [
        {target: {selector: '.nrefs-trigger', within: 'section'}}
      ],
      copy: {
        heading: 'Nodes link to the real system',
        body: 'The tour just opened this node’s ⋯ menu — every node with links has one: its Backstage entry, API definition, code references and tickets, where available. Every ↗ jumps to the source.'
      }
    },
    {
      id: 'drill',
      diagramState: {diagramVisible: true},
      personas: ['eng', 'both'],
      demo: {click: {selector: '.detail-trigger', within: 'section'}},
      target: {selector: '.doc-sec[data-dv-detail-preview] .board', within: 'page'},
      secondary: [
        {target: {selector: '.doc-sec[data-dv-detail-preview] .detail-breadcrumb', within: 'page'}}
      ],
      copy: {
        heading: 'Zoom into a part of the system',
        body: 'The tour just pressed \u229e on a node: that part of the system opens as its own flow, with its own steps and paths. The breadcrumb takes you back.'
      }
    },
    {
      id: 'panels',
      personas: ['ux', 'both'],
      target: {selector: '.pwidget[data-dv-panel]', within: 'section'},
      diagramState: {mode: 'step'},
      demo: {advance: 3, intervalMs: 1800},
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'The panels tell the story',
        body: 'The panels show what this moment means: a screen, a device state, or another part of the story. Watch for changes as the steps advance.',
        reducedMotionBody: 'The panels show what this moment means: a screen, a device state, or another part of the story. Use the ‹ › buttons and look for changes between steps.'
      }
    },
    {
      id: 'explore-panels',
      personas: ['eng', 'both'],
      diagramState: {presentation: 'explore', mode: 'step'},
      /* The menu is a fallback only when the reader has hidden every
         panel. A plain selector union would pick it first in DOM order. */
      target: {selector: '.explore-window:not([hidden]), .viewport-explore:not(:has(.explore-window:not([hidden]))) .explore-panel-menu', within: 'section'},
      secondary: [
        {target: {selector: '.explore-player', within: 'section'}, note: 'Step controls follow the View default, usually Floating, pinned to the viewport. Panels → Step controls → On canvas makes them move and zoom with the graph.'}
      ],
      reveal: [{selector: '.board', within: 'section'}],
      copy: {
        heading: 'Make room to explore',
        body: 'In Explore, panels float above the graph. Move one by its header, resize its corner, or hide it with ×. Try the controls lets you use the header and resize handle with arrow keys. The next lesson shows how to bring hidden panels back.'
      }
    },
    {
      id: 'explore-recovery',
      personas: ['eng', 'both'],
      diagramState: {presentation: 'explore', mode: 'step'},
      target: {selector: '.explore-navigation .explore-panel-choices', within: 'page'},
      secondary: [
        {target: {selector: '.explore-navigation .explore-stack', within: 'page'}, note: 'Stack at edge keeps available panels full size, adding columns to the left.'}
      ],
      copy: {
        heading: 'Bring a panel back',
        body: 'Panels lists what this view can show. Tick an available panel to bring it back, or use Stack at edge to tidy up. Panels unavailable in this view or step are explained here. These changes affect your reading space; they do not edit the diagram.'
      }
    },
    {
      id: 'expand',
      target: {selector: '.explore-navigation [aria-label="Expand diagram view"], .explore-navigation [aria-label="Exit expanded diagram view"]', within: 'page'},
      copy: {
        heading: 'Give this section more room',
        body: 'Expand enlarges this section, using fullscreen when available. Your selected step stays put. Exit expanded view brings you back to the page.'
      }
    },
    {
      id: 'finish-ux',
      personas: ['ux'],
      kind: 'done',
      copy: {
        heading: 'Now try it',
        body: 'Choose a numbered step, then use ▶ or the ‹ › buttons to follow the story. Replay this tour anytime from the TOUR button.',
        reducedMotionBody: 'Choose a numbered step, then use the ‹ › buttons to follow the story. Automatic playback stays off. Replay this tour anytime from the TOUR button.'
      }
    },
    {
      id: 'finish-eng',
      personas: ['eng', 'both'],
      kind: 'done',
      copy: {
        heading: 'Now try it',
        body: 'Choose a numbered step and follow the calls with ▶ or ‹ ›. A node’s ⋯ menu, where available, connects the diagram to its sources. Replay this tour anytime from the TOUR button.',
        reducedMotionBody: 'Choose a numbered step and follow the calls with the ‹ › buttons. A node’s ⋯ menu, where available, connects the diagram to its sources. Replay this tour anytime from the TOUR button.'
      }
    }
  ]
};
