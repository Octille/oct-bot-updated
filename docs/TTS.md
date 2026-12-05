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

- **Panel:** TTS mode posts a small panel: "🎙️ TTS mode · reading #channel", with a Leave button and a "use `/play` for music" hint. The music panel gets a "🎵 Music mode" line.
- **Voice channel status:** "🎙️ TTS mode", set through the existing `voiceStatus.ts` rules (never overwrites someone else's status; cleared on leave). If someone disconnects the bot by hand, the status can't be cleared (Discord needs the bot in the channel); it's fixed the next time the bot joins that channel, or by the startup cleanup (see PLAN.md, music).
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
2. The message is in an allowed channel: by default the bot's voice channel's own text chat and the channel `/join` (or `/tts on`) was used in; or only the channels an admin set in `/settings`.
3. The author is in the bot's voice channel, isn't a bot, and hasn't opted out.
4. The message isn't skipped. Skipped:
   - messages starting with `//`, or with a common bot prefix (`! $ ; % ? .`) directly followed by a letter
   - empty messages, and messages with only attachments or stickers

**Cleanup** (`src/tts/text.ts` cleanText, rules in `src/tts/speech.ts`; the same for Piper and Kokoro; message text is never logged), in this order:
- links → "a link"; code blocks → "some code"; spoilers → "spoiler"
- user, role and channel mentions → their names (they come with the message, no Members intent needed); custom emoji → their name; Unicode emoji → nothing
- **pronunciations**, by whole word or phrase, any case: built in (`OctBot` → "ock bot") plus the server's own (`/tts pronounce word as`, Manage Server, up to 100, saved in `GuildSettings.tts.pronunciations` through the settings service, so changes are in the settings history and mod log; `/tts pronounce word` without `as` removes one; `/tts pronunciations` lists them). The server's win over the built-ins. Speaker names get them too.
- stretched letters: 3 or more → one ("sooo" → "so"), or two for words like good, cool, see, all ("goood" → "good"); runs of 3+ symbols → one
- English only (skipped for other languages): **slang** (lol, lmao, idk, brb, ngl, tbh, omg, gg, wdym, imo, btw, irl, w/, w/o and about 60 more → spoken words) and **numbers and symbols**: ordinals (2nd), 10k / 1.5m / 2b, times (3:45, 7:00), %, $ € £ (with k/m), "x2" and "3x", #1, & + =, decimals, years (1999, 2026), thousands separators; numbers over 12 digits or starting with 0 are read digit by digit
- all caps: words of 4+ letters and everyday short words read normally ("WHY ARE YOU" → "why are you"); other short ones stay (acronyms: FBI)
- bad-word filter (if on)
- longer than ~300 characters: cut at a word, then ", and more." 

**Speaker name:** "oct said, …" is added when the speaker changes, or when the same speaker talks again after 30 s or more.

**Limits:**
- Per user: up to 3 messages in 10 s (a quick second message is still read); more are dropped. Changed from 1 every 3 s, which silently dropped back-to-back messages.
- Per server queue: at most 5 clips. When the queue is full, the oldest waiting clip is dropped. Clips that waited more than 20 s are dropped.
- Synthesis: one part at a time across all servers (the speech container does one at a time anyway).
- If the speech engine is down, TTS is skipped quietly; one note in the panel at most every 10 minutes.

**Bad-word filter:** optional, off by default. Uses a short built-in list, and matching words are read as "beep".

## 3. Commands and settings

- `/tts on` / `/tts off` switch the mode (§1).
- `/tts me off|on` sets the personal opt-out (global, stored on the user).
- `/tts voice <choice>` picks a voice (stored on the user). Voices (§5 has the Piper voices now in use, and Kokoro-82M ones below; all allow commercial use):

  | Choice | Kokoro voice |
  |---|---|
  | Female (US) | `af_heart` (Kokoro's best-rated voice) |
  | Male (US) | `am_michael` |
  | British | `bf_emma` (British pronunciation) |

  Piper was the first engine (public-domain/CC0/CC BY voices), but its voices sounded too robotic in testing, so it was replaced (2026-12-02).
- `/tts pronounce word:<word> as:<how it sounds>` (Manage Server) and `/tts pronunciations`: see Cleanup in §2.
- `/tts say <text>` reads the text through the same cleaning and limits. If the bot isn't connected, it joins in TTS mode. In music mode it's refused with "use `/tts on`", so it never interrupts music.
- **`/settings` → TTS** (new `GuildSettings.tts`):
  - `enabled` (on by default)
  - `channelIds`: empty means the voice channel's own chat plus the channel `/join` or `/tts on` was used in (so `/join` works without `/settings`)
  - `badWordFilter` (off by default)

**Server reading settings** (2026-12-05; `/settings` → TTS reading, the dashboard, changes `tts.*` in `services/guildSettings.ts`, so they're in the settings history and mod log):
- `tts.allowedRoleIds`: only members with one of up to 5 roles are read and can use `/tts on` and `/tts say` (empty: everyone).
- `tts.announceNames`: say the speaker's name `always`, on `change` (default: when the speaker changes or after 30 s) or `never`.
- `tts.ignorePrefixes`: up to 5 prefixes (5 characters each, no spaces); messages starting with one aren't read. The built-in skips (`//`, other bots' commands like `!play`) always apply too.
- `tts.maxChars`: 100–500 (default 300), then ", and more."
- `tts.speed`: slow / normal / fast. eSpeak changes its words a minute (×0.75 / ×1.3), Piper its phoneme length (1.35 / 0.8), Kokoro its speed (0.8 / 1.25); the standard voices only have slow (fast reads at normal).
- `tts.maxQueue`: 1–20 (default 5); beyond it the oldest waiting messages are dropped, silently.
- Ducking music under TTS was asked for and skipped (owner's decision): one Lavalink player per server plays one track at a time, so TTS can't play over music; TTS and music stay separate modes.
- The dashboard API also has the pronunciations (`settings.tts.pronunciations`, changes `tts.pronunciations.set` / `.remove`), `features.tts` (`live` once Message Content works, else `soon`), and `POST /internal/tts/preview` `{ session, voice, speed? }`: a WAV of the voice's preview sentence (no user text), cached per voice and speed (60 at most; a fallback isn't kept), 20 a minute per user.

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

| | Lavalink plugin (LavaSrc Flowery / skybot Google) | Piper (self-hosted) | **Kokoro (self-hosted)** | Google Cloud TTS |
|---|---|---|---|---|
| Quality | OK–good | Clear but robotic (tried first, disliked) | **Natural** | Best (WaveNet/Neural2) |
| Cost | Free | Free | Free | 4M chars/month free on Standard voices (WaveNet/Neural2: 1M), then $4 or $16 per 1M |
| Reliability | Depends on a free third-party API | Our own container | Our own container | Very high; needs billing and a key |
| Privacy | Text goes to a third party | Text never leaves the VM | **Text never leaves the VM** | Text goes to Google |
| VM load | None | ~290 MB; ~0.3 s a sentence | ~480 MB; ~1 s for a typical message on 1 CPU (int8 model) | None |

**Chosen first: Kokoro-82M** (production switched to Piper on 2026-12-04 for speed, see below) ([hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), Apache 2.0) through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) 0.6.1, int8 model. Measured on a laptop with the container capped at 1 CPU: about 1 s for a ~50-character message, about 2.5 s for ~180 characters (10.8 s of audio); about twice that at 0.5 CPU, a rough stand-in for the e2-medium. Clips are made while the previous one plays, so only the first message in a burst waits. onnxruntime must use as many threads as the container has CPUs (`THREADS`, default 1); with the default (one per host core), the 1-CPU cap made it 15–60 s per message.

**Engine switch:** `TTS_ENGINE` in `.env` (`kokoro`, the compose default, or `piper`: **production uses Piper since 2026-12-04**, owner's decision, for speed; Kokoro stays in the image to switch back) picks the one engine the container loads; both are in the image. The bot sends the voice key (`female`, `male`, `british`) and the container maps it:

| Key | Kokoro | Piper (medium; dataset licence) |
|---|---|---|
| female | `af_heart` | `en_US-ljspeech-medium` (public domain) |
| male | `am_michael` | `en_US-joe-medium` (CC0) |
| british | `bf_emma` | `en_GB-cori-medium` (CC BY 4.0, Hi-Fi Multi-Speaker English TTS Dataset, NVIDIA: Bakhturina, Lavrukhin, Ginsburg and Zhang, https://www.openslr.org/109/) |

Piper models are MIT ([rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices), pinned revision in `tts-engine/Dockerfile`); Piper itself is GPL-3.0 and runs unmodified as a separate service. Rejected for non-commercial or unclear dataset licences: lessac (Blizzard research licence), ryan, hfc_female/male (CC BY-NC-SA), semaine, alan, amy, jenny_dioco.

**Speed (measured on the VM, 2026-12-04, 1 CPU, made-up sentences, synthesis only):**

| | ~10 words (4.5 s of audio) | ~40 words (~15 s of audio) |
|---|---|---|
| Kokoro int8 (in use) | 6.2 s | 17–22 s whole; in parts, the first part 6.4 s (13.4 s when throttled) |
| Kokoro int8, 2 threads | 6.2 s (no gain: the e2-medium is shared-core) | 33–44 s |
| Kokoro fp32 | 12.6 s | not run |
| Piper medium (lessac, ljspeech, cori) | 0.6–0.7 s | about 2 s (in parts: first part 0.65–0.7 s, the rest about 1.1 s later) |
| Piper high (ljspeech, cori) | 5–10 s | 28–33 s |

The e2-medium is shared-core: after a few minutes of steady synthesis its CPU was throttled to about half (Kokoro 6.3 s became 13.4 s). Lavalink shares that CPU, so Kokoro's long bursts are the real risk to music; Piper's are short.

Everything else is small: text cleaning ~1 ms, phonemizing ~1 ms, loudness ~5 ms, WAV ~1 ms, Lavalink loading a clip ~12 ms. The laptop measurements above (Apple Silicon) were several times faster than this Xeon (AVX2, no VNNI). Every message logs `[tts] first audio after … ms` with each stage's time (no text).

**Google Translate voices (the default since 2026-12-05; the owner approved the privacy policy wording, published in the same release):** `TTS_ENGINE=google_translate` makes them the default and is also their on/off switch (the bot only offers and uses them while the speech container's default is one of them; `src/content/ttsVoices.ts` googleEnabled). 32 voices: English (US, UK, Australia, India, Canada, Ireland, South Africa), Spanish (Spain, Mexico, US), French (France, Canada), Portuguese (Brazil, Portugal) and one for each of the other 18 languages.
- **Owner's decision (2026-12-05), with the risk stated:** this is Google Translate's website endpoint, the one gTTS uses (`/_/TranslateWebserverUi/data/batchexecute`, rpc `jQ1olc`), not an API Google offers. Google's terms don't allow using it this way, there's no licence for a commercial bot, and it can change or block the VM's IP without notice. The official alternative is Google Cloud Text-to-Speech (API key, free tier). Everything below falls back so TTS keeps working if Google stops answering.
- The **bot** fetches the audio (`src/tts/google.ts`; the speech container stays offline): one request per part (parts are at most 160 characters; Google takes about 200), 3 s timeout, the voice's language code and Google domain (the accent). The MP3 goes to the speech container's `/level` (decoded with miniaudio, MIT; same loudness step), then the usual 0.2 s lead silence.
- **Fallback:** any failure (timeout, error, no audio) reads that part with our own engine in the same language (a natural Piper voice, else the robot voice) and logs only "Google Translate fallback used (reason)", at most once a minute. A 429, 5xx or empty answer pauses Google for 30 s, doubling up to 10 minutes; a success resets it.
- **What users see (owner's decision, 2026-12-05):** the group is called "Standard voices" (labels "Standard · English (UK)"); Google isn't named in any label, message or in the privacy policy, which says the text and its language go to "an outside text-to-speech service". Only the Northern voice's dataset credit names Google (its CC BY-SA attribution requires it).
- **Sent to Google:** the text being read (including "<name> said," when the speaker is announced) and its language, from the VM's address. Not the member's ID, account or address; nothing is kept by us.
- **Measured (VM, 2026-12-05, made-up 10-word sentence):** Google answers in 79–474 ms (mostly 100–350), decoding and loudness about 10 ms, Lavalink about 10 ms: about 0.1–0.5 s to start, plus the 0.2 s lead.

**Robot voices (default since 2026-12-05, owner's decision: TTS should sound like classic text-to-speech):** eSpeak NG 1.51 (Debian package, GPL-3.0; run as a separate program per request, text on stdin, so nothing is linked into our code; credited in `/help` → About). `TTS_ENGINE=espeak` makes the robot voice the built-in default (the bot asks the speech container for its default, so `TTS_ENGINE=piper` brings Cori back). Voices: 9 English styles (Male, Female f3, Female 2 f1, Retro klatt, Retro 2 klatt3, Robosoft, Croak, Whisper, Deep and slow m3; 140–160 words a minute) and one robot voice for each of 21 more languages, used by "match my message's language" (tinyld's larger model: the light one misread Swedish as Italian; ~85 MB, ~1.6 ms a message; Chinese counts each character as a word). The same parts, 0.2 s lead silence and loudness step apply (robot samples come out around −13 dB RMS like the natural ones). Speed: 5–25 ms per sentence. Japanese is left out (eSpeak reads it poorly).

**Natural voices** (2026-12-04; Piper only: with `TTS_ENGINE=kokoro` every voice outside the three English ones falls back to the default):
- 23 voices in 11 languages: `src/content/ttsVoices.ts` (names, languages, credits) and `tts-engine/voices.json` (files, md5s, revision `0e65c26`; a test keeps the keys in sync). Picked for licences that allow commercial use; credits in `/help` → About and on the website. Turkish, Japanese, Korean (only non-commercial voices), Hindi (licence couldn't be checked) and Chinese (needs heavy extra packages) are left out; voices fine-tuned from lessac (research-only) too.
- female, male and british (Linda, Joe, Cori) are in the image; the rest are downloaded by the one-shot `tts-voices` service (it has internet access; `tts-engine` doesn't) into the `tts-voices` volume (about 1.3 GB) on every `up`: checked by md5, written under a temporary name, skipped when the disk would drop under 2 GB, never stopping TTS. A voice that isn't there yet falls back to the default, and the engine says which voice it used (`x-tts-voice`).
- Loaded on demand (`tts-engine/voicecache.py`): the default stays loaded, plus at most 2 others (least recently used goes first); voices also go when the process passes 400 MB or after 30 minutes unused. onnxruntime's memory arena is off, so unloading gives memory back. Measured: one voice ~155 MB, the default plus two others ~330–415 MB; loading a voice takes ~0.15–0.25 s (0.75 s cold), about 0.2 s for a 10-word sentence.
- Choice per message (`src/tts/voices.ts`): the member's voice (`/tts voice`, autocomplete, with Preview), else the server's default (`/settings` → TTS or the dashboard, change `tts.defaultVoice`), else Cori. With **Match my message's language** on (`/tts voice match_language:true`), a message of 4+ words that tinyld (offline, MIT) is confident about (≥ 0.5) and that we have a voice for is read in that language: the server default if it speaks it, else a voice of the member's voice's gender. The cleanup follows the voice's language (slang and numbers are English only), and "X said" is said in it.
- Preview: in the voice channel when the member listens to OctBot in TTS mode (never over music), else an audio file only they see; once every 4 s per member.
- The bot warns (log, alert webhook, `/health` text; the status stays 200) when free disk drops under 2 GB.

**Default voice:** `british` (Piper's cori) for members who haven't picked one: on the VM it started fastest (avg 630 ms for 10 words, vs joe 700 ms and ljspeech 740 ms).

**Speaking sooner:**
- Messages are cut into parts (sentences; a long one at a comma, or at a word), the first at most 80 characters. Every part goes to the engine straight away, one at a time and in order; the first part plays as soon as it's ready, and each later part joins Lavalink's queue as soon as it's ready, so it follows without a gap.
- The engine returns speech only. The bot adds 0.2 s of silence before a part that starts from quiet (0.35 s until 2026-12-04) (Discord drops the first moment of audio after silence, which cut off the first word) and 0.25 s after a message's last part.
- The engine warms each voice up at startup (the first synthesis is slow), and the timeout grows with the part's length (5 s + 300 ms a character), since Kokoro on the VM takes about 85 ms a character, and about 180 ms when the shared CPU is throttled.
- A cache of short phrases (`ttsRules.cacheEntries`) is built but off: the privacy policy says text is discarded straight after it's spoken.

**Audio path:**
1. The bot POSTs `{text, voice}` to `tts-engine:5000/synthesize`, our own minimal server (`tts-engine/server.py`). It logs nothing per request, keeps nothing, and onnxruntime telemetry is off. Its `x-tts-timing` header has the stage durations, never text. The container runs on an internal Docker network with no internet access, capped at 1 CPU and 768 MB of RAM.
2. The returned WAV, with its silence added, is held in memory under a random one-time ID.
3. A small HTTP server inside the bot (internal network only) serves it at `TTS_AUDIO_URL/<id>.wav`.
4. Lavalink plays that URL. The clip is deleted once it has played, or after 60 s at most.

The URL never contains the text, so Lavalink's logs and error messages can't leak it. `TTS_AUDIO_URL` is configurable, because Lavalink runs on the host when testing locally. Clips don't go through `/play`'s public-https check.

## 6. Build and test

- Branch `tts`.
- Docker: a `tts-engine` service (Kokoro, model and voices baked into the image), no public port.
- Test locally on the test bot: Lavalink with `start.sh`, the speech engine in Docker on port 5055.
- Unit tests:
  - text cleaning
  - skip rules
  - rate limit and queue
  - speaker naming
  - `buildIntents`
  - the mode switch

**Deploy (after merging to `main`):** `sh deploy/update.sh` builds the `tts-engine` image too; the first build downloads about 120 MB (model and voices). Then run the global command deploy so `/tts` appears. **Icons:** upload the microphone icon (`tts`) to the real bot from the laptop with its token, for this one command only: `token=… CLIENT_ID=… npx tsx scripts/icons/sync.ts --force --dry-run`, then again without `--dry-run`, then restart the bot (`docker compose restart bot`). Until then the real bot shows 🎙️. Message Content must be switched on, or approved, in the Developer Portal before automatic reading works. Until then the bot starts normally and `/tts say` works.

## 7. Decisions (2026-12-02)

1. TTS mode stays as long as people are in the channel; it still leaves immediately when everyone leaves.
2. Three voices at launch (§3). Piper's voices were disliked in testing, so the engine is Kokoro.
3. `/tts off`, and `/play` in TTS mode, follow the `/leave` rule. Anyone else gets a private refusal.

## Appendix: Message Content intent request (draft)

> **Why do you need Message Content?**
> OctBot has an opt-in text-to-speech mode for members who can't or don't want to speak in voice (no mic, muted, hard of hearing or speech-impaired friends). When someone runs `/join`, OctBot reads aloud the messages that members **in that voice channel** type in the voice channel's text chat (or a channel the server's admins chose). The text is turned into speech by Google Translate's text-to-speech service: only the text being read and its language are sent (no user IDs or accounts; the request comes from our server), and if Google doesn't answer, our own server makes the speech instead. We don't store, log or use the text for anything else. Members can opt out with `/tts me off`, and admins can turn TTS off. Without TTS mode active, OctBot ignores message content. `/tts say` covers people who prefer a command, but reading normal chat is the point of the feature.
>
> **How to test:**
> 1. Add OctBot to a test server and join a voice channel.
> 2. Run `/join`. The bot joins and shows "🎙️ TTS mode".
> 3. Type "hello there" in the voice channel's chat. OctBot says "<your name> said, hello there."
> 4. Type a message while not in the voice channel. It isn't read.
> 5. Run `/tts me off` and type again. It isn't read.
> 6. Run `/play <song>`. TTS stops and music starts.
>
> Privacy Policy: https://octille.github.io/oct-bot-legal/PRIVACY_POLICY
