# Installation guide

Download the files only from the [release page](https://github.com/OnCloud125252/Spacedesk-Viewer/releases/latest) of this repository.

## Choose the file

| System               | Intel or AMD            | Arm                             |
| -------------------- | ----------------------- | ------------------------------- |
| Windows 10 or later  | `win-x64.exe`           | `win-arm64.exe` (Windows 11)    |
| macOS 13 or later    | `mac-x64.dmg`           | `mac-arm64.dmg` (Apple silicon) |
| Ubuntu, Debian, Mint | `linux-amd64.deb`       | `linux-arm64.deb`               |
| Fedora               | `linux-x86_64.rpm`      | `linux-aarch64.rpm`             |
| Other Linux          | `linux-x86_64.AppImage` | `linux-arm64.AppImage`          |

## Windows

1. Open the `.exe` file.
2. If SmartScreen appears, select **More info**, then **Run anyway**.

The installer needs no administrator rights.

## macOS

1. Open the `.dmg` file and move the app to **Applications**.
2. Open the app, and close the warning.
3. Open **System Settings > Privacy & Security**, and select **Open Anyway**.
4. If macOS asks for access to the local network, allow it. Without it, the app cannot reach the primary PC.

## Linux

Run these commands in the folder that contains the file.

Ubuntu, Debian and Mint:

```sh
sudo apt install ./spacedesk-viewer-*.deb
```

Fedora:

```sh
sudo dnf install ./spacedesk-viewer-*.rpm
```

Other distributions:

```sh
chmod +x spacedesk-viewer-*.AppImage
./spacedesk-viewer-*.AppImage
```

The `.deb` and `.rpm` files add the app to the application menu, and also install the command `spacedesk-viewer`.

## Upgrade

Install the new version over the old one.
This also works from version 1.0.0 with the `.exe` and `.deb` files.

## Remove

| System               | How to remove the app                           |
| -------------------- | ----------------------------------------------- |
| Windows              | **Settings > Apps > Installed apps**            |
| macOS                | Move the app from **Applications** to the Trash |
| Ubuntu, Debian, Mint | `sudo apt remove spacedesk-viewer`              |
| Fedora               | `sudo dnf remove spacedesk-viewer`              |
| AppImage             | Delete the file                                 |

The settings stay in a folder with the name `Viewer for spacedesk (Unofficial)`:

| System  | Folder that contains it         |
| ------- | ------------------------------- |
| Windows | `%APPDATA%`                     |
| macOS   | `~/Library/Application Support` |
| Linux   | `~/.config`                     |
