# APEX ROADS

An infinite, truly open-world browser driving game inspired by Slow Roads — engineered for **low-end devices**, **manual F1 gear shifting**, **iconic real-world Formula 1 cars**, and **real-time procedural V10 / V8 / V6 Hybrid Web Audio acoustics**.

## Features
- **Truly Open World**: Seamless procedurally generated terrain with Alpine mountains, Coastal plains, Desert dunes, and Sakura hills — plus an endless interconnected highway network. Drive on tarmac or go anywhere off-road!
- **Real F1 Machines**: Choose from 7 iconic cars with distinct liveries, aero (Halo vs Classic), gear ratios, and sound profiles:
  - Ferrari F2004 (3.0L V10 · 19,000 RPM · 7-speed)
  - Red Bull RB19 (1.6L V6 Hybrid · 15,000 RPM · 8-speed)
  - Mercedes W11 (1.6L V6 Hybrid · 15,000 RPM · 8-speed)
  - McLaren MCL38 (1.6L V6 Hybrid · 15,000 RPM · 8-speed)
  - Ferrari SF-24 (1.6L V6 Hybrid · 15,000 RPM · 8-speed)
  - Renault R25 (3.0L V10 · 19,000 RPM · 6-speed)
  - Brawn BGP 001 (2.4L V8 · 18,000 RPM · 7-speed)
- **Manual Shifting & Real Engine Noise**: Real-time Web Audio API synthesis modeling V10/V8/V6 firing orders, turbocharger spool, MGU-K electric whine, exhaust shift pops, downshift blips, rev limiter stutter, tire screech, and wind rush.
- **Deep Customization**: Steering sensitivity, return speed, linearity curve, deadzone, throttle/brake sensitivity, manual/auto-clutch/auto transmission, ABS, TCS, ESC, drift mode, downforce scale, graphics presets (`Ultra Low` to `High`), resolution scaling (`0.5x–1.0x`), draw distance, foliage density, FPS cap, cameras, audio mixers, biomes, time of day, weather, and custom world seeds.

## Controls
| Key | Action |
|-----|--------|
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake / Reverse |
| `A` / `D` or `←` / `→` | Steer |
| `E` / `Shift` / `X` | Upshift |
| `Q` / `Ctrl` / `Z` | Downshift |
| `V` | Clutch (Full Manual mode) |
| `F` / `Space` | DRS |
| `C` | Cycle Camera |
| `T` | Teleport to Nearest Road |
| `R` | Reset Car Upright |
| `G` | Open F1 Garage |
| `P` / `Esc` | Open Settings |
| `M` | Mute / Unmute Audio |

## Running Locally
Because the project uses ES modules, serve it with any static HTTP server (or enable **GitHub Pages** directly from this repo's `main` branch):
```bash
python -m http.server 8080
```
Then open `http://localhost:8080` in your browser.
