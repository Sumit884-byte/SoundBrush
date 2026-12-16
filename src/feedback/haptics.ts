/** Thin, feature-detected wrapper around the Vibration API (Android browsers). */
export class Haptics {
  enabled = true;

  get supported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  pulse(pattern: number | number[] = 15): void {
    if (!this.enabled || !this.supported) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      /* some browsers throw when called without user activation */
    }
  }

  edge(): void {
    this.pulse(10);
  }

  cross(): void {
    this.pulse(25);
  }

  success(): void {
    this.pulse([20, 40, 20]);
  }
}
