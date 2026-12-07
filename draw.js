// Lógica del sorteo, sin nada de pantalla ni de Firebase, para poder probarla sola.
//
// No se arman parejas, se arma una cadena: cada persona le regala a una y recibe de una.
// Por eso funciona igual con números pares o impares.
//
// "givers"    = quienes todavía no han girado.
// "receivers" = quienes todavía no tienen quién les regale.
// Siempre hay la misma cantidad de los dos, porque cada giro quita uno de cada lista.

export function remaining(people, state) {
  const ids = Object.keys(people || {});
  const spun = state?.spun || {};
  const taken = state?.taken || {};
  return {
    givers: ids.filter((id) => !spun[id]),
    receivers: ids.filter((id) => !taken[id]),
  };
}

// Los nombres que se pintan en la ruleta de esta persona (nunca ella misma).
export function wheelOptions(giver, receivers) {
  return receivers.filter((r) => r !== giver);
}

// Escoge a quién le toca a `giver`.
// El único caso delicado es cuando quedan 2 por girar: si el otro que falta todavía no tiene
// quién le regale, este giro TIENE que ser para él. Si no, al último le quedaría solo su propio nombre.
export function pickReceiver(giver, givers, receivers, rand = Math.random) {
  if (!givers.includes(giver)) return null;
  let options = wheelOptions(giver, receivers);
  if (givers.length === 2) {
    const other = givers.find((g) => g !== giver);
    if (receivers.includes(other)) options = [other];
  }
  if (!options.length) return null;
  return options[Math.floor(rand() * options.length)];
}

// ¿Se puede terminar el sorteo desde aquí? Solo se traba si queda una persona por girar
// y el único nombre libre es el suyo.
export function isSolvable(givers, receivers) {
  if (givers.length !== receivers.length) return false;
  return !(givers.length === 1 && givers[0] === receivers[0]);
}
