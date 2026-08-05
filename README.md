# aeolus-web

La aplicación web del órgano: consola de registros, un teclado en pantalla por
división y entrada Web MIDI.

Aquí **solo hay interfaz**. Todo el audio lo lleva el componente
[aeolus-wasm](../aeolus-wasm), que a su vez envuelve el motor
[libaeolus](../libaeolus). Este repo nunca habla con el AudioWorklet
directamente: usa la clase `AeolusEngine`.

```
libaeolus  ──►  aeolus-wasm  ──►  aeolus-web
 motor C++      componente de     esta aplicación
 + API C        AudioWorklet
```

## Construir y arrancar

```bash
git -c protocol.file.allow=always submodule update --init --recursive
scripts/build.sh --deps            # --deps construye también el componente
python3 -m http.server 8000 --directory dist
```

Luego abre <http://localhost:8000/> y pulsa **Start audio**: el navegador no
permite sonido hasta que hay un gesto del usuario, y ese mismo clic dispara el
permiso de Web MIDI. Tarda unos segundos en arrancar porque el motor genera la
onda de cada tubo.

Sin `--deps` reutiliza el `dist/` que ya tenga el submódulo, que es lo cómodo
mientras se toca solo la interfaz: `scripts/build.sh` tarda un segundo.

> Construir el componente necesita el SDK de Emscripten. Si no lo tienes,
> `scripts/build.sh` sin `--deps` sigue funcionando siempre que
> `vendor/aeolus-wasm/dist/` exista.

## Qué hay en la interfaz

- **Registros** por división, como botones de tirador (encendido = tirado).
- **Un teclado por división**, con la extensión real de cada una: C2–C7 en los
  tres manuales, C2–G4 en el pedal. Se pulsa para sonar, se arrastra para
  glissando, y va con multitáctil. Las teclas se encienden también con lo que
  llega por MIDI.
- **Canal MIDI por división**, porque de fábrica todas escuchan en omni y una
  sola nota haría sonar el órgano entero. Al arrancar se reparten: Manual III
  en 1, II en 2, I en 3, Pedal en 4.
- Reverb (10 respuestas de impulso) con mezcla, volumen, limitador, pánico y
  contador de voces en vivo.
- El **teclado del ordenador** (<kbd>A</kbd>…<kbd>'</kbd>, negras en la fila de
  arriba) toca la división marcada como «keyboard».

## Sobre la caché

`scripts/build.sh` estampa un id de build en `app.js` y se lo pasa al componente
como `version`, que lo añade como `?v=` al processor y al `.wasm`.

**No lo quites.** Sin eso el navegador empareja tan tranquilo un
`aeolus-processor.js` cacheado con un `app.js` nuevo, y el desajuste no aparece
como un error sino como *funciones del motor que faltan* — el síntoma concreto
fue que los teclados decían no tener extensión tocable.

## Licencia

GPL-3.0, heredada de libaeolus.
