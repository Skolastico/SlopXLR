# SlopXLR

**English** · [Português (Portugal)](README.pt-PT.md)

Use the four faders on your **GoXLR Mini** to control music, voice chat, games and individual Windows apps. Adjust your microphone and choose what your audience hears.

**[Download for Windows x64](https://github.com/Skolastico/SlopXLR/releases/latest)** · [Quick start](#quick-start) · [User guide](docs/USER_GUIDE.md) · [What's new](CHANGELOG.md)

![SlopXLR Mixer showing the four physical faders assigned to Microphone, Chat, Music and System, with separate headphone controls.](docs/screenshots/mixer-en.png)

The **Mixer** follows the channels on your device. Select a fader name to change what it controls. The screenshots use example settings.

## Quick start

1. Install the official GoXLR audio driver. Quit the GoXLR App and GoXLR Utility if either is running.
2. Open the [latest release](https://github.com/Skolastico/SlopXLR/releases/latest) and choose **one** download under **Assets**.
   - **Installer** — Run the file ending in `-setup.exe`. This is the easiest option for most people.
   - **Portable** — Extract the entire `-portable.zip` to a folder you can write to, then open `Open.cmd`.
3. Open SlopXLR. Import your existing GoXLR Utility settings when prompted, or start fresh.
4. Choose your device and profile. To switch between English and Portuguese, go to **Settings → Language**.

**Already using SlopXLR?** Check **Settings → Application updates** or follow the [manual upgrade guide](docs/INSTALLATION.md#updates).

**Device support** — Tested on GoXLR Mini. The full-size GoXLR still needs hardware testing. Custom button pages and per-app volume controls are Mini-only.

## Adjust your microphone

Open **Microphone** and drag a point on the graph. Move it left or right to choose a frequency, then up or down to boost or cut it. Select **Save microphone profile** to keep your changes.

![Six-band microphone equaliser with draggable points, a live input meter and a gain slider.](docs/screenshots/microphone-en.png)

## Control each app separately

In **Applications**, assign one app to each fader. In this example, you can turn down Spotify with fader A without changing the volume of Discord on fader D. The button below each fader mutes that app.

![Example assignments for faders A to D, with Spotify, Firefox, VLC and Discord on one page.](docs/screenshots/applications-en.png)

[Learn how to switch into Applications mode](docs/USER_GUIDE.md#entering-and-using-applications-mode).

## Choose what goes to your stream

In **Routing**, each row is an audio source. Check a box to send it to an output. To hear music in your headphones without sending it to your stream, check **Headphones** and leave **Stream Mix** unchecked on the **Music** row.

![Routing grid with Music enabled for Headphones and disabled for Stream Mix.](docs/screenshots/routing-en.png)

## More ways to use the Mini

- **Controls** — Set a button to open a program, switch profiles or run a keyboard shortcut.
- **Sampler** — Add sounds to 12 slots across three banks. Trim a clip without changing the original file.
- **Profiles and files** — Save separate setups for gaming, calls or streaming.

Closing the window keeps the service running, so your buttons and app controls still work. To stop it, quit SlopXLR from the system tray.

Prefer the original interface? Open **Settings → Advanced options → Previous interface**.

## Documentation

- [Installation and migration](docs/INSTALLATION.md) · [User guide](docs/USER_GUIDE.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Comparison with GoXLR Utility](docs/COMPARISON.md) · [Tests and limitations](docs/VALIDATION.md) · [Roadmap](ROADMAP.md)
- [Build and release guide](docs/DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Credits and licenses

[Skolastico](https://github.com/Skolastico) maintains SlopXLR independently of TC Helicon and the original GoXLR Utility team.

- The device service and original interface come from [GoXLR Utility](https://github.com/GoXLR-on-Linux/goxlr-utility) at `49ab4e4`.
- The desktop window comes from [goxlr-utility-ui](https://github.com/FrostyCoolSlug/goxlr-utility-ui) at `e71bb2e`. Its source is in [ui-wrapper](ui-wrapper/).

[License](LICENSE) · [Third-party licenses](LICENSE-3RD-PARTY) · [Window license](ui-wrapper/LICENSE) · [Original README](README-UPSTREAM.md)
