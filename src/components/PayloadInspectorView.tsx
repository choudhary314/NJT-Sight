import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import {
  generateEvenHubStarterCode,
  type EvenG2HudFrame,
} from '../lib/evenG2Hud.ts';
import type { BridgeDispatchRecord } from '../lib/evenHubBridge.ts';

interface PayloadInspectorViewProps {
  frame: EvenG2HudFrame;
  dispatchLog: BridgeDispatchRecord[];
  appUrl: string;
}

export function PayloadInspectorView({
  frame,
  dispatchLog,
  appUrl,
}: PayloadInspectorViewProps) {
  const [copiedBlock, setCopiedBlock] = useState<'json' | 'sdk' | null>(null);

  const payloadJson = JSON.stringify(
    {
      method: dispatchLog[0]?.method ?? 'createStartUpPageContainer',
      containerTotalNum: frame.containers.length,
      textObject: frame.containers,
    },
    null,
    2,
  );

  const sdkSnippet = generateEvenHubStarterCode(frame.stationCode, appUrl);

  const handleCopy = async (kind: 'json' | 'sdk', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBlock(kind);
      window.setTimeout(() => setCopiedBlock(null), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Container Payload */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Live Even Hub Container Payload
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {frame.containers.length} text containers · {frame.payloadBytes} bytes ·
              Station {frame.stationCode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('json', payloadJson)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            {copiedBlock === 'json' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied JSON
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                Copy Payload
              </>
            )}
          </button>
        </div>

        <pre className="overflow-x-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-200">
          <code>{payloadJson}</code>
        </pre>
      </section>

      {/* Bridge Dispatch History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Recent Bridge Updates
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            First render initializes the page via createStartUpPageContainer; subsequent refreshes use flicker-free textContainerUpgrade.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-5 pr-3 font-medium">Time</th>
                <th className="py-2.5 px-3 font-medium">Bridge Call</th>
                <th className="py-2.5 px-3 font-medium">Station</th>
                <th className="py-2.5 px-3 font-medium">Result</th>
                <th className="py-2.5 px-3 font-medium text-right">Payload Size</th>
                <th className="py-2.5 pl-3 pr-5 font-medium text-right">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dispatchLog.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-slate-500">
                    Waiting for first HUD frame dispatch...
                  </td>
                </tr>
              ) : (
                dispatchLog.map((entry) => (
                  <tr key={entry.id} className="h-[38px]">
                    <td className="py-2 pl-5 pr-3 font-mono text-slate-600 tabular-nums">
                      {entry.timestamp}
                    </td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-900">
                      {entry.method}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-700">
                      {entry.stationCode}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-700">
                      {entry.status}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-700 text-right tabular-nums">
                      {entry.bytes} B
                    </td>
                    <td className="py-2 pl-3 pr-5 text-right text-slate-600">
                      {entry.target === 'even_g2_hardware'
                        ? 'Even G2 Hardware'
                        : 'Browser Simulator'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Copyable Standalone TypeScript Plugin Starter */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Standalone Even Hub SDK Starter ({frame.stationCode})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ready-to-paste TypeScript entrypoint using @evenrealities/even_hub_sdk and this app&apos;s backend proxy.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('sdk', sdkSnippet)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            {copiedBlock === 'sdk' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied Code
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                Copy TypeScript
              </>
            )}
          </button>
        </div>

        <pre className="overflow-x-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-200">
          <code>{sdkSnippet}</code>
        </pre>
      </section>
    </div>
  );
}
