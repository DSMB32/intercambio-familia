import { remaining, wheelOptions, isSolvable } from "./draw.js";
import { createFirebaseStore, createDemoStore, SpinError } from "./store.js";

const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const ADMIN_LINK = params.has("admin");
const MINE_KEY = DEMO ? "intercambio2026-demo-mine" : "intercambio2026-mine";
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

let store = null;
let data = { people: {}, settings: {}, state: {} };
let isAdmin = false;
let pairs = {};
let pairsWatched = false;
const revealed = new Set();

let screen = "loading";
let current = null; // { giver, proxy } mientras alguien está en la ruleta
let spinning = false;
let lastResult = null; // { giver, receiver, proxy, returning }

// ---------------------------------------------------------------- utilidades

const nameOf = (id) => data.people[id]?.name || "(alguien)";
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), "es", { sensitivity: "base" });
const allIds = () => Object.keys(data.people).sort(byName);
const spun = (id) => !!data.state.spun?.[id];
const taken = (id) => !!data.state.taken?.[id];
const drawStarted = () => Object.keys(data.state.spun || {}).length > 0;

function getMine() {
  try { return JSON.parse(localStorage.getItem(MINE_KEY)); } catch (e) { return null; }
}
function setMine(v) {
  if (v) localStorage.setItem(MINE_KEY, JSON.stringify(v));
  else localStorage.removeItem(MINE_KEY);
}
// Un resultado guardado en este celular solo vale si esa persona sigue apareciendo como "ya giró".
function validMine() {
  const m = getMine();
  if (!m) return null;
  if (!data.people[m.giver] || !spun(m.giver) || !data.people[m.receiver]) return null;
  return m;
}

let toastTimer;
function toast(msg, ms = 3600) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

function show(name) {
  screen = name;
  for (const s of ["loading", "error", "welcome", "wheel", "result"]) $(`screen-${s}`).hidden = s !== name;
  $("progress").hidden = !(name === "welcome" || name === "result");
  if (name !== "loading" && name !== "error") {
    $("admin").hidden = !ADMIN_LINK;
  }
}

// ---------------------------------------------------------------- render general

function render() {
  const note = data.settings.note;
  $("note").hidden = !note;
  $("note").textContent = note || "";

  // Si estabas en la ruleta y la limpiaron (reinicio) o alguien giró por ti desde otro lado.
  if (screen === "wheel" && !spinning && current) {
    if (!data.people[current.giver]) { current = null; show("welcome"); }
    else if (spun(current.giver)) {
      toast(`${nameOf(current.giver)} ya giró desde otro lado.`);
      current = null; show("welcome");
    } else {
      buildWheel();
    }
  }

  renderWelcome();
  renderProgress();
  renderAdmin();
}

function renderWelcome() {
  const ids = allIds();
  const { givers } = remaining(data.people, data.state);
  const complete = ids.length >= 2 && givers.length === 0;
  const mine = validMine();

  $("welcomeTitle").textContent = complete ? "¡El sorteo está completo! 🎉" : "Ingresa tu nombre para empezar";
  $("welcomeSub").textContent = complete
    ? "Todos ya tienen a quién regalarle."
    : "Busca tu nombre y tócalo. Te va a salir una ruleta con los nombres que quedan.";

  $("mineBanner").hidden = !mine;
  if (mine) $("mineBannerText").textContent = `En este celular giró ${nameOf(mine.giver)}.`;

  const q = norm($("nameInput").value);
  $("nameInput").hidden = ids.length < 2;
  const shown = ids.filter((id) => !q || norm(nameOf(id)).includes(q));

  $("nameList").innerHTML = shown.map((id) => {
    const done = spun(id);
    const isMine = mine?.giver === id;
    const status = isMine ? "Ver mi resultado" : done ? "Ya giró ✓" : "Toca para girar";
    return `<button class="name-btn${done ? " done" : ""}${isMine ? " mine" : ""}" data-id="${esc(id)}">
      ${esc(nameOf(id))}<small>${status}</small></button>`;
  }).join("");

  const empty = $("nameEmpty");
  if (ids.length < 2) {
    empty.hidden = false;
    empty.textContent = "Todavía estamos armando la lista de la familia. Vuelve en un rato. 🎄";
  } else if (!shown.length) {
    empty.hidden = false;
    empty.textContent = "No encontramos ese nombre. Si no apareces, avísale al organizador.";
  } else {
    empty.hidden = true;
  }
}

