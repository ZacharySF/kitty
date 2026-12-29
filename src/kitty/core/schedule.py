"""`kitty schedule print`: the config that runs discovery (and optionally triage) on a timer.

The tool never installs anything itself. It prints a block I paste into my
home-manager config (NixOS), or a systemd user unit pair / crontab line for any
other Linux. Discovery is polite and cached, so once or twice a day is plenty.

With `with_triage`, each run also applies and sends Anthropic batches, or runs
OpenRouter synchronously. This spends money without asking, so it is opt-in;
every run still stops at max_cost_usd_per_run in config/triage.yaml.

Every run ends with `kitty today --notify`: the digest goes to my phone when
.env sets up ntfy or Telegram, and is just printed to the log otherwise.

With `hourly`, a small run in between reads only kaleb_index: that list learns of a
posting within minutes, and one download is enough to see what is new. It needs the
list's address in config/sources.yaml.
"""

from __future__ import annotations

import shlex
import shutil
from pathlib import Path

#: Default run times: early morning and late afternoon (local time).
DEFAULT_TIMES = ("07:00", "17:00")


def commands(*, with_triage: bool, provider: str = "anthropic") -> list[str]:
    """The commands each scheduled run executes, in order."""
    uv = shutil.which("uv") or "uv"
    steps = [f"{uv} run kitty discover", f"{uv} run kitty refresh --missing-text --limit 100"]
    if with_triage:
        if provider in ("openrouter", "omp"):
            steps.append(f"{uv} run kitty triage --now --yes")
        elif provider == "anthropic":
            steps += [f"{uv} run kitty triage --collect", f"{uv} run kitty triage --batch --yes"]
        else:
            raise ValueError(f"Unsupported triage provider: {provider}")
    steps.append(f"{uv} run kitty today --notify")
    return steps


def hourly_commands() -> list[str]:
    """The small run in between: one list that is quick to read and quick to change."""
    uv = shutil.which("uv") or "uv"
    return [f"{uv} run kitty discover --quick --source kaleb_index", f"{uv} run kitty refresh --missing-text --limit 25"]


def home_manager(root: Path, times: tuple[str, ...] = DEFAULT_TIMES, *, with_triage: bool = False,
                 provider: str = "anthropic", hourly: bool = False) -> str:
    """A home-manager block: a oneshot user service plus a timer, for the full and the hourly run."""
    calendars = " ".join(f'"*-*-* {time}:00"' for time in times)
    starts = " ".join(f'"{step}"' for step in commands(with_triage=with_triage, provider=provider))
    full = f"""# Paste into your home-manager config, then `home-manager switch`.
systemd.user.services.kitty-discover = {{
  Unit.Description = "kitty: find new postings";
  Service = {{
    Type = "oneshot";
    WorkingDirectory = "{root}";
    ExecStart = [ {starts} ];
  }};
}};
systemd.user.timers.kitty-discover = {{
  Unit.Description = "kitty: find new postings on a schedule";
  Timer = {{
    OnCalendar = [ {calendars} ];
    Persistent = true;          # run at login if the machine was off at the time
    RandomizedDelaySec = "10m";
  }};
  Install.WantedBy = [ "timers.target" ];
}};
"""
    if not hourly:
        return full
    quick = " ".join(f'"{step}"' for step in hourly_commands())
    return f"""{full}systemd.user.services.kitty-hourly = {{
  Unit.Description = "kitty: postings of the last hour";
  Service = {{
    Type = "oneshot";
    WorkingDirectory = "{root}";
    ExecStart = [ {quick} ];
  }};
}};
systemd.user.timers.kitty-hourly = {{
  Unit.Description = "kitty: postings of the last hour, every hour";
  Timer.OnCalendar = "*-*-* *:40:00";
  Install.WantedBy = [ "timers.target" ];
}};
"""


def systemd_units(root: Path, times: tuple[str, ...] = DEFAULT_TIMES, *, with_triage: bool = False,
                  provider: str = "anthropic", hourly: bool = False) -> str:
    """Plain systemd user units for ~/.config/systemd/user/."""
    calendars = "\n".join(f"OnCalendar=*-*-* {time}:00" for time in times)
    starts = "\n".join(f"ExecStart={step}" for step in commands(with_triage=with_triage, provider=provider))
    units, timers = f"""# ~/.config/systemd/user/kitty-discover.service
[Unit]
Description=kitty: find new postings

[Service]
Type=oneshot
WorkingDirectory={root}
{starts}

# ~/.config/systemd/user/kitty-discover.timer
[Unit]
Description=kitty: find new postings on a schedule

[Timer]
{calendars}
Persistent=true
RandomizedDelaySec=10m

[Install]
WantedBy=timers.target
""", "kitty-discover.timer"
    if hourly:
        quick = "\n".join(f"ExecStart={step}" for step in hourly_commands())
        timers += " kitty-hourly.timer"
        units += f"""
# ~/.config/systemd/user/kitty-hourly.service
[Unit]
Description=kitty: postings of the last hour

[Service]
Type=oneshot
WorkingDirectory={root}
{quick}

# ~/.config/systemd/user/kitty-hourly.timer
[Unit]
Description=kitty: postings of the last hour, every hour

[Timer]
OnCalendar=*-*-* *:40:00

[Install]
WantedBy=timers.target
"""
    return f"{units}\n# then: systemctl --user daemon-reload && systemctl --user enable --now {timers}\n"


def crontab(root: Path, times: tuple[str, ...] = DEFAULT_TIMES, *, with_triage: bool = False,
            provider: str = "anthropic", hourly: bool = False) -> str:
    """One crontab line per run time and, if asked, one for each hour; every step's output goes to data/discover.log."""
    directory = shlex.quote(str(root)).replace("%", r"\%")

    def line(when: str, steps: list[str]) -> str:
        return f"{when} * * * cd {directory} && ({' && '.join(steps)}) >> data/discover.log 2>&1\n"

    clock = [time.split(":") for time in times]
    full = commands(with_triage=with_triage, provider=provider)
    lines = "".join(line(f"{int(minute)} {int(hour)}", full) for hour, minute in clock)
    return lines + line("40 *", hourly_commands()) if hourly else lines
