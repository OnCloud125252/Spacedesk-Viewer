# Viewer for spacedesk (Unofficial)

Use a Windows, macOS or Linux computer as an extra screen for a Windows PC that runs the [spacedesk](https://www.spacedesk.net/) driver.
The app connects over your local network and does not need the internet.

![The start screen with the address field and the settings](docs/start-screen.png)

> [!NOTE]
> This is an independent project.
> It is not affiliated with datronicsoft, the maker of spacedesk.

## Features

- Resolution of this display, or a custom size up to 4096 × 2160
- Full screen
- Adjustable image quality, and 30 or 60 frames per second
- Mouse, keyboard and touch input for the primary PC, see [Known limits](#known-limits)
- Automatic reconnect after a network problem
- Keeps the computer awake during a connection

## Install

1. Install the spacedesk driver on the primary PC, which is the Windows PC whose screen you want to extend.
   Get it from the [spacedesk website](https://www.spacedesk.net/).
2. Download the file for your computer from the [release page](https://github.com/OnCloud125252/Spacedesk-Viewer/releases).

| System                     | The file name ends with                           | Processor            |
| -------------------------- | ------------------------------------------------- | -------------------- |
| Windows 10 or later        | `win-x64.exe`                                     | Intel or AMD         |
| Windows 11                 | `win-arm64.exe`                                   | Arm                  |
| macOS 13 or later          | `mac-arm64.dmg`                                   | Apple silicon        |
| macOS 13 or later          | `mac-x64.dmg`                                     | Intel                |
| Ubuntu, Debian, Linux Mint | `linux-amd64.deb` or `linux-arm64.deb`            | Intel or AMD, or Arm |
| Fedora                     | `linux-x86_64.rpm` or `linux-aarch64.rpm`         | Intel or AMD, or Arm |
| Other Linux distributions  | `linux-x86_64.AppImage` or `linux-arm64.AppImage` | Intel or AMD, or Arm |

### First start

The files have no paid code signature, so Windows and macOS show a warning.
Continue only if you downloaded the file from the release page of this repository.

- **Windows:** if SmartScreen appears, select **More info**, then **Run anyway**.
- **macOS:** open the app once and close the warning.
  Then open **System Settings > Privacy & Security** and select **Open Anyway**.
  Also allow access to the local network when macOS asks.

### Linux

Install the package from the folder that contains it:

```sh
sudo apt install ./spacedesk-viewer-*.deb   # Ubuntu, Debian, Linux Mint
sudo dnf install ./spacedesk-viewer-*.rpm   # Fedora
```

## Use

1. Turn on the spacedesk driver on the primary PC.
2. Type the IP address of the primary PC in the app and select **Connect**.
3. Move the pointer to the top edge to show the toolbar.
   There you can change to full screen, control the primary PC, or disconnect.

Select **Control** to send your mouse and keyboard to the primary PC.
Press <kbd>Esc</kbd> to get them back.
<kbd>F11</kbd> also changes to full screen and back.

If the app cannot connect, check that both computers are on the same network and that the firewall of the primary PC allows TCP port 28252.

## Known limits

- **Encryption:** the connection is not encrypted, so use it only on a network that you trust.
  The app does not support the encryption or the password of the spacedesk driver.
- **Keyboard:** spacedesk driver 2.1.28 and later ignore the keyboard on unencrypted connections.
  The mouse still works.
- **Touch:** spacedesk driver 2.1.34 and later ignore the Touchscreen mode.
  Use the Touchpad mode instead, which is the default.
- **Audio:** the app does not play the sound of the primary PC.

The app was tested with spacedesk driver 2.2.36 and 1.0.75.

## Develop

You need [Node.js](https://nodejs.org/) 22.18 or later and [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm dev
```

| Command                       | Purpose                                                                     |
| ----------------------------- | --------------------------------------------------------------------------- |
| `pnpm mock`                   | Start a mock spacedesk driver on this computer, then connect to `127.0.0.1` |
| `pnpm lint`, `pnpm typecheck` | Check the code                                                              |
| `pnpm test`                   | Run the unit tests                                                          |
| `pnpm test:e2e`               | Test the whole app against the mock driver                                  |
| `pnpm run package`            | Build the installers for this computer into `dist`                          |
| `pnpm benchmark <checkout> .` | Compare the speed and memory use of two built checkouts (needs `ffmpeg`)    |

To make a release, set `version` in `package.json`, and push a tag with the same version, such as `v2.0.0`.
The CI workflow builds and tests all installers, then creates a draft release.

## License

[MIT](LICENSE)

spacedesk is a product of datronicsoft.
Version 2 is a new program and contains no code, logo or font from spacedesk.

Thanks to [Liumeo](https://github.com/eagleoflqj) for the resources behind version 1, and to [clovislfbv](https://github.com/clovislfbv) and [ngminhthanh12a3](https://github.com/ngminhthanh12a3) for their full screen and sleep prevention work.
