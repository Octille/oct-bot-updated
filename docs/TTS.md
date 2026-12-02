# TTS mode

Spec approved 2026-12-02; built on the `tts` branch.

## 1. Modes

The server's single voice connection (one Lavalink player) is in one of two modes: `music` or `tts`.

| Action | Result |
|---|---|
| `/join` | Joins in **TTS mode** |
| `/play` | Switches to **music mode**; the pending TTS queue is cleared. In TTS mode this follows the `/leave` rule (whoever started TTS mode, someone alone with the bot, or Manage Channels); anyone else gets a private refusal |
| `/tts on` | Switches to TTS mode. When music is playing, the `/leave` rule applies (whoever started the music, someone alone with the bot, or Manage Channels) |
| `/tts off` | Leaves TTS mode (the `/leave` rule). The bot stays connected and the music idle timer starts |

- **Panel:** TTS mode posts a small panel: "🗣️ TTS mode · reading #channel", with a Leave button and a "use `/play` for music" hint. The music panel gets a "🎵 Music mode" line.
- **Voice channel status:** "🗣️ TTS mode", set through the existing `voiceStatus.ts` rules (never overwrites someone else's status; cleared on leave).
- **Auto-leave:** both modes leave immediately when everyone leaves (`checkAlone`, unchanged). TTS mode has no quiet timeout: it stays as long as people are in the channel.
- **Music hooks:** TTS clips are tagged `userData.tts`, and every music hook ignores them or is gated off in TTS mode:
  - `trackStart` (panel, history, now-playing status)
  - `queueEnd` (panel retire)
  - `playerQueueEmptyEnd`
  - `onEmptyQueue.destroyAfterMs`
  - `scheduleIdleLeave`
  - `refreshTick`
  - suggestions

  Without this gating, TTS mode would leave by itself after `idleLeaveMs`.

## 2. Automatic TTS

A message is read aloud only if **all** of these hold. Otherwise its content is ignored at once, never logged and never passed to `logError`.

1. TTS is on for the server, the bot is connected, and it's in TTS mode.
2. The message is in an allowed channel: by default the bot's voice channel's own text chat, or the channels an admin set in `/settings`.
3. The author is in the bot's voice channel, isn't a bot, and hasn't opted out.
4. The message isn't skipped. Skipped:
   - messages starting with `//`, or with a common bot prefix (`! $ ; % ? .`) directly followed by a letter
   - code blocks
   - empty messages, and messages with only attachments or stickers

**Cleaning:**
- links → "a link"
- user, role and channel mentions → their names (they come with the message, no Members intent needed)
- custom emoji → their name
- spoilers → "spoiler"
- 3 or more repeated letters → one ("noooo" → "no")
- cut at ~200 characters

**Speaker name:** "oct said, …" is added when the speaker changes, or when the same speaker talks again after 30 s or more.

**Limits:**
- Per user: 1 message every 3 s; extra messages are dropped.
- Per server queue: at most 5 clips. When the queue is full, the oldest waiting clip is dropped. Clips that waited more than 20 s are dropped.
- Synthesis: at most 2 clips at once across all servers.
- If Piper is down, TTS is skipped quietly; one note in the panel at most every 10 minutes.

**Bad-word filter:** optional, off by default. Uses a short built-in list, and matching words are read as "beep".

## 3. Commands and settings

- `/tts on` / `/tts off` switch the mode (§1).
- `/tts me off|on` sets the personal opt-out (global, stored on the user).
- `/tts voice <choice>` picks a voice (stored on the user). Only voices whose model and dataset licences allow commercial use:

  | Choice | Piper voice | Dataset licence |
  |---|---|---|
  | Female (US) | `en_US-ljspeech-medium` | Public domain (LJ Speech) |
  | Male (US) | `en_US-joe-medium` | CC0 (OHF-Voice voice-datasets) |
  | British | `en_GB-cori-medium` | CC BY 4.0 (Hi-Fi Multi-Speaker English TTS Dataset, NVIDIA): attribution below |

  The models themselves are MIT ([rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices), pinned revision in `piper/Dockerfile`). Rejected for non-commercial or unclear licences: lessac, ryan, hfc_female/male, semaine (NC), alan (all rights reserved), amy and jenny_dioco (unclear).

  *Attribution* (also shown in the `/tts voice` reply when British is picked): the British voice is trained on the Hi-Fi Multi-Speaker English TTS Dataset by Bakhturina, Lavrukhin, Ginsburg and Zhang (NVIDIA), CC BY 4.0, https://www.openslr.org/109/.
- `/tts say <text>` reads the text through the same cleaning and limits. If the bot isn't connected, it joins in TTS mode. In music mode it's refused with "use `/tts on`", so it never interrupts music.
- **`/settings` → TTS** (new `GuildSettings.tts`):
  - `enabled` (on by default)
  - `channelIds`: empty means the voice channel's own chat
  - `badWordFilter` (off by default)

## 4. Message Content intent

- Restore the startup check removed in `e033333`: `GET /applications/@me`; request Message Content only if flag bit 18 or 19 is set.
- **Fail closed:** if the REST call fails, Message Content isn't requested.
- Safety net: if Discord still refuses with 4014 (at login, or later if approval is withdrawn), log it and log in again without Message Content, once. It's handled both as a disconnect event and as a rejected login. **Not tested end to end**: the test app has every privileged intent switched on, so a 4014 can't be triggered with it.
- Without the intent:
  - automatic TTS is off
  - `/tts` explains that automatic TTS is waiting for Discord's approval
  - `/tts say` works
- **Tests:** a pure `buildIntents(flags)` is tested with:
  - no bits set → no Message Content
  - bit 18 alone, bit 19 alone → Message Content
  - REST error → no Message Content
- The test bot has the intent switched on now.

## 5. Engine

| | Lavalink plugin (LavaSrc Flowery / skybot Google) | **Piper (self-hosted)** | Google Cloud TTS |
|---|---|---|---|
| Quality | OK–good | Good (medium voices), a bit robotic | Best (WaveNet/Neural2) |
| Cost | Free | Free | 4M chars/month free on Standard voices (WaveNet/Neural2: 1M), then $4 (Standard) or $16 (WaveNet/Neural2) per 1M |
| Reliability | Depends on a free third-party API (rate limits, may vanish) | Our own container; no outside dependency | Very high; needs billing and a key |
| Privacy | Text goes to a third party | **Text never leaves the VM** | Text goes to Google |
| VM load | None | ~100–200 MB RAM per loaded voice; a short sentence takes about 0.5–2 s of CPU on the e2-medium (2 vCPU, 2.5 GB free) | None |

**Chosen: Piper.** Use [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl), the maintained one (GPL-3.0; it runs as a separate container, so the bot's code isn't affected; the old rhasspy/piper is archived). Start with 3 English voices.

**Audio path:**
1. The bot POSTs `{text, voice}` to `piper:5000/synthesize`. This goes to our own minimal server (`piper/server.py`) on Piper's Python API, not to Piper's stock `http_server`, which keeps the last text it read (shown at `/info`) and can download voices on request. Our server logs nothing per request, and onnxruntime telemetry is off. Piper runs on an internal Docker network with no internet access, capped at 1 CPU and 768 MB of RAM. It measured about 290 MB and about 0.3 s per sentence on a laptop.
2. The returned WAV is held in memory under a random one-time ID.
3. A small HTTP server inside the bot (internal network only) serves it at `TTS_AUDIO_URL/<id>.wav`.
4. Lavalink plays that URL. The clip is deleted once it has played, or after 60 s at most.

The URL never contains the text, so Lavalink's logs and error messages can't leak it. `TTS_AUDIO_URL` is configurable, because Lavalink runs on the host when testing locally. Clips don't go through `/play`'s public-https check.

## 6. Build and test

- Branch `tts`.
- Docker: a pinned `piper` service, voices baked into the image, no public port.
- Test locally on the test bot: Lavalink with `start.sh`, Piper in Docker.
- Unit tests:
  - text cleaning
  - skip rules
  - rate limit and queue
  - speaker naming
  - `buildIntents`
  - the mode switch

**Deploy (after merging to `main`):** `sh deploy/update.sh` builds the `piper` image too; the first build downloads about 200 MB of voices. Then run the global command deploy so `/tts` appears. Message Content must be switched on, or approved, in the Developer Portal before automatic reading works. Until then the bot starts normally and `/tts say` works.

## 7. Decisions (2026-12-02)

1. TTS mode stays as long as people are in the channel; it still leaves immediately when everyone leaves.
2. Three voices at launch, licences listed in §3.
3. `/tts off`, and `/play` in TTS mode, follow the `/leave` rule. Anyone else gets a private refusal.

## Appendix: Message Content intent request (draft)

> **Why do you need Message Content?**
> OctBot has an opt-in text-to-speech mode for members who can't or don't want to speak in voice (no mic, muted, hard of hearing or speech-impaired friends). When someone runs `/join`, OctBot reads aloud the messages that members **in that voice channel** type in the voice channel's text chat (or a channel the server's admins chose). The text is converted to speech on our own server and discarded straight away. It is never stored, logged or used for anything else. Members can opt out with `/tts me off`, and admins can turn TTS off. Without TTS mode active, OctBot ignores message content. `/tts say` covers people who prefer a command, but reading normal chat is the point of the feature.
>
> **How to test:**
> 1. Add OctBot to a test server and join a voice channel.
> 2. Run `/join`. The bot joins and shows "🗣️ TTS mode".
> 3. Type "hello there" in the voice channel's chat. OctBot says "<your name> said, hello there."
> 4. Type a message while not in the voice channel. It isn't read.
> 5. Run `/tts me off` and type again. It isn't read.
> 6. Run `/play <song>`. TTS stops and music starts.
>
> Privacy Policy: https://octille.github.io/oct-bot-legal/PRIVACY_POLICY
