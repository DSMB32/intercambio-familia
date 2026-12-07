// Corre con:  deno run test/draw.test.mjs   (o node test/draw.test.mjs)
// Simula miles de sorteos (en orden al azar, con gente agregada a medio sorteo)
// y revisa que siempre se pueda terminar, nadie se repita y nadie se toque a sí mismo.
import assert from "node:assert/strict";
import { remaining, pickReceiver, isSolvable } from "../draw.js";

function simulate(n, { addLate = 0, seed = 1 } = {}) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const people = {};
  for (let i = 0; i < n; i++) people["p" + i] = { name: "P" + i };
  const state = { spun: {}, taken: {} };
  const pairs = {};
  let added = 0;
  for (;;) {
    let { givers, receivers } = remaining(people, state);
    if (added < addLate && givers.length > 0 && rand() < 0.3) {
      const id = "late" + added++;
      assert.ok(isSolvable([...givers, id], [...receivers, id]), "agregar a alguien a medio sorteo debe ser seguro");
      people[id] = { name: id };
      continue;
    }
    if (!givers.length) break;
    assert.ok(isSolvable(givers, receivers), "el sorteo nunca debe trabarse");
    const giver = givers[Math.floor(rand() * givers.length)];
    const r = pickReceiver(giver, givers, receivers, rand);
    assert.ok(r, `a ${giver} no le quedó nadie (n=${n}, seed=${seed})`);
    assert.notEqual(r, giver);
    assert.ok(!state.taken[r]);
    state.spun[giver] = true; state.taken[r] = true; pairs[giver] = r;
  }
  const ids = Object.keys(people);
  assert.equal(Object.keys(pairs).length, ids.length);
  assert.equal(new Set(Object.values(pairs)).size, ids.length, "cada quien recibe exactamente un regalo");
  return pairs;
}

let runs = 0;
for (let n = 2; n <= 30; n++) for (let seed = 1; seed <= 400; seed++) { simulate(n, { seed }); runs++; }
for (let seed = 1; seed <= 2000; seed++) { simulate(3 + (seed % 12), { seed, addLate: 1 + (seed % 3) }); runs++; }

// El último nunca se queda solo con su nombre, aunque sea el último nombre libre.
assert.equal(pickReceiver("a", ["a", "b"], ["b", "x"]), "b");
assert.equal(pickReceiver("a", ["a", "b"], ["a", "b"]), "b");
assert.equal(isSolvable(["a"], ["a"]), false);
assert.equal(pickReceiver("a", ["b"], ["a"]), null, "quien ya giró no puede girar otra vez");

// Que sea parejo: con 5 personas, a la primera le puede tocar cualquiera de las otras 4 más o menos igual.
const counts = {};
for (let seed = 1; seed <= 8000; seed++) {
  let s = seed * 7919;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ids = ["a", "b", "c", "d", "e"];
  const r = pickReceiver("a", ids, ids, rand);
  counts[r] = (counts[r] || 0) + 1;
}
for (const k of ["b", "c", "d", "e"]) assert.ok(counts[k] > 1700 && counts[k] < 2300, JSON.stringify(counts));

console.log(`OK: ${runs} sorteos simulados sin trabarse; reparto parejo`, counts);
