#!/bin/sh
# Run from the relay directory with Python 3.11+ before enabling oc-speech.service.
set -eu
dest=/opt/oc-relay/speech
model=sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
curl -fLsS --retry 2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$model.tar.bz2" -o "$stage/model.tar.bz2"
echo "fa5f63d618e5a01526e275a358bb7772e403f84808a4769fba52cffd8160bf74  $stage/model.tar.bz2" | sha256sum -c -
tar -xjf "$stage/model.tar.bz2" -C "$stage" --strip-components=1
install -d "$dest/model"
install -m644 "$stage"/*.onnx "$stage/tokens.txt" "$dest/model/"
install -m644 speech/server.py speech/requirements.txt "$dest/"
python3 -m venv "$dest/venv"
"$dest/venv/bin/python" -m pip install --only-binary=:all: -r "$dest/requirements.txt"
install -m644 deploy/oc-speech.service /etc/systemd/system/
