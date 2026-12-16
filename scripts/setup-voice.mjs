// Downloads the Kokoro-82M voice model (~88 MB) into ./models once.
// After this, SoundBrush's natural voice works fully offline.
import { env } from '@huggingface/transformers';

env.cacheDir = process.env.KOKORO_MODEL_DIR || 'models';
const { KokoroTTS } = await import('kokoro-js');
console.log('Downloading Kokoro voice model into ./models (about 88 MB)…');
const started = Date.now();
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
  dtype: process.env.KOKORO_DTYPE || 'q8',
  device: 'cpu',
  progress_callback: (p) => {
    if (p.status === 'progress' && p.file?.endsWith('.onnx')) process.stdout.write(`\r  ${p.file}: ${Math.round(p.progress)}%   `);
  },
});
await tts.generate('Ready.', { voice: 'af_heart' });
console.log(`\nKokoro voice ready in ${Math.round((Date.now() - started) / 1000)} s.`);
