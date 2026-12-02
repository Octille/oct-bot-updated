# OctBot's text-to-speech (docs/TTS.md): Kokoro-82M (Apache 2.0, hexgrad/Kokoro-82M) through
# kokoro-onnx (github.com/thewh1teagle/kokoro-onnx). Runs on the Docker network only; the bot sends
# text, gets WAV back.
FROM python:3.12-slim-bookworm
RUN pip install --no-cache-dir "kokoro-onnx==0.6.1"
# The int8 model: about 2.5x faster than full precision on CPU, and still natural (docs/TTS.md)
ARG MODEL_FILE=kokoro-v1.0.int8.onnx
ADD https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/${MODEL_FILE} /models/kokoro.onnx
ADD https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin /models/voices.bin
RUN chmod 644 /models/* && useradd --system tts
COPY server.py /app/server.py
USER tts
# Threads per synthesis; matches the CPU cap in docker-compose.yml
ENV THREADS=1
EXPOSE 5000
CMD ["python", "-u", "/app/server.py"]
