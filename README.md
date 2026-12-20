# Golf Cart Riot

A 3D browser game. Drive a golf cart round a car park and crash it as hard as
you can. The driver is a crash-test dummy; hit something solid and it leaves
the cart as a ragdoll. You score for how far it flies, how long it tumbles and
how much you wreck.

## Controls

| Key | Action |
| --- | --- |
| W / Up | Accelerate |
| S / Down | Brake, then reverse |
| A D / Left Right | Steer |
| Shift / Space | Turbo (rockets; the tank refills when you let go) |
| H | Horn |
| R | Start the run again |
| M | Sound on / off |
| Space | Next run (on the score card) |

Click the page first so it has keyboard focus.

On a phone or tablet, on-screen controls appear instead: a steering pad on the
left, Go / Brake / Turbo on the right, and restart, horn and sound buttons at
the top. Hold the phone sideways. They only show on touch devices; add
`?touch=1` to the address to try them on a desktop.

## Bonuses

- Fly the dummy through a hoop: +750 (the cart itself: +500)
- Dummy comes to rest on a putting green: +500, or right by the pin: +2500
- Crash with the rockets lit: +300. Crash while airborne: +300
- Send 16 hot dogs flying: +300

## Running it

Static files, no build step. It uses ES modules, so it must be served over
http rather than opened from disk:

    python3 -m http.server 8000

then open http://localhost:8000. On GitHub Pages, publish the folder as is.

three.js, cannon-es (physics) and the display font load from a CDN. All
models, textures and sounds are generated in code.

## Layout

- `index.html`, `css/style.css` - page and HUD
- `js/main.js` - game loop, camera, scoring, input
- `js/cart.js` - the player's cart
- `js/dummy.js` - the dummy and its ragdoll
- `js/lot.js` - the car park and everything in it
- `js/models.js` - meshes and canvas textures
- `js/audio.js` - synthesised sound
- `js/physics.js` - physics world set-up

## License

MIT. Copyright (c) 2026 Shane Larson, Grizzly Peak Software. See [LICENSE](LICENSE).

three.js and cannon-es are loaded from a CDN under their own MIT licenses; the
Anton font is under the SIL Open Font License.
