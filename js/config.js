// Everything you are likely to tweak lives in this file.
export const CONFIG = {
  siteName: 'The Long Train',
  crewName: 'the crew', // what you call your people, used in share text: "I picked up 40/180 of the crew…"
  hostHandle: 'mnotpedo', // your X handle, without @
  joinUrl: '', // optional: link to the X post people reply to. Empty = "DM me" button instead.

  // Shown in the "How to board" sheet. Plain text.
  boardSteps: [
    'Follow @mnotpedo on X.',
    'Your profile picture and name become a carriage in the next daily update.',
    'Then come back, type your @ and play as yourself.',
  ],
  leaveText:
    'Don’t want to be on it? DM @mnotpedo “leave” and you are removed in the next daily update, no questions asked.',

  membersUrl: 'data/members.csv', // .csv or .json
  avatarDir: 'avatars', // optional: your own copies as <handle>.jpg
  // When a row has no working picture link, fetch the X picture by handle from this free service.
  // Set to '' to turn it off (then people without a picture show initials).
  avatarLookup: 'https://unavatar.io/x/{handle}?fallback=false',
  newMemberDays: 3, // carriages younger than this get a NEW flag

  physics: {
    gravity: 1500, // px/s²
    cruise: 430, // engine target speed px/s
    engine: 2.4, // how hard the engine pulls toward cruise speed
    drag: 0.9, // slows the train back down above cruise speed
    minSpeed: 70,
    maxSpeed: 950,
    boost: 220,
    jump: 640, // jump kick (px/s) along the rail's up direction
    jumpHold: 0.32, // seconds a held jump keeps floating
    jumpFloat: 0.5, // gravity multiplier while holding on the way up
    speedUp: 260, // cruise speed gained over the first ~3 km of a run
    carSpacing: 48,
    locoLength: 78,
    locoMass: 6, // in carriages
    landAngle: 80, // max degrees between velocity and rail for a clean landing
    landLoss: 0.88,
    ejectAccel: 99999, // sideways force that pops a passenger out; off in the jump game
    pxPerMeter: 40,
  },

  ink: { max: 2400, regen: 220 }, // px of track; regen per second while not drawing

  score: { perMeter: 1, pickup: 100, like: 25, airPerSec: 60 },
};
