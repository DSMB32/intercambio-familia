# Intercambio de Regalos · Familia 2026

Página del sorteo: cada quien escoge su nombre, gira la ruleta y le sale a quién le regala.
Usa el mismo Firebase del Vault (`the-vault-c719f`), guardado aparte bajo `intercambio2026`.

## Cómo funciona

- No se arman parejas sino una **cadena**: cada persona da un regalo y recibe uno. Funciona con números pares o impares (mínimo 2 personas).
- En la ruleta solo salen los nombres que todavía no tienen quién les regale. Tu propio nombre nunca sale.
- La página revisa en cada giro que al último no le quede solo su propio nombre.
- Si dos personas giran en el mismo segundo, Firebase acepta un giro a la vez y el otro se repite solo, así que nunca se duplica nadie.
- **Tabla secreta:** todos ven quién ya giró y a quién ya le toca un regalo, pero no quién le regala a quién.
- El resultado se guarda en el celular de cada quien. Si alguien lo olvida, tú lo puedes ver en el panel de admin.

## Ponerlo a funcionar (una vez, unos 5 minutos)

1. **Publica las reglas nuevas.** [Firebase console](https://console.firebase.google.com/) → proyecto **the-vault-c719f** →
   **Realtime Database** → pestaña **Rules** → borra todo y pega lo que está en [`database.rules.json`](database.rules.json) → **Publish**.
   Ese archivo trae las reglas del Vault **sin cambios** y además la parte nueva `intercambio2026`.
   (La copia de `database.rules.json` que está en el repo del Vault también está actualizada, para que no se borren si algún día publicas desde allá.)
2. **Abre la página con `?admin` al final del link** y escribe el PIN de admin (el mismo del Vault).
   Si tu celular ya es admin en el Vault, te deja entrar directo.
3. **Agrega a la familia** en “Lista de la familia”. Puedes seguir agregando gente aunque ya hayan girado algunos, siempre que todavía falte alguien por girar.
4. (Opcional) Escribe un **mensaje para todos**, por ejemplo el presupuesto y la fecha.
5. **Manda el link sin `?admin`** al chat de la familia.

## Los abuelos (o quien no pueda solo)

En el panel de admin, en **Girar por alguien**, toca “Girar por …”. Tú ves el resultado y se lo cuentas a esa persona.
Ese resultado no se guarda en tu celular, así que no se mezcla con el tuyo.

## Probar sin tocar el sorteo real

Abre la página con **`?demo`** (o `?demo&admin` para ver también el panel de admin).
Trae nombres de prueba y todo se queda solo en ese navegador.

## Prueba de la lógica del sorteo

```bash
deno run test/draw.test.mjs
```

Simula miles de sorteos (con gente agregada a medio sorteo) y revisa que nunca se trabe, que nadie se repita y que el reparto sea parejo.

## Límites (para saber)

- Cualquiera puede tocar el nombre de otra persona y girar por ella. La familia tiene que respetar eso; la tabla deja ver quién ya giró.
- Si alguien borra los datos del navegador o cambia de celular, ya no ve su resultado ahí: te lo tiene que preguntar a ti.
- Para quitar a alguien que ya giró o que ya le tocó a alguien, hay que reiniciar el sorteo.
