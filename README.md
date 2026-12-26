# Salty Horizon — True 3D Pirate Adventure

A stylized low-poly **True 3D** browser-based pirate adventure inspired by **Salty Seas** and **Sea of Thieves**, powered by **Three.js**, **Express**, and **Socket.io**.

## Features
- **Vibrant True 3D Ocean World:** Animated vertex-wave ocean with shallow turquoise shores, sea-foam rings, low-poly islands, wooden docks, Royal Navy stone forts, drifting clouds, wind streaks, and a lightweight day/night cycle.
- **4 Progressive 3D Ship Classes:** Upgrade visually and statistically from **Sloop → Brigantine → Galleon → Man-o'-War** with more masts, larger sails, crow's nests, glowing lanterns, and broader cannon volleys.
- **Seamless On-Foot Mode:** Drop anchor near any island, dock, or port and press `F` (or tap **Leave**) to explore on foot, climb hills, walk on your ship's deck, dig up buried **X-Marks-the-Spot** treasure chests, carry them back to your ship or straight to the Merchant NPC for a **+15% on-foot bonus**, and jump/swim back aboard!
- **Naval Combat & Fleet AI:** Wind-affected sailing, broadside volleys (`Round Shot`, `Chainshot`, `Firebomb`), ramming damage, smoke/splash/splinter particles, quick repair, **Merchant Cargo Ships**, **Pirate Raiders**, **Royal Navy Patrols/Hunters**, and **Fort Cannons**.
- **Real-Time Multiplayer + Seamless Single-Player Fallback:** Syncs ships, on-foot pirates, cannonballs, loot, treasure cooldowns, clans, and leaderboards via Socket.io. If no server is running (e.g., hosted statically), named AI rival captains automatically fill the seas and leaderboard.
- **Cross-Platform (Desktop, Chromebook, Phone & Tablet):** Auto-detected multi-touch virtual joystick & action buttons, smooth camera orbit/zoom, and `Eco / Auto / High` graphics settings.

## Quick Start (Desktop / Chromebook / Local)

```bash
npm install
npm start
```

Then open **http://localhost:3000** in Chrome, Safari, Edge, or Firefox.

> **Verify syntax anytime:** `npm run check`

## Playing on Mobile (Phone / Tablet) or Another Chromebook

1. Start the server on your computer (`npm start`). It binds to `0.0.0.0:3000`.
2. Find your computer's local Wi-Fi IP address:
   - **Windows:** `ipconfig` → look for *IPv4 Address* (e.g. `192.168.1.42`)
   - **macOS / Linux:** `ifconfig` or `hostname -I`
   - **Chromebook (Linux Crostini):** check *Settings → Network → Wi-Fi* or run `hostname -I`
3. On your phone, tablet, or second Chromebook connected to the **same Wi-Fi network**, open:
   `http://<YOUR-LAN-IP>:3000` (example: `http://192.168.1.42:3000`).
4. Touch controls (left virtual floating joystick + right action buttons) auto-appear on touchscreens! You can also toggle them anytime under **Settings (⚙️)**.

## Playing Solo Without Node.js

Because Three.js is bundled cleanly inside `public/vendor/three/`, serving `public/` with any static HTTP server automatically runs the full game in **Single-Player Fleet** mode with AI rivals:

```bash
python3 -m http.server 8080 --directory public
```

Open `http://localhost:8080`.

## Controls

| Action | Desktop / Chromebook | Mobile / Touch |
|---|---|---|
| Sail / Move | `WASD` or Arrow Keys | Left floating joystick |
| Fire Port / Starboard | `Q` / `E` or Left / Right Click | `Port` / `Stbd` buttons |
| Disembark / Board / Dig / Talk | `F` | `Leave` / `Board` / `Dig / Use` |
| Jump (On Foot) | `Space` | `Jump` button |
| Anchor | `Shift` or `X` | `Drop` button |
| Quick Repair / Bail | `R` | `Fix` button |
| Ammo (`Round` / `Chain` / `Fire`) | `1` / `2` / `3` | Ammo cycle button |
| Orbit / Zoom Camera | Drag mouse / Scroll wheel | Drag anywhere on open screen |

## Deploy Online for Mobile & Friends

### Full Multiplayer (Free on Render)
1. Push this repository to GitHub.
2. Go to [Render](https://render.com) → **New → Blueprint** (or **New → Web Service**) and select your GitHub repo.
3. Render automatically reads [render.yaml](render.yaml):
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Health Check: `/api/health`
4. Open the generated `https://...onrender.com` URL on any phone, tablet, or Chromebook and tap **Add to Home Screen** for fullscreen landscape play!

### Docker / Railway / Fly.io
Use the included [Dockerfile](Dockerfile) (`npm ci --omit=dev`, exposes port `3000`, reads `PORT` automatically).

### Instant Solo Mode (Static Hosting — No Server Needed)
Upload only the **`public/`** folder (or `salty-horizon-solo-public.zip`) to **Netlify Drop** (`app.netlify.com/drop`), **GitHub Pages**, or **Cloudflare Pages**. Three.js is bundled inside `public/vendor/three/`, and the game automatically launches in **Single-Player Fleet** mode with AI rivals.

