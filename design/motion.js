const Motion = (() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const active = new Set();
  const effects = new Set();
  const axes = ["x", "y", "angle", "size", "flip", "lift", "alpha"];
  let frame = 0;
  let lastTime = 0;
  let route = [];

  function wake() {
    if (!frame) {
      lastTime = performance.now();
      frame = requestAnimationFrame(step);
    }
  }

  function paint(card) {
    const { x, y, angle, size, flip, lift, alpha } = card.pose;
    const style = card.element.style;
    style.transform = `translate3d(${x - 60}px,${y - 86}px,0) rotate(${angle}deg) scale(${Math.max(.01, size) / 120})`;
    card.face.style.transform = `rotateY(${flip}deg)`;
    card.back.style.transform = `rotateY(${flip - 180}deg)`;
    const height = Math.max(0, lift);
    const contact = `1.4px ${2 + height * .1}px ${1.8 + height * .14}px rgb(16 24 38 / ${.36 / (1 + height / 20)})`;
    const ambient = `${3 + height * .36}px ${6 + height * .58}px ${7 + height * .51}px rgb(16 24 38 / ${.22 / (1 + height / 65)})`;
    style.boxShadow = `${contact}, ${ambient}`;
    style.opacity = Math.min(1, Math.max(0, alpha));
    style.visibility = alpha < .001 ? "hidden" : "visible";
  }

  function init(card, pose) {
    card.element = PaperCards.create(card);
    card.face = card.element.querySelector(".face");
    card.back = card.element.querySelector(".back");
    card.pose = { ...pose };
    card.velocity = Object.fromEntries(axes.map(axis => [axis, 0]));
    card.target = pose;
    paint(card);
  }

  function aim(card, target) {
    card.path = null;
    card.target = target;
    active.add(card);
    wake();
  }

  function fly(card, target, duration, delay, arc, peak, mode = "arc", via = null) {
    aim(card, target);
    if (reduced.matches) return;
    card.path = { from: { ...card.pose }, start: performance.now() + delay, duration, arc, peak, mode, via };
  }

  function sample(card, now) {
    const { from, start, duration, arc, peak, mode, via } = card.path;
    if (now < start) return;
    const time = Math.min(1, (now - start) / duration);
    const slam = mode === "slam";
    const progress = slam ? time ** 1.6 : time * time * (3 - 2 * time);
    const bow = 4 * progress * (1 - progress);
    for (const axis of axes) {
      const offset = card.target[axis] - from[axis];
      const amount = axis === "flip" ? Math.max(0, Math.min(1, (time - .21) / .59)) : progress;
      card.pose[axis] = from[axis] + offset * amount;
      card.velocity[axis] = 0;
    }
    card.pose.y -= bow * arc;
    card.pose.lift += bow * peak;
    card.pose.size += bow * peak * .64;
    if (via) card.pose.x += bow * (via.x - (card.target.x + from.x) / 2);
    if (time >= 1) {
      card.path = null;
      if (slam) {
        card.velocity.y = 370;
        card.velocity.size = -170;
      }
    }
  }

  function spring(card, elapsed) {
    let error = 0;
    const rounds = Math.ceil(elapsed / .008) || 1;
    const delta = elapsed / rounds;
    for (const axis of axes) {
      let value = card.pose[axis];
      let velocity = card.velocity[axis];
      const target = card.target[axis];
      for (let tick = 0; tick < rounds; tick++) {
        velocity += ((target - value) * 580 - velocity * 36) * delta;
        value += velocity * delta;
      }
      card.pose[axis] = value;
      card.velocity[axis] = velocity;
      error = Math.max(error, Math.abs(value - target), Math.abs(velocity) / 22);
    }
    if (error < .035 || reduced.matches) {
      Object.assign(card.pose, card.target);
      for (const axis of axes) card.velocity[axis] = 0;
      active.delete(card);
    }
  }

  function step(now) {
    const elapsed = Math.min(.048, Math.max(0, now - lastTime) / 1000);
    lastTime = now;
    while (route.length && route[0].at <= now) route.shift().run();
    for (const card of active) {
      if (card.path) sample(card, now);
      else spring(card, elapsed);
      paint(card);
    }
    for (const effect of effects) {
      const progress = Math.min(1, Math.max(0, (now - effect.start) / effect.duration));
      effect.render(progress);
      if (progress === 1) {
        effect.finished = true;
        effects.delete(effect);
        effect.cleanup();
      }
    }
    frame = active.size || effects.size || route.length ? requestAnimationFrame(step) : 0;
  }

  function after(milliseconds, run) {
    route.push({ at: performance.now() + (reduced.matches ? 0 : milliseconds), run });
    route.sort((first, second) => first.at - second.at);
    wake();
  }

  function effect(duration, render, cleanup = () => {}) {
    const item = { start: performance.now(), duration: reduced.matches ? 1 : duration, render, cleanup, finished: false };
    effects.add(item);
    wake();
    return () => {
      if (item.finished) return;
      item.finished = true;
      effects.delete(item);
      item.cleanup();
    };
  }

  function interrupt() {
    route = [];
    for (const card of active) card.path = null;
    for (const item of [...effects]) {
      if (item.finished) continue;
      item.finished = true;
      effects.delete(item);
      item.cleanup();
    }
  }

  return { init, aim, fly, after, effect, interrupt, get busy() { return Boolean(frame); } };
})();
