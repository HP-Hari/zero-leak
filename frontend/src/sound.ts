/**
 * Synthesised sonar-style alert chime (Web Audio API, no audio files).
 * The AudioContext is only created after the user unmutes, because browsers block autoplay.
 */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

function ping(ac: AudioContext, out: AudioNode, at: number, freq: number, dur: number, peak: number) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.94, at + dur); // slight downward glide, sonar-like
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

export function playBurstChime() {
  if (!ctx || ctx.state !== 'running') return;
  const ac = ctx;
  const t = ac.currentTime + 0.02;
  // master → destination, plus a feedback echo for the "sonar return"
  const master = ac.createGain();
  master.gain.value = 0.9;
  const delay = ac.createDelay(1);
  delay.delayTime.value = 0.32;
  const feedback = ac.createGain();
  feedback.gain.value = 0.32;
  master.connect(ac.destination);
  master.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(ac.destination);

  ping(ac, master, t, 1318, 0.9, 0.16); // E6
  ping(ac, master, t + 0.18, 988, 1.1, 0.12); // B5
  ping(ac, master, t + 0.95, 1318, 0.7, 0.07); // faint second sweep
  setTimeout(() => {
    master.disconnect();
    delay.disconnect();
    feedback.disconnect();
  }, 4000);
}
