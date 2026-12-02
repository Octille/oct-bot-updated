# OctBot's text-to-speech (docs/TTS.md): Piper (github.com/OHF-Voice/piper1-gpl, GPL-3.0) with the
# three voices baked in. Runs on the Docker network only; the bot sends text, gets WAV back.
FROM python:3.12-slim-bookworm
RUN pip install --no-cache-dir "piper-tts==1.8.0"
# Voices from rhasspy/piper-voices at a fixed revision. Only voices whose dataset licence allows
# commercial use (licences in docs/TTS.md).
ARG VOICES_REV=670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx /voices/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json /voices/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_US/joe/medium/en_US-joe-medium.onnx /voices/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_US/joe/medium/en_US-joe-medium.onnx.json /voices/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_GB/cori/medium/en_GB-cori-medium.onnx /voices/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REV}/en/en_GB/cori/medium/en_GB-cori-medium.onnx.json /voices/
RUN chmod 644 /voices/* && useradd --system piper
COPY server.py /app/server.py
USER piper
EXPOSE 5000
CMD ["python", "-u", "/app/server.py"]
