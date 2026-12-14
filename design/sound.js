const PaperSound = (() => {
  let context, output, noise;
  let enabled = true;
  let last = 0;

  function unlock() {
    if (!enabled || !window.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      output = context.createGain();
      output.gain.value = .48;
      output.connect(context.destination);
      noise = context.createBuffer(1, context.sampleRate * .33, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
    }
    if (context.state === "suspended") context.resume().catch(() => {});
  }

  function pulse(time, duration, frequency, level, tone = false) {
    const source = tone ? context.createOscillator() : context.createBufferSource();
    const envelope = context.createGain();
    if (tone) {
      source.frequency.setValueAtTime(frequency, time);
      source.frequency.exponentialRampToValueAtTime(frequency * (frequency > 500 ? .96 : .44), time + duration);
      source.connect(envelope);
    } else {
      source.buffer = noise;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = frequency;
      filter.Q.value = .78;
      source.connect(filter).connect(envelope);
    }
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(level, time + .003);
    envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
    envelope.connect(output);
    source.start(time);
    source.stop(time + duration);
    source.onended = () => envelope.disconnect();
  }

  function play(name) {
    if (!enabled || !context || context.state !== "running") return;
    const now = context.currentTime;
    if (name === "bell") {
      pulse(now, .48, 1244, .28, true);
      pulse(now, .24, 2490, .1, true);
      pulse(now + .085, .62, 1864, .18, true);
    } else if (name === "cut") {
      pulse(now, .11, 5800, .44);
      pulse(now + .047, .09, 3700, .53);
      for (const pitch of [1740, 2620, 4510]) pulse(now + .049, .14, pitch, .075, true);
    } else if (name === "slam") {
      pulse(now, .12, 1450, .68);
      pulse(now + .007, .15, 165, .47, true);
      pulse(now + .016, .11, 4400, .32);
    } else if (name === "riffle") {
      pulse(now, .052, 1000 + Math.random() * 3900, .29);
      pulse(now, .03, 320 + Math.random() * 170, .08, true);
    } else if (now - last > .027) {
      pulse(now, .13, 3300, .16);
      pulse(now + .018, .07, 1600, .13);
      last = now;
    }
  }

  function toggle() {
    enabled = !enabled;
    unlock();
    if (output) output.gain.value = enabled ? .48 : 0;
    if (enabled) play("bell");
    return enabled;
  }
  return { unlock, play, toggle };
})();
