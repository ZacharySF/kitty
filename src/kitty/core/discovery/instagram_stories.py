"""Watched Instagram accounts' live stories, read on a burner account's session.

Opt-in exception, off by default. Stories exist only for signed-in viewers and
Instagram's terms forbid automated collection, so this is the one kitty source
that signs in, and it signs in as a burner account made for it, never the
owner's. `instaloader --login BURNER` writes the session file once; kitty reads
that file, never a password. Instagram bans accounts that look automated, so
the run stays small: the watched accounts only, every Instagram request at
least `min_interval_seconds` apart, no story marked seen, nothing posted.

Some career creators announce openings in stories first (zero2sudo: "I shared
this with my story-notification people first"). A story lasts 24 hours, so a
source that runs less than daily misses some.

Each story frame is an image (a video story's cover image). Claude reads it once
and returns the openings it announces: company, role, location, season and any
application URL printed on it; a frame that announces none gives nothing. The
story's link sticker, when it has one, is the application URL (unwrapped from
Instagram's l.instagram.com redirect) and beats a printed one. What each story
held is kept in data/instagram-stories.json until the story expires, so later
runs neither fetch nor pay for it again. `max_reads` caps the frames read per
run; the rest wait for the next run.

A story missing from one run never closes a job: it expired (complete_snapshot
is False).
"""

from __future__ import annotations

import base64
import json
import pickle
import re
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import parse_qs, urlsplit

import httpx

from kitty.core import keys
from kitty.core.discovery.base import AdapterResult, BoardOutcome, NormalizedJob, summarize_boards
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.text import season_from
from kitty.dates import now, to_iso
from kitty.settings import Settings

NAME = "instagram_stories"
#: Seconds between Instagram requests, at least (sources.yaml may ask for more).
MIN_INTERVAL = 2.0
REQUEST_TIMEOUT = 30
#: The app API's username lookup (the website's web_profile_info answers the app host with 429).
PROFILE = "api/v1/users/{username}/usernameinfo/"
STORIES = "api/v1/feed/reels_media/"
CURRENT_USER = "api/v1/accounts/current_user/"
STORY_URL = "https://www.instagram.com/stories/{account}/{pk}/"
#: Remembers what each story held (and each account's numeric id), under data/.
STATE_FILE = "instagram-stories.json"
#: Frames larger than this are not read.
MAX_IMAGE_BYTES = 8 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
#: Instagram's words for a session it no longer accepts.
SESSION_PROBLEMS = ("feedback_required", "checkpoint_required", "login_required", "challenge_required")
DEFAULTS = {"max_reads": 40, "max_output_tokens": 1500}
#: The frame reader's model when sources.yaml names none, per provider (triage.yaml's by default).
#: omp reads through OMP's auth gateway with its sign-in (kitty.core.triage.omp), so it needs no key.
MODELS = {"anthropic": "claude-haiku-5-5", "openrouter": "anthropic/claude-haiku-5.5", "omp": "claude-haiku-5-5"}
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
#: Input tokens one read costs at most: Claude scales a frame to about 1.15 megapixels (about
#: 1,600 tokens), plus the instructions and the note.
MAX_INPUT_TOKENS_PER_READ = 2500
_USERNAME = re.compile(r"^[A-Za-z0-9._]{1,30}$")


class StopRun(RuntimeError):
    """The run cannot go on: the burner session is unusable, or Claude cannot read frames."""


class AccountProblem(RuntimeError):
    """One watched account could not be read; the others still are."""


# ------------------------------------------------------------------ Instagram


class StoryFeed(Protocol):
    """What the adapter needs from Instagram (tests pass a fake)."""

    def account_id(self, username: str) -> str: ...

    def stories(self, account_id: str) -> list[dict]: ...


