// ─────────────────────────────────────────────
//  ENTRY POINT
//  Imports all modules to trigger their setup
// ─────────────────────────────────────────────

// Shared state & setup (imported first so everything is initialized)
import './shared.js';

// Utility functions (imported for side-effect of defining exports)
import './helpers.js';
import './gestures.js';
import './skeleton.js';

// UI helpers
import './ui.js';

// Object + interaction system
import './interaction.js';

// MediaPipe results handler
import './onresults.js';

// Input handlers
import './mouse.js';
import './mediapipe.js';

// Animation loop (starts automatically)
import './animate.js';
