import type { Transport } from './transport';

/**
 * Bir bağlantıya iki yönde de yapay gecikme ekler (test ve deneme: `?lag=150`).
 * Aynı gecikme her mesaja uygulandığı için güvenilir kanalın sırası korunur.
 */
export function lagged(t: Transport, ms: number): Transport {
  return {
    send(ch, data) { const copy = data.slice(0); setTimeout(() => t.send(ch, copy), ms); },
    onMessage(cb) { t.onMessage((ch, d) => setTimeout(() => cb(ch, d), ms)); },
    onClose(cb) { t.onClose(cb); },
    close() { t.close(); },
  };
}
