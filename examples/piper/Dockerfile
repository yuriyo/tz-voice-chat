# Piper text-to-speech behind the OpenAI TTS protocol (POST /v1/audio/speech), for tz-voice-chat.
#
#   docker compose up -d --build           (docker-compose.yml, in this folder)
# or without Compose:
#   docker build -t piper-openai examples/piper
#   docker run -d --name piper-openai -p 8000:8000 -v piper-voices:/voices piper-openai
#
# Nothing is downloaded at start. The first request for a voice downloads it (60–140 MB, a few seconds)
# into /voices and uses it; the volume keeps it, so later starts and requests are instant.
# Any Piper voice name works — see https://rhasspy.github.io/piper-samples or GET /v1/models.
# A name that is not a Piper voice (alloy, tts-1…) is spoken with PIPER_DEFAULT_VOICE.
#
# In tz-voice-chat → Settings → Text-to-speech → "OpenAI-compatible server":
#   Base URL  http://localhost:8000/v1   (from inside Docker: http://host.docker.internal:8000/v1)
#   Model     en_US-lessac-high          (any Piper voice name)
#   Voice     en_US-lessac-high          (same name)
#   Format    wav
#
# Piper (and its espeak-ng phonemizer) is GPL-licensed: it is installed here at build time and
# runs as a separate service, so nothing of it ships in the tz-voice-chat package.
FROM python:3.12-slim

RUN pip install --no-cache-dir piper-tts==1.8.0

COPY openai_piper.py /app/openai_piper.py

ENV PIPER_DEFAULT_VOICE=en_US-lessac-medium \
    PIPER_VOICES_DIR=/voices
VOLUME /voices
EXPOSE 8000

CMD ["python", "-u", "/app/openai_piper.py", "--host", "0.0.0.0", "--port", "8000"]
