// Dónde se guarda el sorteo.
// - Firebase (el mismo proyecto del Vault, bajo "intercambio2026"): lo que usa la familia.
// - Demo (?demo en el link): todo en este navegador, para probar sin tocar el sorteo real.
//
// Las dos versiones ofrecen lo mismo:
//   onData(cb)       -> { people, settings, state } cada vez que algo cambia
//   onAdmin(cb)      -> true/false
//   spin(giverId)    -> id de a quién le tocó (ya guardado)
//   claimAdmin(pin), addPerson(name), removePerson(id), resetDraw(), setNote(text), onPairs(cb)

import { remaining, pickReceiver } from "./draw.js";

const ROOT = "intercambio2026";
const MAX_TRIES = 6;

export class SpinError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Cada giro intenta guardarse; si alguien más giró en el mismo segundo, el guardado se rechaza
// (el contador "count" ya cambió) y se vuelve a intentar con los datos nuevos.
async function spinWith(giver, readFresh, commit) {
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const { people, state } = await readFresh();
    if (!people[giver]) throw new SpinError("NOT_FOUND");
    if (state.spun?.[giver]) throw new SpinError("ALREADY");
    const { givers, receivers } = remaining(people, state);
    const receiver = pickReceiver(giver, givers, receivers);
    if (!receiver) throw new SpinError("NO_OPTIONS");
    try {
      await commit(giver, receiver, (state.count || 0) + 1);
      return receiver;
    } catch (e) {
      if (attempt === MAX_TRIES - 1) throw e;
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 350));
    }
  }
}

function spinPaths(giver, receiver, count) {
  return {
    [`state/spun/${giver}`]: true,
    [`state/taken/${receiver}`]: true,
    [`state/count`]: count,
    [`pairs/${giver}`]: receiver,
  };
}

function newId() {
  return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---------------------------------------------------------------- Firebase

const firebaseConfig = {
  apiKey: "AIzaSyBOXqKMTAKjv3InmzIgvJPGrMS45wci7go",
  authDomain: "the-vault-c719f.firebaseapp.com",
  databaseURL: "https://the-vault-c719f-default-rtdb.firebaseio.com",
  projectId: "the-vault-c719f",
  storageBucket: "the-vault-c719f.firebasestorage.app",
  messagingSenderId: "553364033327",
  appId: "1:553364033327:web:691a4a21cb171d733b9bda",
};

export async function createFirebaseStore({ onError }) {
  const V = "11.4.0";
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const { getDatabase, ref, onValue, get, update, set, remove } =
    await import(`https://www.gstatic.com/firebasejs/${V}/firebase-database.js`);
  const { getAuth, signInAnonymously, onAuthStateChanged } =
    await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);

  const app = initializeApp(firebaseConfig);
  const db = getDatabase(app);
  const auth = getAuth(app);
  const r = (path) => ref(db, path ? `${ROOT}/${path}` : ROOT);

  // Cada visitante recibe un ID invisible (inicio de sesión anónimo), igual que en el Vault.
  // Como esta página vive en el mismo dominio que el Vault, tu celular ya es admin si lo era allá.
  const user = await new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, (u) => {
      if (u) { stop(); resolve(u); }
      else signInAnonymously(auth).catch((e) => { stop(); reject(e); });
    });
  });

  const data = { people: {}, settings: {}, state: {} };
  const dataListeners = [];
  const loaded = new Set();
  const emit = () => { if (loaded.size === 3) dataListeners.forEach((cb) => cb({ ...data })); };
  for (const key of ["people", "settings", "state"]) {
    onValue(r(key), (snap) => { data[key] = snap.val() || {}; loaded.add(key); emit(); },
      (err) => onError?.(err));
  }

  let isAdmin = false;
  const adminListeners = [];
  onValue(ref(db, `admins/${user.uid}`), (snap) => {
    isAdmin = snap.exists();
    adminListeners.forEach((cb) => cb(isAdmin));
  }, () => adminListeners.forEach((cb) => cb(false)));

  return {
    kind: "firebase",
    onData(cb) { dataListeners.push(cb); emit(); },
    onAdmin(cb) { adminListeners.push(cb); cb(isAdmin); },

    spin(giver) {
      return spinWith(
        giver,
        async () => {
          const [people, state] = await Promise.all([get(r("people")), get(r("state"))]);
          return { people: people.val() || {}, state: state.val() || {} };
        },
        (g, rcv, count) => update(r(), spinPaths(g, rcv, count)),
      );
    },

    // Firebase misma revisa el PIN (el mismo de admin del Vault, guardado en config/adminPin).
    async claimAdmin(pin) {
      const attempts = /^\d+$/.test(pin) ? [pin, Number(pin)] : [pin];
      for (const value of attempts) {
        try { await set(ref(db, `admins/${user.uid}`), value); return true; } catch (e) { }
      }
      return false;
    },
    addPerson(name) { return set(r(`people/${newId()}`), { name }); },
    removePerson(id) { return remove(r(`people/${id}`)); },
    resetDraw() { return update(r(), { state: null, pairs: null }); },
    setNote(note) { return set(r("settings/note"), note || null); },
    onPairs(cb) { return onValue(r("pairs"), (s) => cb(s.val() || {}), () => cb({})); },
  };
}

