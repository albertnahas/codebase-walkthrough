// Narration with Kokoro, a small open text-to-speech model that runs on the CPU
// in Node (kokoro-js): no Python, no account, no network after the first run.
// The engine installs itself on first use (see deps.js).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cached } from "./deps.js";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

let tts;

async function engine() {
  if (tts) return tts;
  const home = cached("kokoro-js@1.2.1", "kokoro", "the Kokoro voice (about 500 MB)");
  const { KokoroTTS } = await import(pathToFileURL(join(home, "dist", "kokoro.js")).href);
  tts = await KokoroTTS.from_pretrained(MODEL, { dtype: "fp32", device: "cpu" });
  return tts;
}

// Length of a PCM WAV file in seconds, from its header.
export function wavSeconds(file) {
  const b = readFileSync(file);
  let byteRate = 0;
  for (let i = 12; i < b.length - 8; ) {
    const id = b.toString("ascii", i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (id === "fmt ") byteRate = b.readUInt32LE(i + 16);
    if (id === "data") return size / byteRate;
    i += 8 + size + (size % 2);
  }
  throw new Error(`no audio data in ${file}`);
}

// Speaks `text` into `file` and returns its length. A clip whose text and voice
// have not changed is reused, so editing one scene re-voices only that scene.
export async function speak(text, file, voice) {
  const stamp = file.replace(/\.wav$/, ".txt");
  const key = `${voice}\n${text}`;
  if (!(existsSync(file) && existsSync(stamp) && readFileSync(stamp, "utf8") === key)) {
    const audio = await (await engine()).generate(text, { voice });
    await audio.save(file);
    writeFileSync(stamp, key);
  }
  return wavSeconds(file);
}