class InstaloaderFeed:
    """Instagram's app API on the burner's Instaloader session.

    Instaloader's own story and profile calls use GraphQL queries Instagram
    retired; its `get_iphone_json` (the app API, with the session's bearer
    token) still works, so every call goes through that.
    """

    def __init__(self, user: str, session_file: Path, *, interval: float = MIN_INTERVAL,
                 sleep: Callable[[float], None] = time.sleep,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.user = user
        self.session_file = session_file
        self.interval = interval
        self.sleep = sleep
        self.clock = clock
        self._context: Any = None
        self._last: float | None = None

    def _call(self, path: str, params: dict) -> dict:
        context = self._session()
        if self._last is not None and (wait := self.interval - (self.clock() - self._last)) > 0:
            self.sleep(wait)
        try:
            answer = context.get_iphone_json(path, params)
        except Exception as exc:  # noqa: BLE001 - Instaloader raises several unrelated classes
            raise _classify(exc) from exc
        finally:
            self._last = self.clock()
        if not isinstance(answer, dict):
            raise AccountProblem(f"Instagram's answer to {path} is not a JSON object")
        return answer

    def _session(self) -> Any:
        if self._context is not None:
            return self._context
        try:
            import instaloader
        except ImportError:
            raise StopRun("Instaloader is not installed (pip install instaloader)") from None
        if not self.session_file.is_file():
            raise StopRun(
                f"No Instagram session file at {self.session_file}: run `instaloader --login {self.user}` "
                f"as the burner account and point session_file at the file it writes")
        loader = instaloader.Instaloader(
            quiet=True, download_pictures=False, download_videos=False,
            download_video_thumbnails=False, download_geotags=False, download_comments=False,
            save_metadata=False, compress_json=False, max_connection_attempts=1,
            request_timeout=REQUEST_TIMEOUT)
        try:
            loader.load_session_from_file(self.user, str(self.session_file))
        except (OSError, EOFError, pickle.PickleError, ValueError, TypeError, AttributeError) as exc:
            raise StopRun(f"Instagram session file {self.session_file} is unreadable: {type(exc).__name__}") from None
        self._context = loader.context
        # Instaloader's test_login() uses a retired query; the app API's current_user works.
        current = self._call(CURRENT_USER, {}).get("user") or {}
        if str(current.get("username", "")).lower() != self.user.lower():
            self._context = None
            raise StopRun(
                f"The Instagram session for {self.user} is not signed in (expired or revoked): "
                f"run `instaloader --login {self.user}` again")
        return self._context

    def account_id(self, username: str) -> str:
        user = self._call(PROFILE.format(username=username), {}).get("user") or {}
        if not user.get("pk"):
            raise AccountProblem(f"Instagram has no account named {username}")
        return str(user["pk"])

    def stories(self, account_id: str) -> list[dict]:
        return story_items(self._call(STORIES, {"reel_ids": account_id}), account_id)


def _classify(exc: Exception) -> Exception:
    """Instaloader's error: the session's problem (stop the run) or this account's."""
    text = str(exc)
    kind = type(exc).__name__
    if kind in {"LoginRequiredException", "AbortDownloadException"} or any(word in text for word in SESSION_PROBLEMS):
        return StopRun(f"Instagram refused the session ({kind}): run `instaloader --login` again later")
    cause: BaseException | None = exc
    while cause is not None:
        if type(cause).__name__ == "TooManyRequestsException" or "429 Too Many Requests" in str(cause):
            return StopRun("Instagram rate-limited the session; try again in a few hours")
        cause = cause.__cause__
    if kind == "QueryReturnedNotFoundException":
        return AccountProblem("Instagram has no such account (deleted or renamed)")
    return AccountProblem(f"Instagram: {kind}")


def story_items(answer: dict, account_id: str) -> list[dict]:
    """The story items in a reels_media answer (the app API keys reels by account id)."""
    reels = answer.get("reels")
    if isinstance(reels, dict):
        reel = reels.get(str(account_id)) or {}
        return [item for item in reel.get("items") or [] if isinstance(item, dict)]
    for reel in answer.get("reels_media") or []:
        if isinstance(reel, dict) and str(reel.get("id")) == str(account_id):
            return [item for item in reel.get("items") or [] if isinstance(item, dict)]
    if "reels" in answer or "reels_media" in answer:
        return []                                        # no live stories
    raise AccountProblem("Instagram's stories answer has no reels; the response shape changed")


# ---------------------------------------------------------------- one story


@dataclass(frozen=True)
class Story:
    pk: str
    account: str
    taken_at: str | None          # ISO UTC
    expires_at: str | None        # ISO UTC
    link: str | None              # the link sticker's destination
    link_title: str | None
    image_url: str | None
    caption: str | None           # Instagram's own accessibility caption


def _iso(value: object) -> str | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    return to_iso(datetime.fromtimestamp(value, tz=timezone.utc))


def unwrap_link(url: str) -> str:
    """https://l.instagram.com/?u=<encoded>&e=... -> the encoded destination."""
    parts = urlsplit(url)
    if parts.netloc.lower() in {"l.instagram.com", "l.facebook.com"}:
        target = (parse_qs(parts.query).get("u") or [""])[0]
        if target.startswith(("http://", "https://")):
            return target
    return url


def _sticker(item: dict) -> tuple[str | None, str | None]:
    for sticker in item.get("story_link_stickers") or []:
        link = (sticker or {}).get("story_link") or {}
        if isinstance(link.get("url"), str) and link["url"].startswith(("http://", "https://")):
            return unwrap_link(link["url"]), link.get("link_title") or link.get("display_url")
    for cta in item.get("story_cta") or []:                # older stories' "see more" links
        for link in (cta or {}).get("links") or []:
            url = (link or {}).get("webUri")
            if isinstance(url, str) and url.startswith(("http://", "https://")):
                return unwrap_link(url), None
    return None, None


def _image(item: dict) -> str | None:
    """The largest frame image no wider than 1080 px (a video's cover for a video story)."""
    candidates = [c for c in (item.get("image_versions2") or {}).get("candidates") or []
                  if isinstance(c, dict) and isinstance(c.get("url"), str)]
    if not candidates:
        return None
    fitting = [c for c in candidates if (c.get("width") or 0) <= 1080] or candidates
    return max(fitting, key=lambda c: c.get("width") or 0)["url"]


def parse_story(item: dict, account: str) -> Story | None:
    pk = item.get("pk") or str(item.get("id", "")).split("_")[0]
    if not pk:
        return None
    link, title = _sticker(item)
    caption = item.get("accessibility_caption")
    return Story(str(pk), account, _iso(item.get("taken_at")), _iso(item.get("expiring_at")),
                 link, title, _image(item), caption if isinstance(caption, str) else None)


# ------------------------------------------------------------- reading frames


@dataclass(frozen=True)
class Opening:
    company: str
    role: str
    location: str | None = None
    season: str | None = None
    url: str | None = None
    details: str | None = None


SCHEMA = {
    "type": "object",
    "properties": {
        "openings": {"type": "array", "items": {
            "type": "object",
            "properties": {
                "company": {"type": "string"},
                "role": {"type": "string"},
                "location": {"type": ["string", "null"]},
                "season": {"type": ["string", "null"]},
                "url": {"type": ["string", "null"]},
                "details": {"type": ["string", "null"]},
            },
            "required": ["company", "role", "location", "season", "url", "details"],
            "additionalProperties": False,
        }},
    },
    "required": ["openings"],
    "additionalProperties": False,
}

SYSTEM = """You read one Instagram story frame from a career creator who announces job and internship openings.
List every opening the frame announces as open now: the company and the role, with the location, the season
(e.g. "Summer 2027") and any application URL printed on the frame when it shows them, and one line of other
details it states (pay, deadline, eligibility). Copy only what the frame shows or what the link sticker says;
never guess a company, role or URL. A frame about anything else (a personal update, an ad, a course, a poll,
interview tips) announces no opening: return an empty list."""


class FrameReader(Protocol):
    def read(self, image: bytes, media_type: str, story: Story) -> list[Opening]: ...


class ClaudeFrameReader:
    """Claude's vision on one frame, answering in SCHEMA."""

    def __init__(self, client: Any, model: str, max_output_tokens: int) -> None:
        self.client = client
        self.model = model
        self.max_output_tokens = max_output_tokens

    def read(self, image: bytes, media_type: str, story: Story) -> list[Opening]:
        message = self.client.messages.create(
            model=self.model, max_tokens=self.max_output_tokens, system=SYSTEM,
            messages=[{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media_type,
                                             "data": base64.b64encode(image).decode()}},
                {"type": "text", "text": story_note(story)},
            ]}],
            output_config={"format": {"type": "json_schema", "schema": SCHEMA}},
        )
        text = "".join(block.text for block in message.content if getattr(block, "type", "") == "text")
        return openings_from(json.loads(text))