// ---------------------------------------------------------------- Demo (solo este navegador)

const DEMO_KEY = "intercambio2026-demo";
const DEMO_PEOPLE = ["Abuela Rosa", "Abuelo Tono", "Tía Marta", "Tío Jorge", "Sofía", "Andrés", "Lucía"];

export function createDemoStore() {
  const load = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(DEMO_KEY));
      if (saved) return saved;
    } catch (e) { }
    const people = {};
    DEMO_PEOPLE.forEach((name, i) => { people[`demo${i}`] = { name }; });
    return { people, settings: { note: "🎁 Esto es una prueba. Nada de lo que hagas aquí cuenta." }, state: {}, pairs: {} };
  };
  let db = load();
  const listeners = { data: [], pairs: [] };
  const fire = () => {
    listeners.data.forEach((cb) => cb({ people: db.people, settings: db.settings, state: db.state }));
    listeners.pairs.forEach((cb) => cb(db.pairs));
  };
  const save = () => { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); fire(); };
  window.addEventListener("storage", (e) => { if (e.key === DEMO_KEY) { db = load(); fire(); } });

  const clone = (x) => JSON.parse(JSON.stringify(x));

  return {
    kind: "demo",
    onData(cb) { listeners.data.push(cb); cb({ people: db.people, settings: db.settings, state: db.state }); },
    onAdmin(cb) { cb(true); },
    spin(giver) {
      return spinWith(
        giver,
        async () => ({ people: clone(db.people), state: clone(db.state) }),
        async (g, rcv, count) => {
          // Mismas reglas que Firebase: el contador debe avanzar de uno en uno y nadie se repite.
          if (count !== (db.state.count || 0) + 1 || db.state.taken?.[rcv] || db.state.spun?.[g]) {
            throw new Error("conflict");
          }
          db.state.spun = { ...db.state.spun, [g]: true };
          db.state.taken = { ...db.state.taken, [rcv]: true };
          db.state.count = count;
          db.pairs = { ...db.pairs, [g]: rcv };
          save();
        },
      );
    },
    async claimAdmin() { return true; },
    async addPerson(name) { db.people = { ...db.people, [newId()]: { name } }; save(); },
    async removePerson(id) { const p = { ...db.people }; delete p[id]; db.people = p; save(); },
    async resetDraw() { db.state = {}; db.pairs = {}; save(); },
    async setNote(note) { db.settings = { ...db.settings, note }; save(); },
    onPairs(cb) { listeners.pairs.push(cb); cb(db.pairs); return () => { }; },
    resetDemo() { localStorage.removeItem(DEMO_KEY); db = load(); fire(); },
  };
}
