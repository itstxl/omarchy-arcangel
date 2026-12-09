# ArcAngel for Omarchy

A bar widget for [ArcAngel](https://github.com/itstxl/arcangel), the SYCL engine that runs Inkling 2 Mini and Qwen4-35B-A3B on Intel Arc cards. From the bar you set ArcAngel up for your card, switch between the two models, start and stop it, watch its speed, context and card memory, and open a coding agent on it in a folder you choose.

![ArcAngel panel](preview.png)

## Install

```bash
omarchy plugin add https://github.com/itstxl/omarchy-arcangel --enable
```

Open ArcAngel in the bar and choose a model under **Models**. Managed setup checks out the pinned ArcAngel v1.2.1 commit in a fresh private directory under `${XDG_DATA_HOME:-~/.local/share}/arcangel/omarchy-sources/`, verifies the revision and checkout, then runs its installer in a terminal. This applies to upgrades from earlier plugin installs too. The service runs from the resulting directory, so keep the checkout that it uses.

To set up from your own checkout, open a model's setup page and choose **Use an existing checkout…**, then select a recipe. The terminal shows the checkout path and asks you to type `yes` before running its installer. This is also the setup path for a service already using a Docker Compose project. The installer may ask for your password to install packages.

## What it does

- **Two models.** The **Models** section shows Inkling 2 Mini and Qwen4-35B-A3B, marks the selected model, and puts **Switch** beside the other model once its recipe has been saved. Use **Set up** the first time and **Configure** to change the selected model's recipe. The plugin remembers each model's last recipe, so switching uses the files already on disk. It reloads a running service and leaves a stopped service stopped.
- **The recipes for your card.** The panel reads ArcAngel's `cards.tsv` (Inkling) and `cards-qwen4.tsv` (Qwen4) when a checkout is available. Managed setup uses the pinned release's installer. The card is detected the same way `install.sh` detects it. Inkling has two setups per card, and a third with two of the same card:
  - **Full VRAM**: everything on the card, with speculative decoding. This is the fastest setup.
  - **Offload**: a larger quant, with some experts in system RAM. It's slower and needs about 32 GB of RAM, so it isn't offered on machines with less.
  - **Two cards** (experimental): the model split across both cards, a larger quant with more context. It's only offered when the machine has two of the same card; the memory meter then counts both cards.

  Qwen4 has **Q2** (the faster quant) and **Q4** (better answers, about 90% of Q2's speed, 48 GB of RAM recommended). With two of the same card and an existing checkout that supports it, each also comes in an experimental two-card version. A recipe isn't offered on a machine with less RAM than it needs.

  The setup in use is marked, and the others can be switched to with one click (`install.sh --model … --setup …`).
- **Start, Stop, Start at login.** These control the `arcangel` systemd user service. The bar icon is dim while stopped, breathes while the model loads, is lit once the server answers and turns red if the service failed. **Log** follows the service's journal in a terminal.
- **Speed and card readings.** While ArcAngel runs, the panel shows:
  - tok/s of the last answer and since start, plus how many drafted tokens were kept;
  - how much of the context the current conversation uses;
  - card memory in use, from DRM fdinfo;
  - temperature and power, from the card's hwmon.

  The speed figures come from the server's `GET /stats`.
- **Agents.** OpenCode, pi, omp, Crush and Hermes open in a terminal in the folder you pick, pointed at `http://127.0.0.1:8082/v1`. Nothing in their own config is changed: each gets the endpoint through its environment or a config file under `~/.local/state/omarchy/arcangel/agents/`. Right-click the bar icon to open the chosen agent directly. Claude Code and Codex aren't offered, because they need the Anthropic and Responses APIs and ArcAngel serves only OpenAI chat completions.
- **Docker.** When the ArcAngel systemd user service runs a Compose project, **Switch** restores the saved model settings for that project and keeps its other Compose settings. Set up each model once in that project. Containers started outside that service are managed from their original Compose project.

## Requirements

- Omarchy with its shell and bar.
- An Intel Arc card listed in ArcAngel's `cards.tsv`: B570, B580, Pro B50, Pro B60, Pro B70 or a Lunar Lake 140V.
- `jq`, `curl`, `git` and `flock` (from util-linux). The installer brings everything else.
- For speed readings, an ArcAngel server from 2026-11-29 or later (the version with `/stats`).

## From a shell

```bash
bin/omarchy-arcangel snapshot              # what the panel draws, as JSON
bin/omarchy-arcangel setup [--use-checkout] vram|offload|dual|q2|q4|q2-dual|q4-dual
bin/omarchy-arcangel switch inkling|qwen4  # the other model's kept setup, restarted if it ran
bin/omarchy-arcangel start | stop | restart
bin/omarchy-arcangel enable on|off         # start at login
bin/omarchy-arcangel open                  # the chosen agent, in the chosen folder
bin/omarchy-arcangel set agent|folder|repo <value>
bin/omarchy-arcangel log
bin/omarchy-arcangel remove               # the plugin's own state
```

## Remove

```bash
bin/omarchy-arcangel remove          # the plugin's own settings and agent configs (~/.local/state/omarchy/arcangel)
omarchy plugin remove itstxl.arcangel
```

Removing the plugin leaves ArcAngel, its model and its service in place. Run `./uninstall.sh` in the ArcAngel
checkout to remove those too (add `--models` to delete the model).

## Files

| File | Role |
|---|---|
| `bin/omarchy-arcangel` | The backend, one bash file: reads ArcAngel's setup, the service, `/stats` and the card's sensors |
| `Model.js` | Pure functions: the snapshot in, the view out |
| `Panel.qml` | Draws the view and runs the backend's verbs |
| `test/model-test.js` | `node test/model-test.js` exercises panel states and actions |
| `test/backend-test.sh` | `bash test/backend-test.sh` checks setup and switching with isolated service and installer fixtures |

## Credits

The plugin is built on the shape of [0xSero's omarchy-local-ai](https://github.com/0xSero/omarchy-local-ai) (MIT). That includes the bash backend with a `snapshot` verb, the pure view model and the actions as `verb|arg` strings. The contrast-picked tones, the keyboard ring, the agent launch and the in-panel folder browser are adapted from it. Its Docker gateway, recipe registry, weight verification, tailnet sharing and usage counts are left out, because ArcAngel's installer and its systemd service already cover what this plugin needs.

## License

[MIT](LICENSE).