class OpenRouterFrameReader:
    """The same read through OpenRouter: strict JSON schema, no data collection, no fallbacks."""

    def __init__(self, key: str, model: str, max_output_tokens: int,
                 post: Callable[..., httpx.Response] | None = None) -> None:
        self.key = key
        self.model = model
        self.max_output_tokens = max_output_tokens
        self.post = post or httpx.Client(timeout=REQUEST_TIMEOUT * 2).post

    def read(self, image: bytes, media_type: str, story: Story) -> list[Opening]:
        response = self.post(OPENROUTER_URL, headers={"Authorization": "Bearer " + self.key}, json={
            "model": self.model, "max_tokens": self.max_output_tokens, "stream": False,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": [
                {"type": "image_url", "image_url": {
                    "url": f"data:{media_type};base64,{base64.b64encode(image).decode()}"}},
                {"type": "text", "text": story_note(story)},
            ]}],
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "story_openings", "strict": True, "schema": SCHEMA}},
            "provider": {"data_collection": "deny", "require_parameters": True, "allow_fallbacks": False},
        })
        if response.status_code != 200:
            raise RuntimeError(f"OpenRouter answered HTTP {response.status_code}")
        choice = response.json()["choices"][0]
        if choice.get("finish_reason") != "stop":
            raise RuntimeError("OpenRouter returned an incomplete or refused answer")
        return openings_from(json.loads(choice["message"]["content"]))


