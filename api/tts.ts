import { json } from './_shared.ts';

// The Kokoro voice needs onnxruntime-node and an 88 MB model, too heavy for a
// serverless function. The page falls back to the browser's own voice.
export function GET(): Response {
  return json({ status: 503, body: { error: 'The Kokoro voice runs only in the local version.' } });
}
