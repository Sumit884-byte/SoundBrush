import { json } from '../_shared.ts';

export function GET(): Response {
  return json({ status: 200, body: { ready: false, loading: false, error: 'disabled', voices: [] } });
}