def story_note(story: Story) -> str:
    note = f"Story by @{story.account}."
    if story.link:
        note += f" Its link sticker opens {story.link}" + (f' ("{story.link_title}")' if story.link_title else "") + "."
    return note


def openings_from(answer: dict) -> list[Opening]:
    found = []
    for raw in answer.get("openings") or []:
        company, role = str(raw.get("company") or "").strip(), str(raw.get("role") or "").strip()
        if company and role:
            found.append(Opening(company, role, *(_text(raw.get(key)) for key in ("location", "season", "url", "details"))))
    return found


def _text(value: object) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def download(url: str) -> tuple[bytes, str]:
    """A frame image from Instagram's CDN (a signed public URL; no cookies sent)."""
    with httpx.Client(timeout=REQUEST_TIMEOUT, follow_redirects=True) as client:
        with client.stream("GET", url) as response:
            response.raise_for_status()
            media_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
            if media_type not in IMAGE_TYPES:
                raise ValueError(f"the frame is {media_type or 'untyped'}, not an image")
            body = b""
            for chunk in response.iter_bytes():
                body += chunk
                if len(body) > MAX_IMAGE_BYTES:
                    raise ValueError("the frame image is too large")
    return body, media_type


# ------------------------------------------------------------------- state


class StoryState:
    """data/instagram-stories.json: account ids, and each read story's openings until it expires."""

    def __init__(self, path: Path, clock: Callable[[], datetime]) -> None:
        self.path = path
        try:
            data = json.loads(path.read_text())
        except (OSError, ValueError):
            data = {}
        self.ids: dict[str, str] = dict(data.get("accounts") or {})
        current = to_iso(clock())
        self.read: dict[str, dict] = {pk: entry for pk, entry in (data.get("stories") or {}).items()
                                      if (entry.get("expires_at") or "9") > current}

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"accounts": self.ids, "stories": self.read}, indent=1, sort_keys=True))
        temporary.replace(self.path)


# ------------------------------------------------------------------ adapter


