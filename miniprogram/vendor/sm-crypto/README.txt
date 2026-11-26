sm-crypto 0.5.9 (JuneAndGreen, MIT), jsbn 1.1.0 (Tom Wu).
Sources: https://github.com/JuneAndGreen/sm-crypto and npm registry tarballs.
sm-crypto SHA512: zJAkvi6TQ0Y0lJJ2p5k/oZq5VQBcOEF/egYAlleaklApVtRHpblDSHvk2V8LxsjbdYd11PaZOWId7zJhfG1xrg==
Local changes: relative .js imports; jsbn unused legacy RNG removed;
sm2/rng.js replaced with a bounded fresh wx.getRandomValues entropy adapter.
No Math.random/clock/ARC4 fallback for encryption. Algorithms remain upstream.
Original licenses are preserved in LICENSE-sm-crypto.txt and LICENSE-jsbn.txt.
