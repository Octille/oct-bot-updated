# OctBot's text-to-speech (docs/TTS.md). Runs on the Docker network only; the bot sends text, gets WAV back.
# Both engines are baked in and TTS_ENGINE picks the one loaded:
# - kokoro: Kokoro-82M (Apache 2.0, hexgrad/Kokoro-82M) through kokoro-onnx (github.com/thewh1teagle/kokoro-onnx)
# - piper: Piper (github.com/OHF-Voice/piper1-gpl, GPL-3.0) with three medium voices (MIT models; dataset licences in docs/TTS.md)
FROM python:3.12-slim-bookworm
# eSpeak NG (GPL-3.0), run as a separate program for the classic robotic voices (TTS_ENGINE=espeak)
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng && rm -rf /var/lib/apt/lists/*
# miniaudio (MIT): decodes the MP3 from Google Translate voices for the loudness step (/level)
RUN pip install --no-cache-dir "kokoro-onnx==0.6.1" "piper-tts==1.8.0" "miniaudio==1.73"
# The int8 model: the fastest Kokoro build on the VM's CPU (fp32 is about 2x slower there; docs/TTS.md, "Speed")
ARG MODEL_FILE=kokoro-v1.0.int8.onnx
ADD https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/${MODEL_FILE} /models/kokoro.onnx
ADD https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin /models/voices.bin
# Piper voices from rhasspy/piper-voices at a fixed revision
ARG PIPER_REV=670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx /piper/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json /piper/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_US/joe/medium/en_US-joe-medium.onnx /piper/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_US/joe/medium/en_US-joe-medium.onnx.json /piper/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_GB/cori/medium/en_GB-cori-medium.onnx /piper/
ADD https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_REV}/en/en_GB/cori/medium/en_GB-cori-medium.onnx.json /piper/
RUN chmod 644 /models/* /piper/* && useradd --system tts
# More voices (voices.json) are downloaded into the tts-voices volume by download.py (docker-compose.yml)
COPY server.py voicecache.py download.py voices.json test_voicecache.py /app/
WORKDIR /app
USER tts
# Threads per synthesis; matches the CPU cap in docker-compose.yml
ENV THREADS=1
EXPOSE 5000
CMD ["python", "-u", "/app/server.py"]
