import {
  AppLocationAccuracy,
  CreateStartUpPageContainer,
  DeviceConnectType,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type AppLocation,
  type DeviceStatus,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import type { EvenG2HudFrame, HudTextContainer } from './evenG2Hud.ts';

export type G2GestureAction =
  | 'swipe_up'
  | 'swipe_down'
  | 'single_tap'
  | 'double_tap'
  | 'long_press';

export interface BridgeDispatchRecord {
  id: string;
  method: 'createStartUpPageContainer' | 'textContainerUpgrade' | 'rebuildPageContainer';
  timestamp: string;
  stationCode: string;
  bytes: number;
  target: 'even_g2_hardware' | 'browser_simulator';
  status: string;
}

export interface BridgeConnectionState {
  isEvenWebView: boolean;
  glassesConnected: boolean;
  pageInitialized: boolean;
  deviceModel: string | null;
  batteryLevel: number | null;
  lastStatus: string;
}

interface FlutterInAppWebViewGlobal {
  flutter_inappwebview?: {
    callHandler?: (handlerName: string, ...args: unknown[]) => Promise<unknown>;
  };
}

function hasFlutterBridgeHandler(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as FlutterInAppWebViewGlobal;
  return typeof w.flutter_inappwebview?.callHandler === 'function';
}

function startUpResultLabel(result: StartUpPageCreateResult): string {
  switch (result) {
    case StartUpPageCreateResult.success:
      return 'success';
    case StartUpPageCreateResult.invalid:
      return 'invalid';
    case StartUpPageCreateResult.oversize:
      return 'oversize';
    case StartUpPageCreateResult.outOfMemory:
      return 'outOfMemory';
    default:
      return `code_${String(result)}`;
  }
}

function formatClockTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

const BLE_CALL_TIMEOUT_MS = 5000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function toSdkTextObjects(containers: HudTextContainer[]): TextContainerProperty[] {
  return containers.map(
    (c) =>
      new TextContainerProperty({
        containerID: c.containerID,
        containerName: c.containerName,
        xPosition: c.xPosition,
        yPosition: c.yPosition,
        width: c.width,
        height: c.height,
        borderWidth: c.borderWidth,
        borderColor: c.borderColor,
        borderRadius: c.borderRadius,
        paddingLength: c.paddingLength,
        content: c.content,
        textColor: c.textColor,
        isEventCapture: c.isEventCapture,
      }),
  );
}

export class EvenHubBridgeClient {
  private bridgePromise: Promise<EvenAppBridge> | null = null;
  private bridge: EvenAppBridge | null = null;
  private nativeListenersAttached = false;
  private webViewReadyListenersAttached = false;

  private pageInitialized = false;
  private simPageInitialized = false;
  private lastSentById = new Map<number, { content: string; textColor: number }>();
  private latestFrame: EvenG2HudFrame | null = null;

  private dispatchQueue: Promise<unknown> = Promise.resolve();
  private gestureListeners = new Set<(gesture: G2GestureAction) => void>();
  private stateListeners = new Set<(state: BridgeConnectionState) => void>();
  private dispatchListeners = new Set<(record: BridgeDispatchRecord) => void>();
  private resumeListeners = new Set<() => void>();
  private exiting = false;

  private state: BridgeConnectionState = {
    isEvenWebView: hasFlutterBridgeHandler(),
    glassesConnected: false,
    pageInitialized: false,
    deviceModel: null,
    batteryLevel: null,
    lastStatus: hasFlutterBridgeHandler() ? 'Initializing Even Hub bridge...' : 'Browser Simulator',
  };

  constructor() {
    this.attachWebViewReadyListeners();
  }

  private attachWebViewReadyListeners(): void {
    if (typeof window === 'undefined' || this.webViewReadyListenersAttached) return;
    this.webViewReadyListenersAttached = true;

    const handleNativeReady = () => {
      if (!hasFlutterBridgeHandler()) return;
      if (!this.state.isEvenWebView) {
        this.updateState({
          isEvenWebView: true,
          lastStatus: 'Even App WebView detected',
        });
      }
      void this.ensureBridge().then((b) => {
        if (b && this.latestFrame && !this.pageInitialized) {
          void this.dispatchFrame(this.latestFrame);
        }
      });
    };

    window.addEventListener('flutterInAppWebViewPlatformReady', handleNativeReady);
    window.addEventListener('evenAppBridgeReady', handleNativeReady);

    // Recover cleanly when phone unlocks or Even App returns to foreground after being backgrounded
    const handleVisibilityResume = () => {
      if (this.exiting) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.notifyResumeListeners();
      if (this.latestFrame && hasFlutterBridgeHandler()) {
        void this.forcePushToGlasses(this.latestFrame);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityResume);
    }
    window.addEventListener('pageshow', handleVisibilityResume);

    if (hasFlutterBridgeHandler()) {
      void this.ensureBridge();
    } else {
      // Some Flutter WebView hosts inject window.flutter_inappwebview shortly after initial JS boot
      let attempts = 0;
      const pollId = window.setInterval(() => {
        attempts += 1;
        if (hasFlutterBridgeHandler()) {
          window.clearInterval(pollId);
          handleNativeReady();
        } else if (attempts >= 20) {
          window.clearInterval(pollId);
        }
      }, 250);
    }
  }

  public getState(): BridgeConnectionState {
    return this.state;
  }

  public isRunningInEvenHubWebView(): boolean {
    return this.state.isEvenWebView || hasFlutterBridgeHandler();
  }

  public subscribeState(listener: (state: BridgeConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public subscribeDispatches(listener: (record: BridgeDispatchRecord) => void): () => void {
    this.dispatchListeners.add(listener);
    return () => {
      this.dispatchListeners.delete(listener);
    };
  }

  public subscribeHardwareGestures(onGesture: (gesture: G2GestureAction) => void): () => void {
    this.gestureListeners.add(onGesture);
    if (hasFlutterBridgeHandler()) {
      void this.ensureBridge();
    }
    return () => {
      this.gestureListeners.delete(onGesture);
    };
  }

  public subscribeLifecycleResume(listener: () => void): () => void {
    this.resumeListeners.add(listener);
    return () => {
      this.resumeListeners.delete(listener);
    };
  }

  private notifyResumeListeners(): void {
    for (const listener of this.resumeListeners) {
      listener();
    }
  }

  /**
   * Required by Even Hub review guidelines for root-page double-tap exit:
   * calls bridge.shutDownPageContainer(1) to show the native system exit confirmation
   * dialog and close the phone-side WebView cleanly when confirmed.
   */
  public async requestSystemExit(): Promise<boolean> {
    const bridge = await this.ensureBridge();
    if (!bridge) {
      return false;
    }
    try {
      this.exiting = true;
      const ok = await withTimeout(
        bridge.shutDownPageContainer(1),
        BLE_CALL_TIMEOUT_MS,
        'shutDownPageContainer(1)',
      );
      if (!ok) {
        // User dismissed or host rejected exit dialog; remain active
        this.exiting = false;
      } else {
        this.pageInitialized = false;
        this.lastSentById.clear();
        this.updateState({
          pageInitialized: false,
          lastStatus: 'Exit confirmation requested',
        });
      }
      return ok;
    } catch {
      this.exiting = false;
      return false;
    }
  }

  public async getAppLocation(options?: {
    highAccuracy?: boolean;
    timeoutMs?: number;
  }): Promise<AppLocation | null> {
    const bridge = await this.ensureBridge();
    if (!bridge) return null;
    try {
      return await bridge.getAppLocation({
        accuracy: options?.highAccuracy
          ? AppLocationAccuracy.High
          : AppLocationAccuracy.Medium,
        timeoutMs: options?.timeoutMs ?? 8000,
      });
    } catch {
      return null;
    }
  }

  public async setNativeStorage(key: string, value: string): Promise<boolean> {
    const bridge = await this.ensureBridge();
    if (!bridge) return false;
    try {
      return await bridge.setLocalStorage(key, value);
    } catch {
      return false;
    }
  }

  public async getNativeStorage(key: string): Promise<string | null> {
    const bridge = await this.ensureBridge();
    if (!bridge) return null;
    try {
      const val = await bridge.getLocalStorage(key);
      return typeof val === 'string' && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  }

  private updateState(partial: Partial<BridgeConnectionState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.stateListeners) {
      listener(this.state);
    }
  }

  private emitDispatch(record: BridgeDispatchRecord): void {
    for (const listener of this.dispatchListeners) {
      listener(record);
    }
  }

  private async ensureBridge(): Promise<EvenAppBridge | null> {
    if (!hasFlutterBridgeHandler()) {
      return null;
    }

    if (this.bridge) {
      return this.bridge;
    }

    if (!this.bridgePromise) {
      this.bridgePromise = waitForEvenAppBridge();
    }

    try {
      const bridge = await this.bridgePromise;
      this.bridge = bridge;
      this.updateState({
        isEvenWebView: true,
        lastStatus: this.pageInitialized ? 'Active on Even G2' : 'Connected to Even App bridge',
      });
      this.attachBridgeEventSubscriptions(bridge);
      return bridge;
    } catch (err) {
      this.bridgePromise = null;
      this.updateState({
        lastStatus: err instanceof Error ? err.message : 'Even Hub bridge init failed',
      });
      return null;
    }
  }

  private attachBridgeEventSubscriptions(bridge: EvenAppBridge): void {
    if (this.nativeListenersAttached) return;
    this.nativeListenersAttached = true;

    // Track glasses connection & battery; auto-push HUD when G2 connects
    bridge.onDeviceStatusChanged((status: DeviceStatus) => {
      const connected = status.connectType === DeviceConnectType.Connected;
      this.updateState({
        glassesConnected: connected,
        batteryLevel: typeof status.batteryLevel === 'number' ? status.batteryLevel : this.state.batteryLevel,
        lastStatus: connected
          ? 'Even G2 glasses connected'
          : `Glasses status: ${status.connectType}`,
      });

      if (connected && this.latestFrame) {
        void this.forcePushToGlasses(this.latestFrame);
      }
    });

    // Listen for physical G2 temple touchpad / R1 ring gestures and foreground lifecycle
    bridge.onEvenHubEvent((event: EvenHubEvent) => {
      this.handleNativeEvenHubEvent(event);
    });

    // Best-effort initial device probe (never blocks HUD rendering)
    void bridge
      .getDeviceInfo()
      .then((info) => {
        if (!info) return;
        const connected = info.status?.connectType === DeviceConnectType.Connected;
        this.updateState({
          deviceModel: info.model ? String(info.model) : this.state.deviceModel,
          glassesConnected: connected || this.state.glassesConnected,
          batteryLevel:
            typeof info.status?.batteryLevel === 'number'
              ? info.status.batteryLevel
              : this.state.batteryLevel,
        });
      })
      .catch(() => {
        // Device info is optional; ignore if host has not connected glasses yet
      });
  }

  private handleNativeEvenHubEvent(event: EvenHubEvent): void {
    // Lifecycle events: stay alive silently on background exit; re-sync HUD on foreground enter
    const sysType = event.sysEvent?.eventType;
    if (sysType === OsEventTypeList.FOREGROUND_EXIT_EVENT) {
      return;
    }
    if (sysType === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
      this.exiting = false;
      this.notifyResumeListeners();
      if (this.latestFrame) {
        void this.forcePushToGlasses(this.latestFrame);
      }
      return;
    }

    // Protobuf omits enum value 0 (CLICK_EVENT), so textEvent/listEvent with undefined eventType means click
    let resolvedType: OsEventTypeList | undefined =
      event.textEvent?.eventType ?? event.listEvent?.eventType ?? event.sysEvent?.eventType;

    if (resolvedType === undefined && (event.textEvent || event.listEvent)) {
      resolvedType = OsEventTypeList.CLICK_EVENT;
    }

    let gesture: G2GestureAction | null = null;
    if (resolvedType === OsEventTypeList.SCROLL_TOP_EVENT) {
      gesture = 'swipe_up';
    } else if (resolvedType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      gesture = 'swipe_down';
    } else if (resolvedType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      gesture = 'double_tap';
    } else if (resolvedType === OsEventTypeList.LONG_PRESS_EVENT) {
      gesture = 'long_press';
    } else if (resolvedType === OsEventTypeList.CLICK_EVENT) {
      gesture = 'single_tap';
    }

    if (gesture) {
      for (const listener of this.gestureListeners) {
        listener(gesture);
      }
    }
  }

  public dispatchFrame(frame: EvenG2HudFrame): Promise<BridgeDispatchRecord> {
    this.latestFrame = frame;
    const task = this.dispatchQueue.then(() => this.performDispatch(frame, false));
    this.dispatchQueue = task.catch(() => undefined);
    return task;
  }

  public forcePushToGlasses(frame: EvenG2HudFrame): Promise<BridgeDispatchRecord> {
    this.latestFrame = frame;
    const task = this.dispatchQueue.then(() => this.performDispatch(frame, true));
    this.dispatchQueue = task.catch(() => undefined);
    return task;
  }

  private async performDispatch(
    frame: EvenG2HudFrame,
    forceFullRebuild: boolean,
  ): Promise<BridgeDispatchRecord> {
    const bridge = await this.ensureBridge();

    // Regular desktop / mobile browser outside Even App WebView
    if (!bridge) {
      const method: BridgeDispatchRecord['method'] =
        !this.simPageInitialized
          ? 'createStartUpPageContainer'
          : forceFullRebuild
            ? 'rebuildPageContainer'
            : 'textContainerUpgrade';
      this.simPageInitialized = true;
      const record: BridgeDispatchRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method,
        timestamp: formatClockTime(),
        stationCode: frame.stationCode,
        bytes: frame.payloadBytes,
        target: 'browser_simulator',
        status: 'simulated',
      };
      this.emitDispatch(record);
      return record;
    }

    // Running inside Even App WebView: send real @evenrealities/even_hub_sdk commands to G2 glasses
    const textObject = toSdkTextObjects(frame.containers);

    // 1. Initial startup page container creation (required before any upgrades)
    if (!this.pageInitialized) {
      try {
        const result = await withTimeout(
          bridge.createStartUpPageContainer(
            new CreateStartUpPageContainer({
              containerTotalNum: textObject.length,
              textObject,
            }),
          ),
          BLE_CALL_TIMEOUT_MS,
          'createStartUpPageContainer',
        );
        const statusLabel = startUpResultLabel(result);
        const succeeded = result === StartUpPageCreateResult.success;

        if (succeeded) {
          this.pageInitialized = true;
          this.rememberSentContainers(frame.containers);
          this.updateState({
            pageInitialized: true,
            glassesConnected: true,
            lastStatus: 'Displaying on Even G2',
          });
        } else {
          this.updateState({
            pageInitialized: false,
            lastStatus: `G2 createStartUpPageContainer returned ${statusLabel}`,
          });
        }

        const record: BridgeDispatchRecord = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          method: 'createStartUpPageContainer',
          timestamp: formatClockTime(),
          stationCode: frame.stationCode,
          bytes: frame.payloadBytes,
          target: 'even_g2_hardware',
          status: statusLabel,
        };
        this.emitDispatch(record);
        return record;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'createStartUpPageContainer failed';
        this.updateState({
          pageInitialized: false,
          lastStatus: msg,
        });
        const record: BridgeDispatchRecord = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          method: 'createStartUpPageContainer',
          timestamp: formatClockTime(),
          stationCode: frame.stationCode,
          bytes: frame.payloadBytes,
          target: 'even_g2_hardware',
          status: `error: ${msg}`,
        };
        this.emitDispatch(record);
        return record;
      }
    }

    // 2. Explicit rebuild requested (e.g. after reconnect, foreground resume, or user tap)
    if (forceFullRebuild) {
      return this.rebuildOnGlasses(bridge, frame, textObject);
    }

    // 3. Differential per-container textContainerUpgrade (flicker-free & low BLE bandwidth)
    const changed = frame.containers.filter((c) => {
      const prev = this.lastSentById.get(c.containerID);
      return !prev || prev.content !== c.content || prev.textColor !== c.textColor;
    });

    if (changed.length === 0) {
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method: 'textContainerUpgrade',
        timestamp: formatClockTime(),
        stationCode: frame.stationCode,
        bytes: 0,
        target: 'even_g2_hardware',
        status: 'unchanged',
      };
    }

    try {
      let allSucceeded = true;
      for (const container of changed) {
        const ok = await withTimeout(
          bridge.textContainerUpgrade(
            new TextContainerUpgrade({
              containerID: container.containerID,
              containerName: container.containerName,
              content: container.content,
              textColor: container.textColor,
            }),
          ),
          BLE_CALL_TIMEOUT_MS,
          `textContainerUpgrade(${container.containerName})`,
        );
        if (!ok) {
          allSucceeded = false;
          break;
        }
        this.lastSentById.set(container.containerID, {
          content: container.content,
          textColor: container.textColor,
        });
      }

      if (!allSucceeded) {
        // Fallback to full page rebuild if firmware rejected incremental upgrade
        return this.rebuildOnGlasses(bridge, frame, textObject);
      }

      this.updateState({
        lastStatus: 'Displaying on Even G2',
      });

      const record: BridgeDispatchRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method: 'textContainerUpgrade',
        timestamp: formatClockTime(),
        stationCode: frame.stationCode,
        bytes: frame.payloadBytes,
        target: 'even_g2_hardware',
        status: `updated (${changed.length})`,
      };
      this.emitDispatch(record);
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'textContainerUpgrade failed';
      this.updateState({
        lastStatus: msg,
      });
      // Attempt rebuild fallback on transient bridge error
      return this.rebuildOnGlasses(bridge, frame, textObject);
    }
  }

  private async rebuildOnGlasses(
    bridge: EvenAppBridge,
    frame: EvenG2HudFrame,
    textObject: TextContainerProperty[],
  ): Promise<BridgeDispatchRecord> {
    try {
      const ok = await withTimeout(
        bridge.rebuildPageContainer(
          new RebuildPageContainer({
            containerTotalNum: textObject.length,
            textObject,
          }),
        ),
        BLE_CALL_TIMEOUT_MS,
        'rebuildPageContainer',
      );
      if (ok) {
        this.pageInitialized = true;
        this.rememberSentContainers(frame.containers);
        this.updateState({
          pageInitialized: true,
          lastStatus: 'Displaying on Even G2',
        });
      } else {
        // If rebuild failed because page was torn down, allow next frame to re-create startup page
        this.pageInitialized = false;
        this.lastSentById.clear();
        this.updateState({
          pageInitialized: false,
          lastStatus: 'G2 rebuildPageContainer returned false',
        });
      }

      const record: BridgeDispatchRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method: 'rebuildPageContainer',
        timestamp: formatClockTime(),
        stationCode: frame.stationCode,
        bytes: frame.payloadBytes,
        target: 'even_g2_hardware',
        status: ok ? 'success' : 'failed',
      };
      this.emitDispatch(record);
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'rebuildPageContainer failed';
      this.pageInitialized = false;
      this.lastSentById.clear();
      this.updateState({
        pageInitialized: false,
        lastStatus: msg,
      });
      const record: BridgeDispatchRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method: 'rebuildPageContainer',
        timestamp: formatClockTime(),
        stationCode: frame.stationCode,
        bytes: frame.payloadBytes,
        target: 'even_g2_hardware',
        status: `error: ${msg}`,
      };
      this.emitDispatch(record);
      return record;
    }
  }

  private rememberSentContainers(containers: HudTextContainer[]): void {
    this.lastSentById.clear();
    for (const c of containers) {
      this.lastSentById.set(c.containerID, {
        content: c.content,
        textColor: c.textColor,
      });
    }
  }
}

export const evenHubBridge = new EvenHubBridgeClient();