function renderProgress() {
  const ids = allIds();
  const done = ids.filter(spun).length;
  const total = ids.length;
  $("bar").style.width = total ? `${(done / total) * 100}%` : "0";
  $("progressText").textContent = total < 2
    ? "Todavía no hay suficientes nombres en la lista."
    : done === total
      ? `¡Listo! Los ${total} ya giraron.`
      : `${done} de ${total} ya giraron. Faltan ${total - done}.`;

  const yes = (t) => `<span class="chip yes">✅ ${t}</span>`;
  const no = (t) => `<span class="chip no">⏳ ${t}</span>`;
  $("progressBody").innerHTML = ids.map((id) => `<tr>
    <td class="name">${esc(nameOf(id))}</td>
    <td class="c">${spun(id) ? yes("Sí") : no("Todavía no")}</td>
    <td class="c">${taken(id) ? yes("Sí") : no("Todavía no")}</td>
  </tr>`).join("");
}

// ---------------------------------------------------------------- entrar como alguien

$("nameInput").addEventListener("input", renderWelcome);
$("nameInput").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const first = $("nameList").querySelector(".name-btn");
  if (first) first.click();
});

$("nameList").addEventListener("click", (e) => {
  const btn = e.target.closest(".name-btn");
  if (!btn) return;
  choosePerson(btn.dataset.id);
});

$("mineBannerBtn").addEventListener("click", () => {
  const mine = validMine();
  if (mine) showResult({ ...mine, proxy: false, returning: true });
});

function choosePerson(id) {
  const mine = validMine();
  if (mine?.giver === id) { showResult({ ...mine, proxy: false, returning: true }); return; }
  if (spun(id)) {
    toast(`${nameOf(id)} ya giró. Si no recuerdas a quién te tocó, pregúntale al organizador.`, 5200);
    return;
  }
  enterWheel(id, false);
}

function enterWheel(giver, proxy) {
  const { givers } = remaining(data.people, data.state);
  if (givers.length < 1 || Object.keys(data.people).length < 2) { toast("Todavía no se puede girar."); return; }
  current = { giver, proxy };
  $("hello").innerHTML = proxy
    ? `Girando por <strong>${esc(nameOf(giver))}</strong>`
    : `Hola, <strong>${esc(nameOf(giver))}</strong> 👋`;
  $("backBtn").textContent = proxy ? "Cancelar" : "No soy yo, regresar";
  $("spinBtn").disabled = false;
  $("spinBtn").textContent = "¡Girar!";
  show("wheel");
  buildWheel();
  $("screen-wheel").scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "start" });
}

$("backBtn").addEventListener("click", () => {
  if (spinning) return;
  current = null;
  show("welcome");
});

// ---------------------------------------------------------------- ruleta

const COLORS = [
  ["#b3262e", "#fff"], ["#1d4634", "#f8f1e4"], ["#dca33b", "#26221d"],
  ["#2c5a86", "#fff"], ["#9e2f68", "#fff"], ["#2a5e46", "#f8f1e4"],
];
const canvas = $("wheel");
const ctx = canvas.getContext("2d");
let segments = [];
let rotation = 0;

function buildWheel() {
  if (spinning || !current) return;
  const { receivers } = remaining(data.people, data.state);
  segments = wheelOptions(current.giver, receivers).sort(byName);
  drawWheel();
}

function sizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const px = Math.round(rect.width * Math.min(devicePixelRatio || 1, 3));
  if (px && canvas.width !== px) { canvas.width = px; canvas.height = px; }
}

