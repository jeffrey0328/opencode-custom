"""Streaming phone dictation. Each socket owns one in-memory 16 kHz mono PCM stream."""

import asyncio
import json
import os
from urllib.request import Request, urlopen

import numpy as np
import sherpa_onnx
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

ORIGIN = os.environ["PHONE_ORIGIN"]
HUB = os.environ.get("PHONE_HUB", "http://127.0.0.1:4088")
RATE = 16000
LIMIT = 180


def paired(cookie):
    # Keep the relay as the sole authority on grants, including revoked phones.
    request = Request(f"{HUB}/hub/devices", headers={"Cookie": cookie, "Origin": ORIGIN})
    with urlopen(request, timeout=3) as response:
        devices = json.load(response)
        return isinstance(devices, list) and len(devices) > 0


async def authorize(socket, request):
    if request.path != "/hub/voice" or request.headers.get("Origin") != ORIGIN:
        return socket.respond(403, "Forbidden")
    cookie = request.headers.get("Cookie")
    try:
        if cookie and await asyncio.to_thread(paired, cookie):
            return None
    except (OSError, ValueError):
        return socket.respond(503, "Relay unavailable")
    return socket.respond(403, "Forbidden")


def decode(recognizer, stream, block):
    if block == "finish":
        # Feed the encoder its trailing context before draining the last words.
        stream.accept_waveform(RATE, np.zeros(RATE, dtype=np.float32))
        stream.input_finished()
    else:
        samples = np.frombuffer(block, dtype="<i2").astype(np.float32) / 32768
        stream.accept_waveform(RATE, samples)
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)
    return recognizer.get_result(stream)


async def main():
    # sherpa-onnx X-ASR 480ms zh-en-punct int8, release 2026-06-05.
    recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
        encoder="model/encoder.int8.onnx",
        decoder="model/decoder.onnx",
        joiner="model/joiner.int8.onnx",
        tokens="model/tokens.txt",
        decoding_method="modified_beam_search",
        num_threads=1,
    )
    slots = asyncio.Semaphore(3)

    async def dictate(socket):
        if slots.locked():
            return await socket.close(1013)
        async with slots:
            stream = recognizer.create_stream()
            size = 0
            previous = ""
            try:
                async with asyncio.timeout(LIMIT + 15):
                    while True:
                        block = await asyncio.wait_for(socket.recv(), 12)
                        final = block == "finish"
                        if not final:
                            if not isinstance(block, bytes) or not block or len(block) % 2:
                                return await socket.close(1003)
                            size += len(block)
                            if size > RATE * 2 * (LIMIT + 1):
                                return await socket.close(1009)
                        text = await asyncio.to_thread(decode, recognizer, stream, block)
                        if final or text != previous:
                            await socket.send(json.dumps({"text": text, "final": final}, ensure_ascii=False))
                            previous = text
                        if final:
                            return
            except ConnectionClosed:
                return
            except TimeoutError:
                await socket.close(1008)

    async with serve(
        dictate, "127.0.0.1", int(os.environ.get("VOICE_PORT", 4091)),
        process_request=authorize, compression=None, max_size=8192, close_timeout=2,
    ) as server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
