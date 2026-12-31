# Running AI Executive OS on iPhone (sideload, no paid developer account)

The app is built for iOS with Tauri 2 and shipped as an **unsigned `.ipa`**.
You install it on your iPhone with a **free Apple ID** — no $99/year
developer account required. The trade-off Apple imposes on free accounts:

- The app signature expires after **7 days**. Refresh it by re-sideloading
  (Sideloadly/AltStore/SideStore re-sign in a couple of clicks).
- Free Apple IDs can keep at most **3 sideloaded apps** installed.
- A computer (Windows or Mac) is needed for Sideloadly; AltStore/SideStore
  can refresh over Wi-Fi after the first install.

## 1. Get the build

Run the **iOS (unsigned sideload build)** workflow on GitHub (Actions tab →
*iOS (unsigned sideload build)* → *Run workflow*), or push a `v*` tag.
When it finishes, download the `AI-ExecutiveOS-ios-unsigned` artifact and
unzip it to get `AI-ExecutiveOS-ios-unsigned.ipa`.

## 2. Install on your iPhone

### Option A — Sideloadly (Windows or Mac, simplest)

1. Install [Sideloadly](https://sideloadly.io/) and
   [Apple Devices / iTunes](https://support.apple.com/en-us/118108) (Windows).
2. Connect the iPhone via USB and trust the computer.
3. Open Sideloadly, drag the `.ipa` in, enter your **Apple ID and password**.
   The Apple ID is used only to generate a free signing certificate locally.
   (Use an app-specific password if you have 2FA enabled.)
4. Click **Start**. The app appears on the home screen.
5. On the iPhone: **Settings → General → VPN & Device Management →**
   your Apple ID → **Trust**.

### Option B — SideStore (on-device refresh, no computer after setup)

[SideStore](https://sidestore.io/) (an AltStore fork) can refresh the 7-day
signature on-device over Wi-Fi. Initial installation still needs the
Sideloadly steps above for the SideStore app itself; after that it can also
re-sign AI Executive OS without a computer.

## 3. Every 7 days

The app icon stops launching once the free signature expires. Re-run the
same sideload (Sideloadly) or refresh in AltStore/SideStore — data and
settings are preserved.

## iOS behavior notes

- **Shell tool** and **computer control** (screen capture, mouse/keyboard)
  are unavailable on iOS and return a clear error.
- **MCP stdio servers** cannot be launched (iOS forbids spawning processes).
  HTTP-based MCP or custom HTTP tools work.
- API keys are stored in the iOS **Keychain**.
- The fine-tuned `aeos-executive` local model cannot run on-device; point
  the Ollama provider at a machine on your Wi-Fi (e.g. `http://192.168.x.x:11434`)
  or use a cloud provider (OpenAI/Anthropic).
- Conversations, knowledge base, and workspace files live in the app's
  sandboxed container on-device (SQLite), same as desktop.