function drawWheel() {
  sizeCanvas();
  const W = canvas.width;
  if (!W) return;
  const R = W / 2;
  const n = segments.length;
  ctx.clearRect(0, 0, W, W);
  ctx.save();
  ctx.translate(R, R);

  // borde
  ctx.beginPath();
  ctx.arc(0, 0, R - 1, 0, Math.PI * 2);
  ctx.fillStyle = "#26221d";
  ctx.fill();

  const r = R * 0.95;
  if (!n) {
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = "#efe6d6"; ctx.fill();
  }
  const seg = (Math.PI * 2) / Math.max(n, 1);
  // Con un número impar de colores repetidos, evita que el último y el primero sean iguales.
  const palette = n > 1 && n % COLORS.length === 1 ? COLORS.slice(0, -1) : COLORS;

  for (let i = 0; i < n; i++) {
    const a0 = rotation + i * seg - Math.PI / 2;
    const [bg, fg] = palette[i % palette.length];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, a0, a0 + seg);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    if (n > 1) { ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = W / 300; ctx.stroke(); }

    // nombre
    ctx.save();
    ctx.rotate(a0 + seg / 2);
    const label = nameOf(segments[i]);
    const maxW = r * 0.62;
    let fs = Math.min(R * 0.11, n > 1 ? seg * r * 0.42 : R * 0.12);
    ctx.font = `800 ${fs}px Nunito, system-ui, sans-serif`;
    while (ctx.measureText(label).width > maxW && fs > R * 0.04) {
      fs -= 1;
      ctx.font = `800 ${fs}px Nunito, system-ui, sans-serif`;
    }
    ctx.fillStyle = fg;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(label, r - R * 0.07, 0);
    ctx.restore();
  }

  // centro
  ctx.beginPath(); ctx.arc(0, 0, R * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = "#f8f1e4"; ctx.fill();
  ctx.lineWidth = W / 90; ctx.strokeStyle = "#dca33b"; ctx.stroke();
  ctx.font = `${R * 0.15}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("🎁", 0, R * 0.01);
  ctx.restore();
}

addEventListener("resize", () => { if (screen === "wheel") drawWheel(); });

const TAU = Math.PI * 2;
const SPEED = 3 * TAU; // vueltas por segundo mientras espera el resultado

// Gira rápido mientras se guarda el resultado; luego frena justo en el nombre que salió.
function spinAnimation() {
  let target = null;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  let last = performance.now();
  const start = last;
  let decel = null;

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!decel) {
      const ramp = Math.min((now - start) / 400, 1);
      rotation += SPEED * ramp * dt;
      if (target !== null && ramp >= 1) {
        const i = segments.indexOf(target);
        const seg = TAU / segments.length;
        const jitter = segments.length > 1 ? (Math.random() - 0.5) * seg * 0.6 : 0;
        const goal = -(i + 0.5) * seg + jitter;
        let delta = (((goal - rotation) % TAU) + TAU) % TAU;
        delta += TAU * (REDUCED_MOTION ? 1 : 4);
        // ease-out cúbico: arranca a la misma velocidad que ya llevaba
        decel = { from: rotation, delta, dur: (3 * delta) / SPEED, t0: now };
      }
    }
    if (decel) {
      const t = Math.min((now - decel.t0) / 1000 / decel.dur, 1);
      rotation = decel.from + decel.delta * (1 - Math.pow(1 - t, 3));
      drawWheel();
      if (t >= 1) { resolveDone(); return; }
    } else {
      drawWheel();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    land(id) {
      if (!segments.includes(id)) segments = [...segments, id]; // por si cambió la ruleta mientras giraba
      target = id;
      return done;
    },
    stop() { decel = { from: rotation, delta: 0.0001, dur: 0.01, t0: performance.now() }; },
  };
}

$("spinBtn").addEventListener("click", async () => {
  if (spinning || !current || !segments.length) return;
  spinning = true;
  const { giver, proxy } = current;
  $("spinBtn").disabled = true;
  $("spinBtn").textContent = "Girando…";
  $("backBtn").hidden = true;

  const anim = spinAnimation();
  let receiver;
  try {
    receiver = await store.spin(giver);
  } catch (e) {
    anim.stop();
    spinning = false;
    $("backBtn").hidden = false;
    $("spinBtn").disabled = false;
    $("spinBtn").textContent = "¡Girar!";
    const code = e instanceof SpinError ? e.code : "";
    if (code === "ALREADY") { toast(`${nameOf(giver)} ya giró.`); current = null; show("welcome"); }
    else toast("No se pudo girar. Revisa tu internet e intenta otra vez.", 5000);
    console.error("[intercambio]", e);
    return;
  }

  if (!proxy) setMine({ giver, receiver });
  await anim.land(receiver);
  await new Promise((r) => setTimeout(r, 450));
  spinning = false;
  $("backBtn").hidden = false;
  showResult({ giver, receiver, proxy, returning: false });
  confetti();
});

// ---------------------------------------------------------------- resultado

function showResult(res) {
  lastResult = res;
  current = null;
  $("resultLead").textContent = res.proxy
    ? `A ${nameOf(res.giver)} le toca regalarle a…`
    : res.returning
      ? `${nameOf(res.giver)}, en el sorteo te tocó regalarle a…`
      : "Te toca regalarle a…";
  $("resultName").textContent = nameOf(res.receiver);
  $("resultSecret").textContent = res.proxy
    ? "🤫 Cuéntaselo solo a esa persona."
    : "🤫 Es secreto. ¡No le digas a nadie! Si vuelves a entrar desde este celular, aquí lo vas a ver.";
  // reinicia la animación del nombre
  const who = $("resultName");
  who.style.animation = "none"; void who.offsetWidth; who.style.animation = "";
  show("result");
  $("screen-result").scrollIntoView({ block: "center" });
}

$("resultDone").addEventListener("click", () => {
  const wasProxy = lastResult?.proxy;
  show("welcome");
  if (wasProxy) $("admin").scrollIntoView({ behavior: "smooth" });
});

// ---------------------------------------------------------------- confeti

function confetti() {
  if (REDUCED_MOTION) return;
  const c = $("confetti");
  const g = c.getContext("2d");
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  g.scale(dpr, dpr);
  const colors = ["#b3262e", "#dca33b", "#1d4634", "#2c5a86", "#9e2f68", "#f8f1e4"];
  const parts = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 80,
    y: innerHeight * 0.38,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 15 - 4,
    w: 6 + Math.random() * 6,
    h: 8 + Math.random() * 8,
    rot: Math.random() * TAU,
    vr: (Math.random() - 0.5) * 0.4,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const t0 = performance.now();
  (function tick(now) {
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.38; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.color; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
      g.restore();
    }
    if (now - t0 < 3200) requestAnimationFrame(tick);
    else g.clearRect(0, 0, innerWidth, innerHeight);
  })(t0);
}

// ---------------------------------------------------------------- admin

function renderAdmin() {
  if (!ADMIN_LINK) return;
  $("adminLocked").hidden = isAdmin;
  $("adminOpen").hidden = !isAdmin;
  if (!isAdmin) return;
  if (!pairsWatched) {
    pairsWatched = true;
    store.onPairs((p) => { pairs = p || {}; renderAdmin(); });
  }

  const ids = allIds();
  const { givers } = remaining(data.people, data.state);

  $("proxyList").innerHTML = ids.length < 2
    ? `<li class="muted">Agrega por lo menos 2 nombres para empezar.</li>`
    : givers.length
      ? givers.sort(byName).map((id) => `<li><span>${esc(nameOf(id))}</span>
          <button class="btn primary small" data-proxy="${esc(id)}">Girar por ${esc(nameOf(id))}</button></li>`).join("")
      : `<li class="muted">Todos ya giraron. 🎉</li>`;

  $("peopleList").innerHTML = ids.length
    ? ids.map((id) => {
      const locked = spun(id) || taken(id);
      return `<li><span>${esc(nameOf(id))} <span class="muted">${spun(id) ? "· ya giró" : ""}</span></span>
        <button class="x-btn" data-remove="${esc(id)}" ${locked ? "disabled" : ""}
          aria-label="Quitar a ${esc(nameOf(id))}" title="${locked ? "Ya está en el sorteo" : "Quitar"}">✕</button></li>`;
    }).join("")
    : `<li class="muted">Todavía no hay nadie. Agrega a la familia arriba.</li>`;

  if (document.activeElement !== $("noteInput")) $("noteInput").value = data.settings.note || "";

  const givenIds = Object.keys(pairs).filter((g) => data.people[g]).sort(byName);
  $("pairList").innerHTML = givenIds.length
    ? givenIds.map((g) => `<li><span>${esc(nameOf(g))} → ${revealed.has(g)
      ? `<span class="pair-to">${esc(nameOf(pairs[g]))}</span>`
      : `<span class="muted">••••••</span>`}</span>
        <button class="btn ghost small" data-reveal="${esc(g)}">${revealed.has(g) ? "Ocultar" : "Ver"}</button></li>`).join("")
    : `<li class="muted">Nadie ha girado todavía.</li>`;
}

$("pinBtn").addEventListener("click", unlockAdmin);
$("pinInput").addEventListener("keydown", (e) => { if (e.key === "Enter") unlockAdmin(); });
async function unlockAdmin() {
  const pin = $("pinInput").value.trim();
  if (!pin) return;
  $("pinBtn").disabled = true;
  const ok = await store.claimAdmin(pin);
  $("pinBtn").disabled = false;
  if (!ok) toast("PIN incorrecto.");
  $("pinInput").value = "";
}

$("proxyList").addEventListener("click", (e) => {
  const id = e.target.closest("[data-proxy]")?.dataset.proxy;
  if (id) enterWheel(id, true);
});

$("addBtn").addEventListener("click", addPerson);
$("addInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addPerson(); });
async function addPerson() {
  const name = $("addInput").value.replace(/\s+/g, " ").trim();
  if (!name) return;
  if (allIds().some((id) => norm(nameOf(id)) === norm(name))) { toast(`${name} ya está en la lista.`); return; }
  const { givers, receivers } = remaining(data.people, data.state);
  if (drawStarted() && !isSolvable([...givers, "nuevo"], [...receivers, "nuevo"])) {
    toast("Todos ya giraron. Para agregar a alguien tienes que reiniciar el sorteo.", 5200);
    return;
  }
  try {
    await store.addPerson(name);
    $("addInput").value = "";
    $("addInput").focus();
  } catch (e) { toast("No se pudo agregar."); console.error(e); }
}

$("peopleList").addEventListener("click", async (e) => {
  const id = e.target.closest("[data-remove]")?.dataset.remove;
  if (!id || spun(id) || taken(id)) return;
  const { givers, receivers } = remaining(data.people, data.state);
  if (drawStarted() && !isSolvable(givers.filter((g) => g !== id), receivers.filter((r) => r !== id))) {
    toast("Si quitas a esta persona, al último le quedaría solo su propio nombre. Reinicia el sorteo para quitarla.", 6000);
    return;
  }
  if (!confirm(`¿Quitar a ${nameOf(id)} de la lista?`)) return;
  try { await store.removePerson(id); } catch (err) { toast("No se pudo quitar."); console.error(err); }
});

$("noteBtn").addEventListener("click", async () => {
  try { await store.setNote($("noteInput").value.trim()); toast("Mensaje guardado."); }
  catch (e) { toast("No se pudo guardar."); console.error(e); }
});

$("pairList").addEventListener("click", (e) => {
  const g = e.target.closest("[data-reveal]")?.dataset.reveal;
  if (!g) return;
  revealed.has(g) ? revealed.delete(g) : revealed.add(g);
  renderAdmin();
});

$("resetBtn").addEventListener("click", async () => {
  const n = Object.keys(data.state.spun || {}).length;
  if (!confirm(`Esto borra los ${n} giros que ya se hicieron y todos tendrán que girar de nuevo. Los nombres de la lista se quedan. ¿Seguro?`)) return;
  try {
    await store.resetDraw();
    setMine(null);
    revealed.clear();
    toast("Sorteo reiniciado.");
  } catch (e) { toast("No se pudo reiniciar."); console.error(e); }
});

$("resetDemoBtn").addEventListener("click", () => { setMine(null); store.resetDemo?.(); });

// ---------------------------------------------------------------- arranque

function decorate() {
  const snow = $("snow");
  snow.innerHTML = Array.from({ length: 22 }, (_, i) =>
    `<span style="left:${(i * 47) % 100}%;top:${(i * 31) % 100}%;transform:scale(${0.6 + ((i * 7) % 10) / 12})">✦</span>`).join("");
}

function fail(msg) {
  $("errorText").textContent = msg;
  show("error");
  $("admin").hidden = true;
}

async function start() {
  decorate();
  if (DEMO) {
    $("demoBanner").hidden = false;
    $("resetDemoBtn").hidden = false;
  }
  try {
    store = DEMO ? createDemoStore() : await createFirebaseStore({
      onError(err) {
        console.error("[intercambio]", err);
        fail(ADMIN_LINK
          ? "Firebase no deja leer el sorteo. Falta publicar las reglas nuevas (ver SETUP.md)."
          : "El sorteo todavía no está abierto. Intenta de nuevo en un rato.");
      },
    });
  } catch (e) {
    console.error("[intercambio]", e);
    const authOff = /operation-not-allowed|admin-restricted-operation/.test(e?.code || "");
    fail(ADMIN_LINK && authOff
      ? "Falta activar el inicio de sesión anónimo en Firebase (Authentication → Sign-in method → Anonymous)."
      : "No se pudo conectar. Revisa tu internet y recarga la página.");
    return;
  }

  store.onAdmin((v) => { isAdmin = v; renderAdmin(); });
  let first = true;
  store.onData((d) => {
    data = { people: d.people || {}, settings: d.settings || {}, state: d.state || {} };
    if (first) { first = false; show("welcome"); }
    if (screen !== "error") render();
  });
}

start();
