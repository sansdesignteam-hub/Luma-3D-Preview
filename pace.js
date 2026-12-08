// D-024 revision: when the device is really too slow, and when it has recovered.
// Only the time between drawn frames counts. Many screens are held at 30 frames a second (a phone or laptop
// saving its battery): 33 ms a frame, every frame. That is a limit of the screen, not a slow device, so
// nothing is given up below 40 ms.
//   coarse  views with a carton are drawn with one pixel per screen pixel instead of twice as fine (D-023)
//   calm    the liquid only finds its level, without swinging (D-024)
// Neither is for good. Between "slow" (over 40 ms) and "well" (under 36 ms) nothing changes, and every
// relapse makes the next way back longer, so the page never goes to and fro.
const N = 45;                    // frames looked at
const SLOW = 40;                 // ms, middle frame of N
const WELL = 36;
const RETRY = 10000;             // ms until the fine picture is tried again; four times longer after every relapse
const LONGEST = 8;               // most groups of N good frames asked for before the liquid swings again

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

export class Pace {
  constructor() {
    this.times = [];
    this.coarse = false;
    this.calm = false;
    this.drops = 0;                // how often the fine picture was given up
    this.calmed = 0;               // how often the swing was given up
    this.good = 0;                 // groups of good frames since then
    this.retryAt = 0;
  }

  // A frame drawn `ms` after the one before it. `finer`: drawn finer than the screen; `flowing`: the liquid moved.
  // Returns true if `coarse` has changed.
  frame(ms, now, { finer, flowing }) {
    this.times.push(ms);
    if (this.times.length < N) return false;
    const mid = middle(this.times);
    if (mid > SLOW) {
      this.good = 0;
      if (finer) { this.coarse = true; this.retryAt = now + RETRY * 4 ** this.drops++; this.times = []; return true; }
      if (flowing && !this.calm) { this.calm = true; this.calmed++; this.times = []; return false; }
    } else if (this.calm && mid < WELL) {
      this.times = [];
      if (++this.good >= Math.min(2 ** (this.calmed - 1), LONGEST)) { this.calm = false; this.good = 0; }
      return false;
    }
    this.times.shift();
    return false;
  }

  // Nothing moves. Returns true when the picture should be drawn fine again.
  rest(now) {
    if (!this.coarse || now < this.retryAt) return false;
    this.coarse = false;
    this.times = [];
    return true;
  }
}
