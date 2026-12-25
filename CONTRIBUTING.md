# Contributing

Report bugs and ask questions in the [issues](https://github.com/OnCloud125252/Spacedesk-Viewer/issues).
For a bug, name your system, the version of the app, and the version of the spacedesk driver.

## Set up

You need [Node.js](https://nodejs.org/) 22.18 or later and [pnpm](https://pnpm.io/) 12.

```sh
git clone https://github.com/OnCloud125252/Spacedesk-Viewer.git
cd Spacedesk-Viewer
pnpm install
pnpm dev
```

You do not need a Windows PC.
Run `pnpm mock` in a second terminal to start a mock spacedesk driver, then connect the app to `127.0.0.1`.

## Commands

| Command                             | Purpose                                           |
| ----------------------------------- | ------------------------------------------------- |
| `pnpm lint`                         | Check the code style                              |
| `pnpm format`                       | Fix the code style                                |
| `pnpm typecheck`                    | Check the types                                   |
| `pnpm test`                         | Run the unit tests                                |
| `pnpm test:e2e`                     | Build the app and test it against the mock driver |
| `pnpm run package`                  | Build the installers for your system into `dist`  |
| `pnpm benchmark <other-checkout> .` | Compare the speed and memory use of two versions  |

The end-to-end tests open windows that can take the focus.
The benchmark needs `ffmpeg`, an unlocked screen, and a build in `<other-checkout>`.

## Code layout

| Folder         | Content                                                    |
| -------------- | ---------------------------------------------------------- |
| `src/main`     | The connection to the driver, the settings, and the window |
| `src/preload`  | The bridge between the main process and the page           |
| `src/renderer` | The page: the start screen, the picture, and the input     |
| `src/shared`   | Types and settings that all parts use                      |
| `tests`        | The unit tests, the end-to-end tests, and the mock driver  |
| `benchmarks`   | The comparison of two versions                             |

## Pull requests

CI runs the tests on Linux, Windows and macOS.
It also builds the installers for Intel, AMD and Arm computers, installs one on each, and connects it to the mock driver.

## Releases

1. Set `version` in `package.json` and merge the change into `main`.
2. Push a tag with the same version, such as `v2.1.0`.
3. CI creates a draft release with all installers. Check it, then publish it.