def read_options(options: dict, settings: Settings | None) -> dict:
    """The validated options; ValueError names the first bad one."""
    accounts = options.get("accounts")
    if not isinstance(accounts, list) or not accounts or not all(
            isinstance(a, str) and _USERNAME.match(a.strip().lstrip("@")) for a in accounts):
        raise ValueError("accounts must list the Instagram usernames to watch, e.g. [zero2sudo]")
    user = options.get("session_user")
    if not isinstance(user, str) or not _USERNAME.match(user.strip()):
        raise ValueError("session_user must name the burner account `instaloader --login` signed in")
    session = options.get("session_file")
    if session is not None and (not isinstance(session, str) or not session.strip()):
        raise ValueError("session_file must be a path")
    if session:
        path = Path(session).expanduser()
        if not path.is_absolute():
            if settings is None:
                raise ValueError("a relative session_file needs the workspace")
            path = settings.data_dir / path
    else:
        path = Path(f"~/.config/instaloader/session-{user.strip()}").expanduser()
    provider = options.get("provider")
    if provider is not None and provider not in MODELS:
        raise ValueError(f"provider must be one of {', '.join(MODELS)} (default: triage.yaml's)")
    model = options.get("model")
    if model is not None and (not isinstance(model, str) or not model.strip()):
        raise ValueError("model must name a Claude model that reads images")
    values = {"accounts": list(dict.fromkeys(a.strip().lstrip("@").lower() for a in accounts)),
              "session_user": user.strip(), "session_file": path, "provider": provider,
              "model": model.strip() if model else None}
    for key in ("max_reads", "max_output_tokens"):
        value = options.get(key, DEFAULTS[key])
        if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 5000:
            raise ValueError(f"{key} must be a whole number between 1 and 5000")
        values[key] = value
    return values


def cost_bound(options: dict, settings: Settings | None, triage_provider: str) -> tuple[str, float] | None:
    """(model, dollars): a run at its most expensive, every one of `max_reads` frames read with the
    whole output allowance, at the model's list price ($0 on omp, which reads on your Claude
    sign-in). None when the options are invalid or the price table does not know the model (then
    the web app cannot offer the run)."""
    from kitty.core import agent_usage

    try:
        values = read_options(options, settings)
    except ValueError:
        return None
    provider = values["provider"] or triage_provider
    if provider not in MODELS:
        return None
    model = values["model"] or MODELS[provider]
    if provider == "omp":
        return model, 0.0
    per_read = agent_usage.cost(model.replace(".", "-"), input=MAX_INPUT_TOKENS_PER_READ,
                                output=values["max_output_tokens"])
    return None if per_read is None else (model, per_read * values["max_reads"])


def to_jobs(story: Story, openings: list[Opening], observed_at: str) -> list[NormalizedJob]:
    jobs = []
    for index, opening in enumerate(openings):
        url = story.link or opening.url or STORY_URL.format(account=story.account, pk=story.pk)
        details = " ".join(part for part in (opening.details, f"Announced in @{story.account}'s Instagram story.") if part)
        jobs.append(NormalizedJob(
            source=NAME, source_job_id=f"{story.account}:{story.pk}:{index}",
            company=opening.company, title=opening.role, url=url,
            apply_url=story.link or opening.url, location=opening.location,
            description=details, posted_at=story.taken_at,
            season=opening.season or season_from(opening.role, opening.details),
            raw={"story": asdict(story) | {"image_url": None}, "opening": asdict(opening)},
            observed_at=observed_at,
        ))
    return jobs


