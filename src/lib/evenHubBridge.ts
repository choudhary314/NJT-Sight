import type { EvenG2HudFrame, TextContainerProperty } from './evenG2Hud.ts';

export type G2GestureAction =
  | 'swipe_up'
  | 'swipe_down'
  | 'single_tap'
  | 'double_tap'
  | 'long_press';

export interface BridgeDispatchRecord {
  id: string;
  method: 'createStartUpPageContainer' | 'textContainerUpgrade';
  timestamp: string;
  stationCode: string;
  bytes: number;
  target: 'even_g2_hardware' | 'browser_simulator';
}

interface NativeEvenAppBridge {
  createStartUpPageContainer?: (payload: { textContainers: TextContainerProperty[] }) => Promise<unknown>;
  textContainerUpgrade?: (payload: { textContainers: TextContainerProperty[] }) => Promise<unknown>;
  onEvenHubEvent?: (cb: (event: { eventType?: string; type?: string }) => void) => (() => void) | void;
}

declare global {
  interface Window {
    evenAppBridge?: NativeEvenAppBridge;
    EvenAppBridge?: NativeEvenAppBridge;
  }
}

export class EvenHubBridgeClient {
  private pageInitialized = false;

  public getNativeBridge(): NativeEvenAppBridge | null {
    if (typeof window === 'undefined') return null;
    return window.evenAppBridge ?? window.EvenAppBridge ?? null;
  }

  public isRunningInEvenHubWebView(): boolean {
    return this.getNativeBridge() !== null;
  }

  public async dispatchFrame(frame: EvenG2HudFrame): Promise<BridgeDispatchRecord> {
    const bridge = this.getNativeBridge();
    const method: BridgeDispatchRecord['method'] = this.pageInitialized
      ? 'textContainerUpgrade'
      : 'createStartUpPageContainer';

    const payload = { textContainers: frame.containers };

    if (bridge) {
      if (!this.pageInitialized && typeof bridge.createStartUpPageContainer === 'function') {
        await bridge.createStartUpPageContainer(payload);
      } else if (typeof bridge.textContainerUpgrade === 'function') {
        await bridge.textContainerUpgrade(payload);
      }
    }

    this.pageInitialized = true;

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      method,
      timestamp: new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
      stationCode: frame.stationCode,
      bytes: frame.payloadBytes,
      target: bridge ? 'even_g2_hardware' : 'browser_simulator',
    };
  }

  public subscribeHardwareGestures(onGesture: (gesture: G2GestureAction) => void): () => void {
    const bridge = this.getNativeBridge();
    if (!bridge || typeof bridge.onEvenHubEvent !== 'function') {
      return () => {};
    }

    const unsubscribe = bridge.onEvenHubEvent((event) => {
      const kind = (event.eventType ?? event.type ?? '').toUpperCase();
      if (kind.includes('SCROLL_TOP') || kind.includes('SWIPE_UP')) {
        onGesture('swipe_up');
      } else if (kind.includes('SCROLL_BOTTOM') || kind.includes('SWIPE_DOWN')) {
        onGesture('swipe_down');
      } else if (kind.includes('DOUBLE_CLICK') || kind.includes('DOUBLE_TAP')) {
        onGesture('double_tap');
      } else if (kind.includes('LONG_PRESS')) {
        onGesture('long_press');
      } else if (kind.includes('CLICK') || kind.includes('TAP')) {
        onGesture('single_tap');
      }
    });

    return typeof unsubscribe === 'function' ? unsubscribe : () => {};
  }
}

export const evenHubBridge = new EvenHubBridgeClient();
