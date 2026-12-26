import confetti from 'canvas-confetti';

export function fireOrderConfetti(): void {
  try {
    const colors = ['#f97316', '#fbbf24', '#10b981', '#fb7185', '#ffffff'];
    confetti({
      particleCount: 65,
      spread: 68,
      origin: { y: 0.65 },
      colors,
      disableForReducedMotion: true,
    });
    setTimeout(() => {
      confetti({
        particleCount: 35,
        angle: 60,
        spread: 55,
        origin: { x: 0.15, y: 0.68 },
        colors,
        disableForReducedMotion: true,
      });
      confetti({
        particleCount: 35,
        angle: 120,
        spread: 55,
        origin: { x: 0.85, y: 0.68 },
        colors,
        disableForReducedMotion: true,
      });
    }, 180);
  } catch {
    // Non-fatal decorative effect
  }
}