class InstagramStoriesAdapter:
    name = NAME

    def __init__(self, ctx: DiscoverContext, *, feed: StoryFeed | None = None,
                 reader: FrameReader | None = None,
                 fetch_image: Callable[[str], tuple[bytes, str]] = download,
                 clock: Callable[[], datetime] | None = None) -> None:
        self.ctx = ctx
        self.feed = feed
        self.reader = reader
        self.fetch_image = fetch_image
        self.clock = clock or now

    def _reader(self, options: dict) -> FrameReader:
        if self.reader is not None:
            return self.reader
        provider = options["provider"] or self.ctx.config.triage.provider
        if provider not in MODELS:
            raise StopRun(f"Story frames are read through {', '.join(MODELS)}, not {provider}")
        model = options["model"] or MODELS[provider]
        if provider == "omp":
            from kitty.core.triage import omp

            return ClaudeFrameReader(omp.client(self.ctx.settings.data_dir / "omp-gateway.log"), model,
                                     options["max_output_tokens"])
        name = "ANTHROPIC" if provider == "anthropic" else "OPENROUTER"
        try:
            key = keys.read(self.ctx.settings, name)
        except keys.KeysError as exc:
            raise StopRun(str(exc)) from None
        if not key:
            raise StopRun(f"Reading story frames through {provider} needs its key: kitty keys set {name}")
        if provider == "openrouter":
            return OpenRouterFrameReader(key, model, options["max_output_tokens"])
        import anthropic
        return ClaudeFrameReader(anthropic.Anthropic(api_key=key), model, options["max_output_tokens"])

    def fetch(self, since: datetime | None) -> AdapterResult:
        source = self.ctx.config.sources.sources.get(self.name)
        stats: dict = {"complete_snapshot": False, "stories": 0, "read": 0, "remembered": 0,
                       "not_read": 0, "unreadable": 0}
        try:
            options = read_options(source.options if source else {}, self.ctx.settings)
        except ValueError as exc:
            return AdapterResult([], "error", str(exc), stats=stats)
        if self.ctx.settings is None and self.feed is None:
            return AdapterResult([], "error", "no workspace settings", stats=stats)
        interval = max(MIN_INTERVAL, source.min_interval_seconds if source else MIN_INTERVAL)
        feed = self.feed or InstaloaderFeed(options["session_user"], options["session_file"], interval=interval)
        state = StoryState((self.ctx.settings.data_dir if self.ctx.settings else Path(".")) / STATE_FILE, self.clock)
        observed_at = to_iso(self.clock())
        jobs: list[NormalizedJob] = []
        boards: list[BoardOutcome] = []
        reads_left = options["max_reads"]
        reader: FrameReader | None = None
        try:
            for account in options["accounts"]:
                try:
                    if account not in state.ids:
                        state.ids[account] = feed.account_id(account)
                    stories = [s for s in (parse_story(item, account) for item in feed.stories(state.ids[account])) if s]
                except AccountProblem as exc:
                    boards.append(BoardOutcome(account, "error", 0, str(exc)))
                    continue
                found = 0
                for story in stories:
                    stats["stories"] += 1
                    if story.pk in state.read:
                        stats["remembered"] += 1
                    elif reads_left <= 0:
                        stats["not_read"] += 1
                        continue
                    elif not story.image_url:
                        stats["unreadable"] += 1
                        continue
                    else:
                        reader = reader or self._reader(options)
                        try:
                            image, media_type = self.fetch_image(story.image_url)
                        except (httpx.HTTPError, ValueError):
                            stats["unreadable"] += 1
                            continue
                        try:
                            openings = reader.read(image, media_type, story)
                        except Exception as exc:  # noqa: BLE001 - key, billing, refusal, bad JSON: all stop the run
                            raise StopRun(f"Claude could not read a story frame: {type(exc).__name__}: {str(exc)[:200]}") from exc
                        reads_left -= 1
                        stats["read"] += 1
                        state.read[story.pk] = {"expires_at": story.expires_at,
                                                "openings": [asdict(o) for o in openings]}
                    story_jobs = to_jobs(story, [Opening(**o) for o in state.read[story.pk]["openings"]], observed_at)
                    found += len(story_jobs)
                    jobs.extend(story_jobs)
                boards.append(BoardOutcome(account, "ok", found))
        except StopRun as exc:
            state.save()
            return AdapterResult(jobs, "partial" if jobs else "error", str(exc), stats=stats, boards=boards)
        state.save()
        status, error = summarize_boards(boards)
        if stats["not_read"] and status == "ok":
            status, error = "partial", f"{stats['not_read']} stories wait for the next run (max_reads)"
        return AdapterResult(jobs, status, error, stats=stats, boards=boards)
