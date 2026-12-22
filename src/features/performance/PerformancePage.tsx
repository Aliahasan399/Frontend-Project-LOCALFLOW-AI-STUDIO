import { useEffect, useState } from 'react';
import { Activity, Cpu, MonitorSmartphone, Timer } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { detectCapabilities, probeWebGpuAdapter } from '@/core/ai/capabilities';
import { useModelRuntime } from '@/stores/model-runtime';
import { aiWorkerRestartCount } from '@/core/ai/inference/client';
import { documentWorkerRestartCount } from '@/core/documents/extraction-service';
import { getModel } from '@/core/ai/model-registry/models';
import { inspectModelCache, totalModelCacheBytes } from '@/core/ai/model-cache';
import { formatBytes, formatDuration } from '@/lib/format';

export default function PerformancePage() {
  const runtime = useModelRuntime();
  const [adapter, setAdapter] = useState<boolean | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const [cacheFiles, setCacheFiles] = useState<number | null>(null);
  const [timings, setTimings] = useState<Array<{ label: string; value: number }>>([]);

  const capabilities = detectCapabilities();
  const model = runtime.modelId ? getModel(runtime.modelId) : undefined;

  useEffect(() => {
    void probeWebGpuAdapter().then(setAdapter);

    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then((estimate) =>
        setStorage({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 }),
      );
    }

    void totalModelCacheBytes().then(setCacheBytes);

    if (runtime.modelId) {
      void inspectModelCache(runtime.modelId).then((inspection) => setCacheFiles(inspection.fileCount));
    }
  }, [runtime.modelId]);

  // Real browser timings, not invented figures.
  useEffect(() => {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (!navigation) return;

    setTimings([
      { label: 'Time to first byte', value: navigation.responseStart - navigation.requestStart },
      { label: 'DOM content loaded', value: navigation.domContentLoadedEventEnd - navigation.startTime },
      { label: 'Load event complete', value: navigation.loadEventEnd - navigation.startTime },
    ]);
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header>
        <p className="eyebrow">Diagnostics</p>
        <h1 className="mt-1.5 text-[1.9rem]">Performance &amp; runtime</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
          Every value here is read from the browser or the inference runtime. Metrics the platform does not
          expose are shown as unavailable rather than estimated.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={Cpu} label="Inference backend" value={runtime.backend ?? 'None loaded'} />
        <Metric
          icon={MonitorSmartphone}
          label="WebGPU adapter"
          value={adapter === null ? 'Checking…' : adapter ? 'Acquired' : 'Not available'}
          tone={adapter ? 'pine' : 'neutral'}
        />
        <Metric
          icon={Timer}
          label="Cold model load"
          value={runtime.loadDurationMs ? formatDuration(runtime.loadDurationMs) : 'Not measured'}
        />
        <Metric
          icon={Activity}
          label="Worker restarts"
          value={`${aiWorkerRestartCount()} AI · ${documentWorkerRestartCount()} document`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Environment" eyebrow="Detected, not asserted" />
          <dl className="divide-y divide-[var(--color-line)] text-[0.8125rem]">
            <Row label="Secure context" value={capabilities.secureContext ? 'Yes' : 'No'} />
            <Row label="WebGPU API" value={capabilities.webgpuApi ? 'Exposed' : 'Not exposed'} />
            <Row label="WebGPU adapter" value={adapter === null ? 'Checking' : adapter ? 'Acquired' : 'Unavailable'} />
            <Row label="WebAssembly" value={capabilities.wasm ? 'Available' : 'Missing'} />
            <Row label="WASM SIMD" value={capabilities.simd ? 'Supported' : 'Not supported'} />
            <Row label="Logical cores" value={capabilities.hardwareConcurrency?.toString() ?? 'Not reported'} />
            <Row
              label="Device memory hint"
              value={capabilities.deviceMemoryGb ? `${capabilities.deviceMemoryGb} GB` : 'Not reported'}
            />
            <Row label="Mobile user agent" value={capabilities.isMobile ? 'Yes' : 'No'} />
          </dl>
        </Card>

        <Card>
          <CardHeader title="Storage" eyebrow="Browser storage API" />
          <dl className="divide-y divide-[var(--color-line)] text-[0.8125rem]">
            <Row label="Estimated usage" value={storage ? formatBytes(storage.usage) : 'Unavailable'} />
            <Row label="Estimated quota" value={storage ? formatBytes(storage.quota) : 'Unavailable'} />
            <Row
              label="Model cache (Content-Length)"
              value={cacheBytes === null ? 'Headers unavailable' : formatBytes(cacheBytes)}
            />
            <Row label="Cached model files" value={cacheFiles === null ? 'Not checked' : String(cacheFiles)} />
            <Row label="Current model" value={model ? model.id : 'None'} />
          </dl>
          <p className="border-t border-[var(--color-line)] px-4 py-2.5 text-[0.6875rem] text-[var(--color-ink-muted)]">
            Cache size is summed from response headers. Some model servers omit Content-Length, in which case the
            figure is deliberately reported as unavailable.
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader title="Page timings" eyebrow="Performance API" />
        {timings.length === 0 ? (
          <p className="p-4 text-[0.8125rem] text-[var(--color-ink-muted)]">
            Navigation timings are recorded once the document has loaded.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-line)]">
            {timings.map((timing) => (
              <li key={timing.label} className="flex items-center justify-between px-4 py-2.5 text-[0.8125rem]">
                <span>{timing.label}</span>
                <span className="font-mono text-[0.75rem]">{formatDuration(timing.value)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4">
        <p className="eyebrow">Honest measurement</p>
        <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-[var(--color-ink-soft)]">
          Token throughput is only reported when the streaming callback actually counted tokens. Generation
          that returns no token events shows tokens per second as unavailable instead of a fabricated number.
          JavaScript cannot read GPU memory, so memory use is reported through
          <code className="mx-1 rounded bg-[var(--color-paper-sunken)] px-1 font-mono text-[0.75rem]">performance.memory</code>
          only where the browser exposes it.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge tone="neutral">No synthetic benchmarks</Badge>
          <Badge tone="neutral">No telemetry</Badge>
          <Badge tone="neutral">No cloud calls</Badge>
        </div>
      </Card>
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  tone = 'neutral',
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  tone?: 'neutral' | 'pine';
}) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-4">
      <Icon className="size-4 text-[var(--color-ink-muted)]" aria-hidden />
      <p className="mt-2.5 text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">{label}</p>
      <p className="mt-0.5 text-[0.9375rem] font-medium">
        {tone === 'pine' ? <span className="text-[var(--color-pine)]">{value}</span> : value}
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <dt className="text-[var(--color-ink-muted)]">{label}</dt>
      <dd className="truncate font-mono text-[0.75rem]" title={value}>
        {value}
      </dd>
    </div>
  );
}
