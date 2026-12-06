# ArcAngel for Omarchy

A bar widget for [ArcAngel](https://github.com/itstxl/arcangel), the SYCL engine that runs Inkling 2 Mini and Qwen4-35B-A3B on Intel Arc cards. From the bar you set ArcAngel up for your card, switch between the two models, start and stop it, watch its speed, context and card memory, and open a coding agent on it in a folder you choose.

![ArcAngel panel](preview.png)

## Install

```bash
omarchy plugin add https://github.com/itstxl/omarchy-arcangel --enable
```

Open ArcAngel in the bar. If ArcAngel is not installed yet, the panel offers the setups for your card and runs ArcAngel's own `install.sh` in a terminal. It clones ArcAngel into `~/.local/src/arcangel` first if there's no checkout, at a fixed commit (the stable release v1.2.1, checked before anything runs), so a later change to ArcAngel never runs without a new version of this plugin. An existing checkout is used as it is. The installer asks for your password only to install packages. Nothing in the plugin runs as root.

## What it does

- **Two models.** Inkling 2 Mini (Thinking Machines Lab) and Qwen4-35B-A3B (Qwen; its experts stay in system RAM with a cache on the card, so it wants 32 GB of RAM or more). The **Model** section marks the one in use. A model you haven't set up yet shows **Set up ›**, which lists its recipes for your card. `install.sh` keeps a single config, so the plugin keeps a copy of each model's config in `~/.local/state/omarchy/arcangel/models/`; once both are set up, **Switch** swaps the config back in and restarts the service if it was running, with no reinstall. If you run ArcAngel through Docker, its `.env` chooses the model and the panel doesn't switch.
- **The recipes for your card.** The recipes come from ArcAngel's `cards.tsv` (Inkling) and `cards-qwen4.tsv` (Qwen4), so the panel and the installer always agree. The card is detected the same way `install.sh` detects it. Inkling has two setups per card, and a third with two of the same card:
  - **Full VRAM**: everything on the card, with speculative decoding. This is the fastest setup.
  - **Offload**: a larger quant, with some experts in system RAM. It's slower and needs about 32 GB of RAM, so it isn't offered on machines with less.
  - **Two cards** (experimental): the model split across both cards, a larger quant with more context. It's only offered when the machine has two of the same card; the memory meter then counts both cards.

  Qwen4 has **Q2** (the faster quant) and **Q4** (better answers, about 90% of Q2's speed, 48 GB of RAM recommended). With two of the same card, each also comes in a two-card version (experimental; ArcAngel's nightly branch). A recipe isn't offered on a machine with less RAM than it needs.

  The setup in use is marked, and the others can be switched to with one click (`install.sh --model … --setup …`).
- **Start, Stop, Start at login.** These control the `arcangel` systemd user service. The bar icon is dim while stopped, breathes while the model loads, is lit once the server answers and turns red if the service failed. **Log** follows the service's journal in a terminal.
- **Speed and card readings.** While ArcAngel runs, the panel shows:
  - tok/s of the last answer and since start, plus how many drafted tokens were kept;
  - how much of the context the current conversation uses;
  - card memory in use, from DRM fdinfo;
  - temperature and power, from the card's hwmon.

  The speed figures come from the server's `GET /stats`.
- **Agents.** OpenCode, pi, omp, Crush and Hermes open in a terminal in the folder you pick, pointed at `http://127.0.0.1:8082/v1`. Nothing in their own config is changed: each gets the endpoint through its environment or a config file under `~/.local/state/omarchy/arcangel/agents/`. Right-click the bar icon to open the chosen agent directly. Claude Code and Codex aren't offered, because they need the Anthropic and Responses APIs and ArcAngel serves only OpenAI chat completions.
- **Docker.** If you run ArcAngel through its Docker route, the panel sees the server answering, shows its speed and offers Open. Start and Stop stay with Docker.

## Requirements

- Omarchy with its shell and bar.
- An Intel Arc card listed in ArcAngel's `cards.tsv`: B570, B580, Pro B50, Pro B60, Pro B70 or a Lunar Lake 140V.
- `jq`, `curl` and `git`. The installer brings everything else.
- For speed readings, an ArcAngel server from 2026-11-29 or later (the version with `/stats`).

## From a shell

```bash
bin/omarchy-arcangel snapshot              # what the panel draws, as JSON
bin/omarchy-arcangel setup vram|offload|dual|q2|q4|q2-dual|q4-dual   # install.sh for the detected card, in a terminal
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
| `test/model-test.js` | `node test/model-test.js`: every state of the panel |

## Credits

The plugin is built on the shape of [0xSero's omarchy-local-ai](https://github.com/0xSero/omarchy-local-ai) (MIT). That includes the bash backend with a `snapshot` verb, the pure view model and the actions as `verb|arg` strings. The contrast-picked tones, the keyboard ring, the agent launch and the in-panel folder browser are adapted from it. Its Docker gateway, recipe registry, weight verification, tailnet sharing and usage counts are left out, because ArcAngel's installer and its systemd service already cover what this plugin needs.

## License

[MIT](LICENSE).
