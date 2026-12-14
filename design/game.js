(() => {
  "use strict";
  const find = selector => document.querySelector(selector);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const app = find("#app");
  const table = find("#table");
  const drawButton = find("#deck");
  const status = find("#status");
  const cutButton = find(".action-cut");
  const scissors = find(".scissors");
  const { pack } = PaperCards;
  const byId = new Map(pack.map(card => [card.id, card]));
  const sorted = cards => cards.slice().sort((first, second) =>
    second.value - first.value || pack.indexOf(first) - pack.indexOf(second));
  const pad = value => String(value).padStart(2, "0");
  const CHARACTER_ART_MANIFEST = Object.freeze([
    ["s-k-david", "♠K", "大卫", "David", "黑桃国王略向左看，蓝黑王袍前置一架竖琴，另一手执黑桃权杖。"],
    ["h-k-charles", "♥K", "查理", "Charles", "红桃国王右手竖持长剑，白须垂在红蓝相间的礼袍上。"],
    ["caesar", "♦K", "凯撒", "César", "四位国王中，只有凯撒以侧面示人。菱形权杖与腰间的贝壳徽相呼应。", "caesar"],
    ["c-k-alexandre", "♣K", "亚历山大", "Alexandre", "梅花国王手执权杖，盾牌立在脚边，肩前的狮头是辨认他的线索。"],
    ["s-q-pallas", "♠Q", "帕拉斯", "Pallas", "黑桃王后以左侧脸入画，手举郁金香，披风前悬着贝壳纹圆盾。"],
    ["h-q-judith", "♥Q", "朱迪斯", "Judith", "红桃王后微微向左，在薄荷色头纱旁举起一朵红玫瑰。"],
    ["d-q-rachel", "♦Q", "拉结", "Rachel", "方块王后左手持玫瑰，腕下垂着绣有三色堇的香囊。"],
    ["c-q-argine", "♣Q", "阿金尼", "Argine", "四位王后中唯一不持花的一位。她右手叉腰，左手展开折扇。"],
    ["s-j-ogier", "♠J", "奥吉尔", "Ogier", "黑桃侍从戴红色羽帽，长戟立在身旁，一只猎犬守在脚边。"],
    ["la-hire", "♥J", "拉海尔", "La Hire", "红桃侍从略向左颔首。蓝帽上的红羽与胸甲正中的红心彼此呼应。", "lahire"],
    ["d-j-hector", "♦J", "赫克托", "Hector", "四位侍从中，只有赫克托露出右侧脸。菱格战袍点明了他的花色。"],
    ["c-j-lancelot", "♣J", "兰斯洛特", "Lancelot", "梅花侍从蓝帽白羽，右手护住椭圆纹章盾，左手持长戟。"],
    ["joker-red", "大王", "红王", "Le Vagabond", "本作的漫游弄臣。三叉帽与手杖各系响铃，红白拼布衬着层叠的拉夫领。"],
    ["joker-black", "小王", "黑王", "Le Bouffon", "本作的宫廷弄臣。双角帽与弯鞋成对，菱格戏服旁是一柄星纹戏法权杖。"]
  ].map(([id, rank, name, latin, description, skill]) => Object.freeze({
    id, rank, name, latin, description, skill, src: `assets/characters/${id}.svg`,
    warm: /^[♥♦]|^大王/.test(rank), status: skill ? "可出战" : "敬请期待 · 牌桌登场"
  })));
  const playable = new Map(CHARACTER_ART_MANIFEST.filter(art => art.skill).map(art => [art.skill, art]));
  const opponents = CHARACTER_ART_MANIFEST.filter(art => !art.skill);
  const album = find("#album");
  const grid = find(".album-grid");
  const detail = find(".album-detail");
  let pageIndex = 0;
  let lastOpponentIds = [];
  const selected = new Set();
  let threshold = 13;
  let count = 0;
  let charges = 2;
  let quota = 4;
  let cutting = false;
  let cuts = 0;
  let double = false;
  let hovered = null;
  let drag = null;
  let mode = "ready";
  let roundNumber = 0;
  let desk;
  let zones;
  let nextSeat = "right";
  let messageEnd;
  let cancelIcon;
  let screen = "select";
  let hero = "lahire";
  let landlord = null;
  let highestBid = 0;
  let highestBidder = null;
  let bidTurn = 0;
  let bidValues = { player: null, left: null, right: null };
  let noBidRounds = 0;
  let multiplier = 1;
  let bombCount = 0;
  const scores = { player: 1000, left: 1000, right: 1000 };

  function pose(x, y, size, angle = 0, flip = 0, lift = 0, alpha = 1) {
    return { x, y, size, angle, flip, lift, alpha };
  }

  function measure() {
    const width = app.clientWidth;
    const height = app.clientHeight;
    const mobile = matchMedia("(max-width: 700px) and (orientation: portrait)").matches;
    const mat = table.getBoundingClientRect();
    const center = mat.x + mat.width / 2;
    const clip = drawButton.getBoundingClientRect();
    const deck = pose(clip.left + clip.width / 2, clip.y + clip.height * .42, clip.height * .51, 0, 180, 3);
    const middle = pose(center, mat.y + mat.height * .49, Math.min(mat.height * .302, mat.width * .156), 0, 0, 6);
    const stack = pose(center, mat.y + mat.height * .5, middle.size * .91, 0, 180, 3);
    const handStart = mobile ? 12 : find(".player").getBoundingClientRect().right + 36;
    const handEnd = mobile ? width - 12 : find(".action-rail").getBoundingClientRect().left - 44;
    const seats = {};
    for (const side of ["left", "right"]) {
      const box = find(`#${side}-stack`).getBoundingClientRect();
      seats[side] = pose(box.left + box.width / 2, box.top + box.height * .36, box.width * .31, 0, 180);
    }
    desk = { width, height, mobile, mat, center, deck, middle, stack, seats, handStart, handEnd };
  }

  function target(card, zone, index, length) {
    const { width, height, mat, deck, middle, stack, seats, mobile, handStart, handEnd } = desk;
    const offset = index - (length - 1) / 2;
    const unit = length > 1 ? offset / ((length - 1) / 2) : 0;
    if (zone === "hand") {
      const rows = mobile && length > 10;
      const columns = rows ? Math.ceil(length / 2) : length;
      const row = Math.floor(index / columns);
      const position = index % columns - (columns - 1) / 2;
      const arc = position / Math.max(4, (columns - 1) / 2);
      const size = mobile ? Math.min(height * .085, width * .17) : Math.min(height * .139, width * .087);
      const spread = handEnd - handStart - size;
      const step = Math.min(size * .76, spread / Math.max(1, columns - 1));
      const focus = hovered === card && !drag;
      const raised = selected.has(card);
      const lift = raised ? size * (mobile ? .2 : .275) : focus ? size * .115 : 0;
      const x = (handStart + handEnd) / 2 + position * step;
      const y = height * (mobile ? (rows ? .66 + row * .12 : .72) : .83);
      return pose(x, y + size * (mobile ? .06 : .138) * arc * arc - lift,
        size, arc * (mobile ? 4 : 7) + (focus ? -1.5 : 0), 0, 5 + lift * .65);
    }
    if (zone === "played") {
      if (screen === "result") return { ...middle, alpha: 0, lift: 0 };
      const size = middle.size * (length > 9 ? .83 : 1);
      const step = Math.min(size * 1.075, (mat.width * (mobile ? .75 : .61) - size) / Math.max(1, length - 1));
      const spread = length < 5 ? 6 : 4;
      return pose(middle.x + offset * step, middle.y + Math.abs(unit) * size * .057,
        size, unit * spread - 1.35, 0, 6);
    }
    if (zone === "stock") {
      if (length > 3) return { ...stack, y: stack.y - index * .126 };
      return { ...deck, x: deck.x + offset * deck.size * .66, y: deck.y + Math.abs(offset) * 3,
        angle: offset * 9 - 2, lift: card === hovered ? 13 : 2 };
    }
    if (seats[zone]) {
      const seat = seats[zone];
      const lean = zone === "left" ? -6 : 6;
      return { ...seat, x: seat.x + unit * seat.size * .84, y: seat.y + unit * unit * seat.size * .14,
        angle: lean + unit * 16, alpha: index < length - 1 && index % Math.ceil(length / 6) ? 0 : 1 };
    }
    return { ...card.pose, alpha: 0, lift: 0 };
  }

  function pop(element) {
    if (reduced.matches) return;
    element.animate([
      { transform: "translateY(-15%) scale(1.24) rotate(-8deg)" },
      { transform: "scale(.92) rotate(4deg)" },
      { transform: "scale(1.06)" },
      { transform: "none" }
    ], { duration: 440, easing: "ease-out" });
  }

  function updateScore(seat) {
    const score = find(`#score-${seat}`);
    const change = scores[seat] - Number(score.textContent.replaceAll(",", ""));
    if (!change) return;
    score.textContent = scores[seat].toLocaleString("en-US");
    const delta = score.nextElementSibling;
    delta.textContent = `${change > 0 ? "+" : ""}${change}`;
    pop(score.parentElement);
    delta.animate([
      { opacity: 0, transform: "translateY(0)" },
      { opacity: 1, transform: "translateY(-110%)", offset: .22 },
      { opacity: 1, transform: "translateY(-145%)", offset: .8 },
      { opacity: 0, transform: "translateY(-180%)" }
    ], { duration: 1450 });
  }

  function canDraw() {
    const collecting = screen === "landlord" && mode === "landlord" && landlord === "player";
    return (collecting || (screen === "table" && mode === "ready")) && zones.stock.length > 0 && zones.hand.length < 20;
  }

  function sync() {
    const ready = screen === "table" && mode === "ready";
    const caesar = hero === "caesar";
    const awake = hero === "lahire" && count >= threshold;
    const mustLead = !zones.played.length;
    find("#hire-count").textContent = `${pad(count)}/${threshold}`;
    find("#caesar-count").textContent = `${pad(charges)}/${pad(quota)}`;
    find("#left-count").textContent = `×${zones.left.length}`;
    find("#right-count").textContent = `×${zones.right.length}`;
    const factor = find("#multiplier-value");
    if (factor.textContent !== `×${multiplier}`) {
      factor.textContent = `×${multiplier}`;
      factor.style.fontSize = multiplier >= 100 ? `min(${6 / factor.textContent.length}vw, ${10 / factor.textContent.length}vh)` : "";
      pop(factor.parentElement);
    }
    find("#double-receive").hidden = !double;
    cutButton.setAttribute("aria-pressed", cutting);
    app.classList.toggle("cut-mode", cutting);
    app.dataset.screen = screen;
    app.dataset.mode = mode;
    app.dataset.hero = hero || "";
    find("#played").hidden = !!zones.played.length;
    find("#round-number").textContent = `ROUND ${pad(Math.max(1, roundNumber))}`;
    const player = find("#player-art");
    const art = playable.get(hero);
    if (art && player.getAttribute("src") !== `${art.src}#bust`) {
      player.src = `${art.src}#bust`;
      player.alt = art.name;
    }
    find("#skill-action-label").textContent = caesar ? "CUT" : "DOUBLE";
    cutButton.title = caesar
      ? `${cutting ? "结束剪牌" : "分而治之 · 剪牌"} · 剩余 ${charges} 次 / ${quota} 张`
      : `双接 · 己方已出 ${count} 张 / ${threshold} 张觉醒`;
    cutButton.setAttribute("aria-label", `${caesar ? "CUT" : "DOUBLE"} · ${cutButton.title}`);
    cutButton.disabled = !cutting && (!ready || (caesar && (!charges || !quota)));
    find(".action-play").disabled = !ready || !selected.size;
    find(".action-pass").disabled = !ready || mustLead;
    find(".action-pass").title = mustLead ? "先手必须出牌" : "过牌";
    find("#start-match").disabled = !hero;
    for (const control of document.querySelectorAll(".tools button:not(#deck)")) control.disabled = !ready;
    drawButton.disabled = !canDraw();
    drawButton.title = !zones.stock.length ? "底牌已归地主" : drawButton.disabled ? "底牌待揭" : `抽取底牌 · 还剩 ${zones.stock.length} 张`;
    find("#stock-fan").style.visibility = zones.stock.length ? "hidden" : "visible";
    find('[data-action="start-play"]').disabled = mode === "draw";
    if (screen === "landlord" && landlord === "player") {
      find("#landlord-description").textContent = zones.stock.length
        ? `还剩 ${zones.stock.length} 张 · 可点 DRAW 逐张抽取，开局自动收齐`
        : "三张底牌已加入你的手牌";
    }
    for (const button of document.querySelectorAll("[data-bid]")) {
      button.disabled = screen !== "auction" || mode !== "bid" || bidTurn !== 0;
    }
    find("#auction-turn-label").textContent = highestBid ? `最高叫分 ${highestBid} 分` : mode === "bid-ai" ? "OPPONENT TURN" : "YOUR TURN";
    for (const seat of ["player", "left", "right"]) {
      find(`[data-seat="${seat}"]`).classList.toggle("landlord", landlord === seat);
      updateScore(seat);
      const value = bidValues[seat];
      find(`#bid-${seat}`).textContent = value === null ? "待叫" : value === 0 ? "不叫" : `叫 ${value} 分`;
      find(`[data-bid-seat="${seat}"]`).classList.toggle("is-active", ["player", "left", "right"][bidTurn] === seat);
    }
    if (awake && !cutButton.classList.contains("awakened")) {
      if (double) pop(find("#double-receive"));
      else note("双接已觉醒 · 下家需双接");
      if (!reduced.matches) {
        cutButton.animate({ transform: ["rotateX(180deg)", "rotateX(0deg)"] }, 390);
      }
    }
    cutButton.classList.toggle("awakened", awake);
    if (cutting) status.textContent = `点选桌牌 · 还可剪 ${Math.min(3 - cuts, quota, zones.played.length - 1)} 张 · ESC 结束`;
  }

  const depths = { discard: 1, left: 70, right: 100, stock: 140, played: 210, hand: 240 };
  function layout(motions = new Map()) {
    for (const [zone, pile] of Object.entries(zones)) {
      pile.forEach((card, index) => {
        const goal = target(card, zone, index, pile.length);
        const element = card.element;
        const interactive = screen === "table" && ((mode === "ready" && zone === "hand") ||
          (zone === "played" && hero === "caesar" && (mode === "ready" || cutting) && pile.length > 1 && (charges || cutting) && quota));
        element.dataset.zone = zone;
        element.style.zIndex = depths[zone] + index;
        element.style.pointerEvents = interactive ? "auto" : "none";
        element.tabIndex = interactive ? 0 : -1;
        element.setAttribute("aria-hidden", zone !== "hand" && !(zone === "played" && screen === "table"));
        element.setAttribute("aria-pressed", selected.has(card));
        element.classList.toggle("selected", selected.has(card));
        card.zone = zone;
        if (motions.has(card)) motions.get(card)(card, goal, index);
        else Motion.aim(card, goal);
      });
    }
    sync();
  }

  function note(message = "", duration = 1700) {
    const toast = find("#toast");
    messageEnd?.();
    toast.textContent = message;
    toast.hidden = !message;
    if (message) messageEnd = Motion.effect(duration, progress => {
      toast.style.opacity = Math.min(1, (1 - progress) * 8);
      if (progress === 1) toast.hidden = true;
    });
  }

  function take(card, destination) {
    const pile = zones[card.zone];
    const index = pile.indexOf(card);
    if (index < 0) return;
    pile.splice(index, 1);
    zones[destination].push(card);
    card.zone = destination;
    selected.delete(card);
  }

  function clearTable() {
    for (const card of zones.played.slice()) take(card, "discard");
    double = false;
  }

  function interrupt() {
    Motion.interrupt();
    find('[data-action="bomb"]').classList.remove("ignited");
    if (drag && app.hasPointerCapture(drag.id)) app.releasePointerCapture(drag.id);
    drag = null;
    hovered = null;
    cutting = false;
    cuts = 0;
    mode = "ready";
    status.textContent = "";
    note();
  }

  function reset() {
    interrupt();
    selected.clear();
    zones = { left: [], right: [], hand: [], stock: [], played: [], discard: [] };
    count = 0;
    charges = 2;
    quota = 4;
    double = false;
    nextSeat = "right";
    find("#stock-fan").replaceChildren();
    find("#revealed-bottom").replaceChildren();
  }

  function randomize(cards) {
    const copy = cards.slice();
    for (let index = copy.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    return copy;
  }

  function seatOpponents() {
    const draw = randomize(opponents.filter(art => !lastOpponentIds.includes(art.id))).slice(0, 2);
    lastOpponentIds = draw.map(art => art.id);
    ["left", "right"].forEach((side, index) => {
      const art = draw[index];
      const seat = find(`[data-seat="${side}"]`);
      const label = `${index ? "右家" : "左家"} · ${art.rank} ${art.name}`;
      seat.setAttribute("aria-label", label);
      seat.querySelector(".seat-name").textContent = label;
      seat.querySelector("img").src = `${art.src}#bust`;
    });
  }

  function shuffle() {
    if (screen !== "table" || mode !== "ready") return;
    const all = Object.values(zones).flat();
    reset();
    screen = "auction";
    landlord = null;
    highestBid = 0;
    highestBidder = null;
    multiplier = 1;
    bombCount = 0;
    find("#auction-status").textContent = "洗牌中 · 准备新一轮叫地主";
    mode = "shuffle";
    const split = 25 + Math.floor(Math.random() * 5);
    const piles = [all.slice(0, split), all.slice(split)];
    const source = new Map();
    while (piles[0].length + piles[1].length) {
      const side = Math.random() * (piles[0].length + piles[1].length) < piles[0].length ? 0 : 1;
      const card = piles[side].shift();
      source.set(card, side ? 1 : -1);
      zones.stock.push(card);
    }
    layout();
    const { stack } = desk;
    Motion.after(270, () => {
      for (const card of all) {
        const side = source.get(card);
        Motion.aim(card, { ...card.target, x: stack.x + side * stack.size * .79, angle: side * 11, lift: 8 });
      }
    });
    zones.stock.forEach((card, index) => {
      const side = source.get(card);
      Motion.after(542 + index * 15, () => {
        const loose = target(card, "stock", index, 54);
        loose.x += side * stack.size * .097;
        loose.angle = Math.random() * 6 - 3;
        Motion.fly(card, loose, 164, 0, 24, 17);
        if (index % 2 === 0) PaperSound.play("riffle");
      });
    });
    Motion.after(1530, () => {
      layout();
      for (const card of zones.stock) card.velocity.x = -source.get(card) * 305;
      PaperSound.play("slam");
    });
    Motion.after(1820, () => {
      startAuction();
    });
  }

  function deal() {
    if (screen === "table" && mode === "ready") startAuction();
  }

  function startAuction(keepRedealCount = false) {
    reset();
    selected.clear();
    if (!keepRedealCount) {
      noBidRounds = 0;
      roundNumber++;
      seatOpponents();
    }
    threshold = 13;
    landlord = null;
    highestBid = 0;
    highestBidder = null;
    bidTurn = 0;
    bidValues = { player: null, left: null, right: null };
    multiplier = 1;
    bombCount = 0;
    screen = "auction";
    app.dataset.screen = screen;
    measure();
    mode = "deal";
    const order = randomize(pack);
    const motions = new Map();
    order.forEach((card, index) => {
      const seat = index < 51 ? ["left", "right", "hand"][index % 3] : "stock";
      zones[seat].push(card);
      motions.set(card, (item, goal) => {
        const start = { ...desk.stack, y: desk.stack.y - (54 - index) * .13 };
        Motion.aim(item, start);
        item.element.style.zIndex = 400 - index;
        Motion.after(230 + index * 20, () => {
          if (screen !== "auction" || mode !== "deal") return;
          item.element.style.zIndex = 450 + index;
          Motion.fly(item, { ...goal, alpha: 1 }, 320, 0, seat === "stock" ? 15 : seat === "hand" ? 68 : 95, 24);
          PaperSound.play("slide");
        });
      });
    });
    find("#auction-status").textContent = "发牌中 · 底牌暂时封存";
    layout(motions);
    Motion.after(1800, () => {
      if (screen !== "auction" || mode !== "deal") return;
      mode = "bid";
      zones.hand = sorted(zones.hand);
      find("#auction-status").textContent = "轮到你叫分 · 最高叫分决定本局倍率";
      layout();
    });
    PaperSound.play("riffle");
  }

  function chooseCharacter(value) {
    if (screen !== "select" || !playable.has(value)) return;
    hero = value;
    PaperSound.play("slide");
    for (const button of document.querySelectorAll("[data-character]")) {
      button.setAttribute("aria-pressed", button.dataset.character === hero);
    }
    find("#start-match").disabled = false;
    sync();
  }

  function showPortrait(index) {
    pageIndex = (index + CHARACTER_ART_MANIFEST.length) % CHARACTER_ART_MANIFEST.length;
    const art = CHARACTER_ART_MANIFEST[pageIndex];
    grid.hidden = true;
    detail.hidden = false;
    detail.classList.toggle("warm", art.warm);
    find(".album-stand img").src = art.src;
    find(".album-stand img").alt = `${art.name}全身立牌`;
    find(".album-bio h3 b").textContent = art.rank;
    find(".album-bio h3 span").textContent = art.name;
    find(".album-bio strong").textContent = art.latin;
    find(".album-bio p").textContent = art.description;
    find(".album-bio small").textContent = art.status;
    find(".album-choose").hidden = !art.skill;
    find(".album-detail footer span").textContent = `${pad(pageIndex + 1)} / ${CHARACTER_ART_MANIFEST.length}`;
    album.scrollTop = 0;
    if (!detail.contains(document.activeElement)) find(".album-back").focus({ preventScroll: true });
    PaperSound.play("slide");
  }

  function showAlbumGrid() {
    detail.hidden = true;
    grid.hidden = false;
    grid.children[pageIndex].focus({ preventScroll: true });
    grid.children[pageIndex].scrollIntoView({ block: "nearest" });
  }

  function initAlbum() {
    CHARACTER_ART_MANIFEST.forEach((art, index) => {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.classList.toggle("warm", art.warm);
      tile.classList.toggle("playable", !!art.skill);
      tile.innerHTML = `<img class="paper" src="${art.src}" alt="">
        <strong><b>${art.rank}</b> ${art.name}</strong>
        <small>${art.status}</small>`;
      tile.addEventListener("click", () => showPortrait(index));
      grid.append(tile);
    });
    find(".album-toggle").addEventListener("click", () => {
      detail.hidden = true;
      grid.hidden = false;
      album.showModal();
      album.scrollTop = 0;
      PaperSound.play("slide");
    });
    find(".album-close").addEventListener("click", () => album.close());
    find(".album-back").addEventListener("click", showAlbumGrid);
    find(".album-choose").addEventListener("click", () => {
      chooseCharacter(CHARACTER_ART_MANIFEST[pageIndex].skill);
      album.close();
      find("#start-match").focus();
    });
    find(".album-detail footer button:first-child").addEventListener("click", () => showPortrait(pageIndex - 1));
    find(".album-detail footer button:last-child").addEventListener("click", () => showPortrait(pageIndex + 1));
    album.addEventListener("cancel", event => {
      if (detail.hidden) return;
      event.preventDefault();
      showAlbumGrid();
    });
    album.addEventListener("keydown", event => {
      if (detail.hidden) return;
      if (event.key === "ArrowRight") showPortrait(pageIndex + 1);
      if (event.key === "ArrowLeft") showPortrait(pageIndex - 1);
    });
  }

  function submitBid(value) {
    if (screen !== "auction" || mode !== "bid" || bidTurn !== 0) return;
    bidValues.player = value;
    if (value > highestBid) {
      highestBid = value;
      highestBidder = "player";
      multiplier = value;
    }
    PaperSound.play("slam");
    bidTurn = 1;
    find("#auction-status").textContent = value ? `你叫 ${value} 分 · 对手正在考虑` : "你选择不叫 · 对手正在考虑";
    mode = "bid-ai";
    sync();
    playCpuBids();
  }

  function bidStrength(cards) {
    const groups = new Map();
    for (const card of cards) groups.set(card.value, (groups.get(card.value) || 0) + 1);
    const high = cards.filter(card => card.value >= 11).length;
    const jokers = cards.filter(card => card.rank === "JOKER").length;
    const pairs = [...groups.values()].filter(size => size >= 2).length;
    const bombs = [...groups.values()].filter(size => size === 4).length;
    return high + jokers * 2 + pairs + bombs * 3;
  }

  function cpuBid(cards) {
    const strength = bidStrength(cards);
    const desired = strength >= 9 ? 3 : strength >= 6 ? 2 : strength >= 3 ? 1 : 0;
    return desired > highestBid ? desired : 0;
  }

  function playCpuBids() {
    if (bidTurn >= 3 || highestBid === 3) {
      finishAuction();
      return;
    }
    const seat = ["player", "left", "right"][bidTurn];
    if (seat === "player") {
      mode = "bid";
      sync();
      return;
    }
    mode = "bid-ai";
    find("#auction-turn-label").textContent = "OPPONENT TURN";
    const label = seat === "left" ? "左家" : "右家";
    find("#auction-status").textContent = `${label} 正在叫地主`;
    sync();
    Motion.after(560, () => {
      if (screen !== "auction" || mode !== "bid-ai") return;
      const value = cpuBid(zones[seat]);
      bidValues[seat] = value;
      if (value > highestBid) {
        highestBid = value;
        highestBidder = seat;
        multiplier = value;
      }
      bidTurn++;
      find("#auction-status").textContent = value ? `${label} 叫 ${value} 分` : `${label} 不叫`;
      mode = "bid";
      sync();
      playCpuBids();
    });
  }

  function finishAuction() {
    if (!highestBidder) {
      if (noBidRounds < 2) {
        noBidRounds++;
        find("#auction-status").textContent = "无人叫地主 · 重新洗牌发牌";
        Motion.after(850, () => startAuction(true));
        return;
      }
      highestBid = 1;
      highestBidder = "player";
      find("#auction-status").textContent = "连续无人叫地主 · 你以 1 分接任";
    }
    giveLandlord(highestBidder);
  }

  function collectBottom() {
    const destination = landlord === "player" ? "hand" : landlord;
    const motions = new Map();
    zones.stock.slice().forEach((card, index) => {
      const source = { ...card.pose };
      take(card, destination);
      motions.set(card, (item, goal) => {
        item.pose = source;
        item.element.style.zIndex = 510 + index;
        item.velocity.x = 0;
        item.velocity.y = 0;
        Motion.fly(item, goal, 430, index * 90, 42, 24);
      });
    });
    if (destination === "hand") zones.hand = sorted(zones.hand);
    layout(motions);
    if (motions.size) Motion.after(640, () => layout());
  }

  function giveLandlord(seat) {
    landlord = seat;
    multiplier = Math.max(1, highestBid);
    threshold = hero === "lahire" && seat === "player" ? 10 : 13;
    screen = "landlord";
    mode = "landlord";
    const seatName = seat === "player" ? "你" : seat === "left" ? "左家" : "右家";
    find("#landlord-title").textContent = `${seatName}成为地主`;
    find("#landlord-description").textContent = "三张底牌归地主 · 你是农民";
    find("#landlord-bid").textContent = `叫分 ${highestBid} 分`;
    find("#revealed-bottom").replaceChildren(...zones.stock.map(PaperCards.preview));
    find("#stock-fan").replaceChildren(...zones.stock.map(PaperCards.preview));
    find("#auction-status").textContent = "";
    if (seat === "player") layout();
    else collectBottom();
    PaperSound.play("riffle");
  }

  function startPlay() {
    if (screen !== "landlord" || mode !== "landlord") return;
    find("#revealed-bottom").replaceChildren();
    screen = "table";
    mode = "ready";
    if (landlord !== "player") {
      interrupt();
      status.textContent = "地主先手 · 轮到你接牌";
      nextSeat = landlord === "left" ? "right" : "left";
      slam(reply(zones[landlord], []));
      return;
    }
    nextSeat = "left";
    status.textContent = "你是地主 · 先手出牌";
    if (zones.stock.length) {
      collectBottom();
      PaperSound.play("slide");
    } else layout();
  }

  function settleRound(winner) {
    if (!landlord || screen === "result") return;
    interrupt();
    selected.clear();
    double = false;
    const factor = Math.max(1, multiplier);
    const landlordWon = winner === "landlord";
    const landlordDelta = factor * 2;
    const farmerDelta = factor;
    scores[landlord] += landlordWon ? landlordDelta : -landlordDelta;
    for (const seat of ["player", "left", "right"]) {
      if (seat !== landlord) scores[seat] += landlordWon ? -farmerDelta : farmerDelta;
    }
    const playerWon = landlord === "player" ? landlordWon : !landlordWon;
    const delta = scores.player - (Number(find("#score-player").textContent.replaceAll(",", "")) || 0);
    find("#result-title").textContent = playerWon ? "这一局，赢了" : "这一局，惜败";
    find("#result-summary").textContent = landlordWon ? "地主阵营获胜 · 底分由倍率结算" : "农民阵营获胜 · 底分由倍率结算";
    find("#result-delta").textContent = `${delta >= 0 ? "+" : ""}${delta}`;
    find("#result-total").textContent = scores.player.toLocaleString("en-US");
    find("#result-role").textContent = landlord === "player" ? "地主" : "农民";
    find("#result-factor").textContent = `×${factor}`;
    screen = "result";
    mode = "result";
    layout();
  }

  function finishDemo() {
    if (!landlord || screen !== "table") return;
    settleRound(landlord === "player" ? "landlord" : "farmers");
  }

  function changeCharacter() {
    if (screen !== "result") return;
    reset();
    hero = null;
    landlord = null;
    highestBid = 0;
    highestBidder = null;
    multiplier = 1;
    bombCount = 0;
    screen = "select";
    mode = "select";
    for (const button of document.querySelectorAll("[data-character]")) button.setAttribute("aria-pressed", "false");
    find("#start-match").disabled = true;
    layout();
  }

  function draw() {
    if (!canDraw()) return;
    interrupt();
    mode = "draw";
    const card = zones.stock.at(-1);
    take(card, "hand");
    zones.hand = sorted(zones.hand);
    const start = card.pose;
    const reveal = { ...desk.middle, x: desk.center + desk.mat.width * .365, angle: 7, lift: 24 };
    const motions = new Map([[card, (item, goal) => {
      item.element.style.zIndex = 520;
      Motion.fly(item, { ...start, x: start.x + start.size * .43, y: start.y - 8, lift: 14 }, 108, 0, 2, 4);
      Motion.after(157, () => Motion.fly(item, reveal, 219, 0, 22, 9));
      Motion.after(506, () => Motion.fly(item, goal, 295, 0, 30, 11));
    }]]);
    layout(motions);
    PaperSound.play("slide");
    Motion.after(817, () => {
      mode = screen === "landlord" ? "landlord" : "ready";
      layout();
    });
  }

  function slam(cards, requiresDouble = false) {
    const manual = mode === "ready";
    if (manual) mode = "slam";
    const sameRankBomb = cards.length === 4 && new Set(cards.map(card => card.value)).size === 1;
    const rocket = cards.length === 2 && cards.every(card => card.rank === "JOKER");
    if (sameRankBomb || rocket) {
      bombCount++;
      multiplier *= 2;
      find("#auction-status").textContent = `炸弹 ×${bombCount} · 本局倍率翻倍`;
    }
    clearTable();
    double = requiresDouble;
    const motions = new Map();
    for (const card of cards) {
      take(card, "played");
      motions.set(card, (item, goal) => {
        item.element.style.zIndex = 520 + cards.indexOf(item);
        Motion.fly(item, goal, 232, 0, 40, 25, "slam", { x: desk.center + (goal.x - desk.center) * .54 });
      });
    }
    layout(motions);
    Motion.after(226, () => PaperSound.play("slam"));
    Motion.after(265, () => {
      if (manual) mode = "ready";
      find('[data-action="bomb"]').classList.remove("ignited");
      layout();
    });
  }

  function playSelected() {
    if (screen !== "table" || mode !== "ready") return;
    const cards = zones.hand.filter(card => selected.has(card));
    if (!cards.length) {
      note(zones.hand.length ? "点击或横向划选手牌" : "手牌为空 · DEAL 发牌");
      return;
    }
    interrupt();
    count += cards.length;
    slam(cards, hero === "lahire" && count >= threshold);
    nextSeat = "right";
    if (!zones.hand.length) settleRound(landlord === "player" ? "landlord" : "farmers");
  }

  function bomb() {
    if (screen !== "table" || mode !== "ready") return;
    interrupt();
    find('[data-action="bomb"]').classList.add("ignited");
    const groups = Array.from({ length: 13 }, (_, rank) => pack.filter(card => card.value === rank));
    const cost = pile => pile.reduce((sum, card) => sum + ({ hand: 80, stock: 20, discard: 2, played: 1 }[card.zone] || 0), 0);
    const options = groups.filter(group => !group.every(card => card.zone === "played"));
    const cards = options.sort((first, second) => cost(first) - cost(second) || second[0].value - first[0].value)[0];
    slam(cards);
    note(hero === "caesar" && charges && quota ? "炸弹 · 按 CUT 后逐张剪牌" : "炸弹 · 倍率翻倍");
  }

  function reply(pile, reference) {
    if (!pile.length) return [];
    const cards = sorted(pile).reverse();
    const size = reference.length;
    if (!size) return [cards[0]];
    const floor = Math.max(...reference.map(card => card.value));
    if (size > 1 && new Set(reference.map(card => card.value)).size > 1) {
      const ranks = new Set(reference.map(card => card.value));
      if (ranks.size !== size || size < 5 || floor >= 12 || floor - Math.min(...ranks) !== size - 1) return [];
      for (let end = floor + 1; end < 12; end++) {
        const straight = Array.from({ length: size }, (_, index) => cards.find(card => card.value === end - index));
        if (straight.every(Boolean)) return straight;
      }
      return [];
    }
    for (const card of cards) {
      if (card.value <= floor) continue;
      const group = cards.filter(other => other.value === card.value);
      if (group.length >= size) return group.slice(0, size);
    }
    return [];
  }

  function pass() {
    if (screen !== "table" || mode !== "ready" || !zones.played.length) return;
    interrupt();
    selected.clear();
    mode = "pass";
    layout();
    const firstSeat = nextSeat;
    const other = firstSeat === "left" ? "right" : "left";
    const seats = [firstSeat, other];
    nextSeat = other;
    const required = double;
    const first = reply(zones[firstSeat], zones.played);
    const second = required && first.length ? reply(zones[firstSeat].filter(card => !first.includes(card)), first) : [];
    const doubleOK = required && second.length;
    const show = (side, cards) => {
      if (cards.length) {
        slam(cards);
        const teammate = landlord === "left" ? "right" : "left";
        if (hero === "lahire" && landlord !== "player" && side === teammate) count += cards.length;
        sync();
        if (!zones[side].length) settleRound(side === landlord ? "landlord" : "farmers");
      } else {
        status.textContent = `${side === "left" ? "左家" : "右家"} · PASS`;
      }
    };
    let consecutive = 0;
    Motion.after(150, () => {
      const firstPlay = required && !doubleOK ? [] : first;
      double = false;
      if (!firstPlay.length) consecutive++;
      show(firstSeat, firstPlay);
      if (doubleOK) status.textContent = "双接 · 1 / 2";
      sync();
    });
    Motion.after(890, () => {
      if (doubleOK) {
        show(firstSeat, second);
        status.textContent = "双接 · 2 / 2";
      } else {
        const response = reply(zones[seats[1]], zones.played);
        if (!response.length) consecutive++;
        show(other, response);
      }
    });
    Motion.after(1630, () => {
      if (consecutive === 2) {
        clearTable();
        const lead = reply(zones[firstSeat].length ? zones[firstSeat] : zones[other], []);
        if (lead.length) slam(lead);
        else note("对手已无手牌 · DEAL 重新发牌");
      }
      if (screen === "result") return;
      status.textContent = "";
      mode = "ready";
      layout();
    });
  }

  function snipIcon() {
    cancelIcon?.();
    const blades = scissors.querySelectorAll(".blade");
    cancelIcon = Motion.effect(300, progress => {
      const close = Math.sin(Math.PI * progress);
      blades.forEach((blade, index) => {
        blade.style.transform = `rotate(${(index ? -1 : 1) * 24 * close}deg)`;
      });
    }, () => blades.forEach(blade => blade.style.removeProperty("transform")));
  }

  function cut() {
    if (screen !== "table" || hero !== "caesar") return;
    if (cutting) {
      interrupt();
      layout();
      return;
    }
    if (mode !== "ready") return;
    if (zones.played.length < 2 || !quota || !charges) {
      note(!quota || !charges ? "额度已用尽 · DEAL 重置" : "需要至少两张桌牌 · 试试 BOMB DEMO");
      return;
    }
    interrupt();
    cutting = true;
    mode = "cut";
    layout();
    snipIcon();
    PaperSound.play("slide");
  }

  function split(card) {
    const { x, y, angle, size } = card.pose;
    const halves = [-1, 1].map(side => {
      const half = card.face.cloneNode(true);
      half.className = "fragment " + (side < 0 ? "upper" : "lower");
      if (card.red) half.classList.add("red-card");
      if (card.suit === "C") half.classList.add("clubs");
      app.append(half);
      return half;
    });
    Motion.effect(510, progress => {
      halves.forEach((half, index) => {
        const side = index ? 1 : -1;
        const horizontal = x + side * size * progress * .52;
        const vertical = y + size * (progress ** 2 * .85 + side * progress * .43);
        half.style.transform = `translate(${horizontal - 60}px,${vertical - 86}px) rotate(${angle + side * progress * 27}deg) scale(${size / 120})`;
        half.style.opacity = Math.min(1, (1 - progress) * 1.95);
        if (progress === 1) half.remove();
      });
    }, () => halves.forEach(half => half.remove()));
  }

  function cutOne(card) {
    if (screen !== "table" || hero !== "caesar" || (!cutting && !charges) || !quota) return;
    if (card.zone !== "played" || zones.played.length < 2) return;
    if (!cutting) {
      cut();
      return;
    }
    if (!cuts) charges--;
    cuts++;
    quota--;
    snipIcon();
    split(card);
    PaperSound.play("cut");
    take(card, "discard");
    card.pose.alpha = 0;
    card.velocity.alpha = 0;
    if (cuts === 3 || !quota || zones.played.length === 1) {
      cutting = false;
      mode = "ready";
      status.textContent = "";
      cuts = 0;
    }
    layout();
  }

  function select(card, flag) {
    if (selected.has(card) === flag) return;
    if (flag) selected.add(card);
    else selected.delete(card);
    PaperSound.play("slide");
  }

  function begin(event, card) {
    if (screen !== "table" || mode !== "ready" || event.button !== 0 || card.zone !== "hand" || !event.isPrimary) return;
    event.preventDefault();
    interrupt();
    zones.hand = sorted(zones.hand);
    drag = { id: event.pointerId, start: card, x: event.clientX, y: event.clientY,
      was: selected.has(card), before: new Set(selected), moved: false, up: false };
    app.setPointerCapture(event.pointerId);
    select(card, true);
    layout();
  }

  function move(event) {
    const x = event.clientX;
    const y = event.clientY;
    app.style.setProperty("--mx", `${(x / desk.width - .5) * 7}px`);
    app.style.setProperty("--my", `${(y / desk.height - .5) * 7}px`);
    if (!drag || event.pointerId !== drag.id) return;
    const dx = x - drag.x;
    const dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (dy < -27 && (Math.abs(dx) < Math.abs(dy) * 1.6 || y < desk.mat.bottom)) drag.up = true;
    if (drag.up) {
      for (const card of selected) {
        const origin = target(card, "hand", zones.hand.indexOf(card), zones.hand.length);
        Motion.aim(card, { ...origin, y: origin.y + dy, x: origin.x + dx, lift: 33 });
      }
      return;
    }
    const start = zones.hand.indexOf(drag.start);
    let end = start;
    const under = document.elementFromPoint(x, y)?.closest(".card");
    const current = byId.get(under?.dataset.id);
    if (current?.zone === "hand") end = zones.hand.indexOf(current);
    else {
      const row = zones.hand.filter(card => Math.abs(card.target.y - drag.start.target.y) < card.target.size);
      const nearest = row.sort((first, second) => Math.abs(first.target.x - x) - Math.abs(second.target.x - x))[0];
      if (nearest) end = zones.hand.indexOf(nearest);
    }
    zones.hand.forEach((card, index) => {
      const inside = index >= Math.min(start, end) && index <= Math.max(start, end);
      select(card, inside ? !drag.was : drag.before.has(card));
    });
    layout();
  }

  function finish(event, cancel = false) {
    if (!drag || (event && drag.id !== event.pointerId)) return;
    const action = drag;
    drag = null;
    if (app.hasPointerCapture(action.id)) app.releasePointerCapture(action.id);
    if (cancel) {
      selected.clear();
      action.before.forEach(card => selected.add(card));
    } else if (action.up && desk.mat.containsPoint?.(event)) {
      playSelected();
      return;
    } else if (action.up && event.clientY < desk.mat.bottom && event.clientY > desk.mat.top &&
      event.clientX > desk.mat.left && event.clientX < desk.mat.right) {
      playSelected();
      return;
    } else if (!action.moved && action.was) select(action.start, false);
    layout();
  }

  function clear() {
    if (cutting || drag) interrupt();
    selected.clear();
    hovered = null;
    if (mode === "ready") layout();
  }

  const actions = {
    shuffle,
    deal,
    draw,
    bomb,
    play: playSelected,
    pass,
    cut,
    skill() {
      if (hero === "caesar") cut();
      else note(count >= threshold ? "双接已觉醒 · 下家需双接" : `还需出牌 ${Math.max(0, threshold - count)} 张`);
    },
    "start-match"() {
      if (screen === "select" && hero) startAuction();
    },
    "start-play": startPlay,
    "finish-demo": finishDemo,
    rematch() {
      if (screen === "result" && hero) startAuction();
    },
    "change-character": changeCharacter,
    audio() {
      const enabled = PaperSound.toggle();
      const bell = find("#audio-button");
      bell.setAttribute("aria-pressed", enabled);
      bell.title = enabled ? "关闭声音" : "开启声音";
      bell.querySelector(".caption").textContent = enabled ? "声音开" : "已静音";
    }
  };

  measure();
  for (const card of pack) {
    Motion.init(card, desk.stack);
    find("#hand").append(card.element);
    card.element.addEventListener("pointerdown", event => begin(event, card));
    card.element.addEventListener("pointerenter", event => {
      if (drag || event.pointerType === "touch" || mode !== "ready" || card.zone !== "hand") return;
      hovered = card;
      PaperSound.play("slide");
      layout();
    });
    card.element.addEventListener("pointerleave", () => {
      if (hovered !== card) return;
      hovered = null;
      if (!drag && mode === "ready") layout();
    });
    card.element.addEventListener("click", event => {
      if (card.zone === "played") cutOne(card);
      else if (card.zone === "hand" && screen === "table" && mode === "ready" && !event.detail) {
        interrupt();
        select(card, !selected.has(card));
        layout();
      }
    });
  }
  for (const eventName of ["pointerenter", "pointerleave"]) {
    drawButton.addEventListener(eventName, () => {
      if (!canDraw()) return;
      hovered = eventName === "pointerenter" ? zones.stock.at(-1) : null;
      layout();
    });
  }
  app.addEventListener("pointermove", move);
  app.addEventListener("pointerup", event => finish(event));
  app.addEventListener("pointercancel", event => finish(event, true));
  app.addEventListener("lostpointercapture", event => finish(event, true));
  app.addEventListener("contextmenu", event => {
    event.preventDefault();
    clear();
  });
  document.addEventListener("pointerdown", PaperSound.unlock, true);
  document.addEventListener("keydown", event => {
    PaperSound.unlock();
    if (album.open) return;
    if (event.key === "Escape") clear();
    if (event.code === "Space" && !event.repeat && (selected.size || event.target === document.body)) {
      event.preventDefault();
      playSelected();
    }
  });
  for (const button of document.querySelectorAll("[data-action]")) {
    button.addEventListener("click", actions[button.dataset.action]);
  }
  for (const button of document.querySelectorAll("[data-bid]")) {
    button.addEventListener("click", () => submitBid(Number(button.dataset.bid)));
  }
  for (const button of document.querySelectorAll("[data-character]")) {
    button.addEventListener("click", () => chooseCharacter(button.dataset.character));
  }
  window.addEventListener("resize", () => {
    measure();
    zones.hand = sorted(zones.hand);
    layout();
  });
  initAlbum();
  reset();
  mode = "select";
  screen = "select";
  layout();
  window.COURT_ART_MANIFEST = COURT_ART_MANIFEST;
  window.CHARACTER_ART_MANIFEST = CHARACTER_ART_MANIFEST;
  window.SkillPoker = Object.freeze({
    getState: () => ({
      ...Object.fromEntries(Object.entries(zones).map(([zone, pile]) => [zone, pile.map(card => card.id)])),
      selected: [...selected].map(card => card.id), count, threshold, charges, quota, cutting, double, mode,
      screen, hero, landlord, highestBid, highestBidder, bidTurn, bidValues: { ...bidValues },
      multiplier, bombCount, roundNumber, scores: { ...scores },
      moving: Motion.busy
    })
  });
})();
