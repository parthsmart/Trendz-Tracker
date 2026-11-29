/**
 * Trendz Tracker - friendly leaderboard bands in the browser (js/friendlyBands.js)
 *
 * Re-exports shared/leaderboardBands.js and connects it to the owner's feature switch
 * `friendly_bands_young_levels` (js/featureFlags.js). 'everyone' (default) shows bands
 * to KA students; 'off' or 'owner_only' gives them exact ranks again. Staff always see
 * exact ranks either way.
 *
 * bandViewer() is the signed-in profile for widgets that are not handed one: requireAuth()
 * records it with setBandViewer(); the session profile cache is the fallback.
 */

import { isFeatureVisible } from './featureFlags.js';
import { readProfileCache } from './profileCache.js';
import { FRIENDLY_BANDS_FLAG, setFriendlyBandsSwitch } from '../shared/leaderboardBands.js';

export * from '../shared/leaderboardBands.js';

setFriendlyBandsSwitch((viewer) => {
  // A student counts as the audience: the switch's 'owner_only' preview must not
  // take bands away from the owner's own view (staff never get bands anyway).
  return isFeatureVisible(FRIENDLY_BANDS_FLAG, viewer || { role: 'student' });
});

let viewer = null;

export function setBandViewer(profile) {
  viewer = profile && typeof profile === 'object' ? profile : null;
}

export function bandViewer() {
  return viewer || readProfileCache() || null;
}
