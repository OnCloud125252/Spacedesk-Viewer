<div align="center">

# Viewer for spacedesk (Unofficial)

Use a Windows, macOS or Linux computer as an extra screen for a Windows PC that runs spacedesk.

[![Latest release](https://img.shields.io/github/v/release/OnCloud125252/Spacedesk-Viewer)](https://github.com/OnCloud125252/Spacedesk-Viewer/releases/latest) [![CI](https://github.com/OnCloud125252/Spacedesk-Viewer/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/OnCloud125252/Spacedesk-Viewer/actions/workflows/ci.yml)

<img src="docs/start-screen.png" width="720" alt="The start screen, with the address of the primary PC on the left and the picture, input and connection settings on the right">

[Installation](#installation) · [Usage](#usage) · [Limitations](#limitations) · [Contributing](#contributing)

</div>

[spacedesk](https://www.spacedesk.net/) sends the screen of a Windows PC to other devices over your local network.
This app receives that screen.
It is an independent project and is not affiliated with datronicsoft, the maker of spacedesk.

## Highlights

- **Sharp picture.** It uses the full resolution of your display, up to 4096 × 2160, at 30 or 60 frames per second.
- **Full screen.** Press <kbd>F11</kbd>, or let each connection start in full screen.
- **Remote control.** Your mouse and touchscreen control the Windows PC. The keyboard works only with [older drivers](#limitations).
- **Low CPU use.** On an Apple M4 Pro, a 1080p video at 60 frames per second uses about 38 % of one CPU core, and about 1 % while the window is hidden.
- **Automatic reconnect.** After a network problem, it tries to connect again up to 5 times.
- **Works offline.** It needs no internet connection and no account.

## Installation

The Windows PC whose screen you want to extend is the **primary PC**.

1. On the primary PC, install the [spacedesk driver](https://www.spacedesk.net/download/).
2. On the other computer, download the app from the [latest release](https://github.com/OnCloud125252/Spacedesk-Viewer/releases/latest) and install it:

| System               | The file name ends with                                    |
| -------------------- | ---------------------------------------------------------- |
| Windows 10 or later  | `win-x64.exe`                                              |
| macOS 13 or later    | `mac-arm64.dmg` for Apple silicon, `mac-x64.dmg` for Intel |
| Ubuntu, Debian, Mint | `linux-amd64.deb`                                          |
| Fedora               | `linux-x86_64.rpm`                                         |
| Other Linux          | `linux-x86_64.AppImage`                                    |

Windows and macOS show a warning at the first start, because the app has no paid code signature.
The [installation guide](docs/installation.md) shows how to continue.
It also covers Arm computers, upgrades and removal.

## Usage

1. Find the address of the primary PC.
   Open **Command Prompt** on that PC, run `ipconfig`, and look for **IPv4 Address**, such as `192.168.1.10`.
2. Type the address in the app and select **Connect**.

The screen of the primary PC appears in the window.
To choose between a second screen and a copy of the first one, open **Settings > System > Display** on the primary PC.

If the app cannot connect, check that both computers are on the same network, and that the firewall of the primary PC allows TCP port 28252.

### Controls

Move the pointer to the top edge of the window to show the toolbar.

| To                               | Do this                           |
| -------------------------------- | --------------------------------- |
| Control the primary PC           | Select **Control** in the toolbar |
| Get your mouse and keyboard back | Press <kbd>Esc</kbd>              |
| Change to full screen and back   | Press <kbd>F11</kbd>              |

In the default **Touchpad** mode, a touchscreen works like the touchpad of a laptop:

| Gesture                        | Result                 |
| ------------------------------ | ---------------------- |
| Move one finger                | Moves the pointer      |
| Tap with one finger            | Left click             |
| Tap with two fingers           | Right click            |
| Move two fingers up or down    | Scrolls                |
| Tap, then touch again and move | Drags with left button |

## Limitations

- **No encryption.** The picture and your input are not encrypted, so use the app only on a network that you trust. Turn off **Password Protection and Encryption** in the spacedesk driver, because the app does not support it.
- **Keyboard.** spacedesk driver 2.1.28 and later ignore the keyboard on unencrypted connections. The mouse still works.
- **Touchscreen mode.** spacedesk driver 2.1.34 and later ignore it. Keep **Touch mode** on **Touchpad**, which is the default.
- **No sound.** The sound stays on the primary PC.
- **Hidden window.** While the window is minimized or hidden, the picture changes only about once every 2 seconds.
- **No automatic updates.** Look at the [releases](https://github.com/OnCloud125252/Spacedesk-Viewer/releases) for new versions.
- **Tested drivers.** The app was tested with the Windows driver 2.2.36 and 1.0.75, but not with the spacedesk driver for macOS.

If you need the keyboard with a current driver, or sound, use an [official viewer](https://www.spacedesk.net/download/).

## Contributing

Ask questions and report bugs in the [issues](https://github.com/OnCloud125252/Spacedesk-Viewer/issues).
Pull requests are welcome.
[CONTRIBUTING.md](CONTRIBUTING.md) shows how to build and test the app.

Thanks to [Liumeo](https://github.com/eagleoflqj) for the resources behind version 1, and to [clovislfbv](https://github.com/clovislfbv) and [ngminhthanh12a3](https://github.com/ngminhthanh12a3) for their full screen and sleep prevention work.

## License

[MIT](LICENSE)
